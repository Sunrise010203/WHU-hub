import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import type { GiteaAdapter } from './gitea';
import type { Identity } from './domain';
import { PortalError, validRef } from './domain';
import type { Repository } from '../shared/contracts';
import { withBareGit, type BareGit } from './git-process';
import { supportsFilteredFetch, classifyLeasePush } from './git-append';
import { requireManagementGrant } from './management-auth';

export const wikiHistoryChanged = () => new PortalError(409, 'WIKI_HISTORY_CHANGED', 'Wiki历史、当前版本或身份已变化，请重新读取。');
export const wikiRestoreUncertain = () => new PortalError(503, 'WIKI_RESTORE_UNCERTAIN', 'Wiki恢复可能已应用，请只读核对当前页面和历史，不要重试或反向恢复。');
const unavailable = () => new PortalError(503, 'WIKI_GIT_UNAVAILABLE', '当前环境不满足受控Wiki Git读取或恢复前提。');
const bad = () => new PortalError(502, 'INVALID_WIKI_GIT', 'Wiki Git对象无法与原生页面完整对应。');
const limit = () => new PortalError(413, 'WIKI_HISTORY_LIMIT', 'Wiki历史正文或完整Git目录超过读取预算。');
const sha = (v: string) => { if (!/^(?!0{40}$)[a-f0-9]{40}$/.test(v)) throw bad(); return v; };
export function wikiGitConfig(env: NodeJS.ProcessEnv) {
  const executable = env.WEB_WIKI_GIT_PATH;
  if (executable !== undefined && (!isAbsolute(executable) || /[\r\n\0]/.test(executable))) throw Error('WEB_WIKI_GIT_PATH must be an absolute executable path');
  return { executable: executable || 'git' };
}
export interface WikiGitInput { path: string; selectedSha: string; currentSha: string; currentBody: string }
export interface WikiGitProof { ref: string; headSha: string; treeSha: string; currentBlob: string; mode: string; selectedBlob: string; body: string }
export type WikiGitReader = (adapter: GiteaAdapter, identity: Identity, repo: Repository, input: WikiGitInput, access: () => Promise<void>, verify: () => Promise<void>, config: { executable: string }) => Promise<WikiGitProof>;
export type WikiGitWriter = (adapter: GiteaAdapter, identity: Identity, repo: Repository, proof: WikiGitProof & WikiGitInput, access: () => Promise<void>, beforePush: (sha: string) => Promise<void>, config: { executable: string }) => Promise<{ commitSha: string; treeSha: string }>;
const remotePath = (repo: Repository) => `/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}.wiki.git`;
const run = async (git: BareGit, args: string[], input?: Buffer) => { const r = await git.run(args, input); if (r.code !== 0) throw unavailable(); return r.out; };
function validateInput(input: WikiGitInput) {
  // A derived flat canonical filename, never arbitrary Git pathspec/revision input.
  if (!/^[A-Za-z0-9%._-]+\.md$/.test(input.path) || input.path.startsWith('.') || input.path.length > 604) throw bad();
  sha(input.selectedSha); sha(input.currentSha);
}
export function wikiGitHead(bytes: Buffer): { ref: string; headSha: string } {
  const match = /^ref: (refs\/heads\/[^\s]+)\tHEAD\n([a-f0-9]{40})\tHEAD\n$/.exec(bytes.toString()); if (!match) throw bad();
  try { validRef(match[1]); } catch { throw bad(); } return { ref: match[1], headSha: sha(match[2]) };
}
export function wikiGitFile(bytes: Buffer, path: string): { blob: string; mode: string } {
  const text = bytes.toString('utf8'); if (!Buffer.from(text).equals(bytes) || !text.endsWith('\0')) throw bad();
  const rows = text.slice(0, -1).split('\0'); if (rows.length >= 1000) throw limit();
  const names = new Set<string>(); let target: { blob: string; mode: string } | undefined;
  for (const row of rows) {
    const match = /^(040000|100644|100755|120000|160000) (tree|blob|commit) ([a-f0-9]{40})\t([^\0]+)$/.exec(row); if (!match || names.has(match[4])) throw bad();
    if (match[2] !== (match[1] === '160000' ? 'commit' : match[1] === '040000' ? 'tree' : 'blob')) throw bad(); names.add(match[4]); sha(match[3]);
    if (match[4] === path) { if (!['100644', '100755'].includes(match[1])) throw new PortalError(422, 'UNSUPPORTED_WIKI_GIT_FILE', '所选Wiki文件不是受支持的普通文件。'); target = { blob: match[3], mode: match[1] }; }
  }
  if (!target) throw bad(); return target;
}
export function wikiHistoricalText(bytes: Buffer) {
  if (bytes.length > 32768) throw limit(); const body = bytes.toString('utf8');
  if (!Buffer.from(body).equals(bytes) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(body)) throw bad(); return body;
}
async function blob(git: BareGit, id: string) {
  const size = (await run(git, ['cat-file', '-s', id])).toString().trim(); if (!/^(0|[1-9]\d*)$/.test(size)) throw bad(); if (Number(size) > 32768) throw limit();
  const bytes = await run(git, ['cat-file', 'blob', id]); if (bytes.length !== Number(size) || createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') !== id) throw bad();
  return wikiHistoricalText(bytes);
}
async function filter(adapter: GiteaAdapter, identity: Identity, repo: Repository, access: () => Promise<void>) {
  await access(); const r = await adapter.request<Buffer>(remotePath(repo) + '/info/refs?service=git-upload-pack', identity, { headers: { 'Git-Protocol': 'version=2' } }, 'bytes'); await access();
  if (!supportsFilteredFetch(r.data)) throw unavailable();
}
async function head(git: BareGit, remote: string, access: () => Promise<void>) { await access(); const value = wikiGitHead(await run(git, ['ls-remote', '--symref', remote, 'HEAD'])); await access(); return value; }
export const readWikiHistoryGit: WikiGitReader = async (adapter, identity, repo, input, access, verify, config) => {
  requireManagementGrant(identity, 'write:user'); validateInput(input); await filter(adapter, identity, repo, access);
  return withBareGit({ origin: adapter.config.giteaUrl, token: identity.accessToken!, executable: config.executable }, async git => {
    const remote = adapter.config.giteaUrl + remotePath(repo), initial = await head(git, remote, access);
    await run(git, ['config', 'core.ignoreCase', 'false']); await run(git, ['check-ref-format', initial.ref]); await access();
    await run(git, ['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=1', '--filter=blob:none', remote, initial.ref]); await access();
    if ((await run(git, ['rev-parse', 'FETCH_HEAD'])).toString().trim() !== initial.headSha) throw wikiHistoryChanged();
    const treeSha = sha((await run(git, ['rev-parse', initial.headSha + '^{tree}'])).toString().trim());
    const current = wikiGitFile(await run(git, ['ls-tree', '-rtz', '--full-tree', initial.headSha]), input.path);
    if (await blob(git, current.blob) !== input.currentBody) throw wikiHistoryChanged(); await access();
    await run(git, ['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=1', '--filter=blob:none', remote, input.selectedSha]); await access();
    if ((await run(git, ['rev-parse', 'FETCH_HEAD'])).toString().trim() !== input.selectedSha) throw bad();
    const selected = wikiGitFile(await run(git, ['ls-tree', '-rtz', '--full-tree', input.selectedSha]), input.path), body = await blob(git, selected.blob); await access();
    await verify(); const final = await head(git, remote, access); if (JSON.stringify(initial) !== JSON.stringify(final)) throw wikiHistoryChanged();
    return { ...initial, treeSha, currentBlob: current.blob, mode: current.mode, selectedBlob: selected.blob, body };
  });
};
export const restoreWikiHistoryGit: WikiGitWriter = async (adapter, identity, repo, proof, access, beforePush, config) => {
  requireManagementGrant(identity, 'write:user'); validateInput(proof); if (!repo.permissions.write || repo.archived !== false || repo.wikiEnabled !== true || repo.externalWiki !== false) throw unavailable();
  await filter(adapter, identity, repo, access); const remote = adapter.config.giteaUrl + remotePath(repo); let dispatched = false, rejected = false;
  try {
    return await withBareGit({ origin: adapter.config.giteaUrl, token: identity.accessToken!, executable: config.executable }, async git => {
      const initial = await head(git, remote, access); if (initial.ref !== proof.ref || initial.headSha !== proof.headSha) throw wikiHistoryChanged();
      await run(git, ['config', 'core.ignoreCase', 'false']); await run(git, ['check-ref-format', proof.ref]); await access();
      await run(git, ['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=1', '--filter=blob:none', remote, proof.ref]); await access();
      if ((await run(git, ['rev-parse', 'FETCH_HEAD'])).toString().trim() !== proof.headSha || (await run(git, ['rev-parse', proof.headSha + '^{tree}'])).toString().trim() !== proof.treeSha) throw wikiHistoryChanged();
      const current = wikiGitFile(await run(git, ['ls-tree', '-rtz', '--full-tree', proof.headSha]), proof.path); if (current.blob !== proof.currentBlob || current.mode !== proof.mode) throw wikiHistoryChanged();
      await run(git, ['read-tree', proof.headSha]); const restoredBlob = sha((await run(git, ['hash-object', '-w', '--no-filters', '--stdin'], Buffer.from(proof.body))).toString().trim()); if (restoredBlob !== proof.selectedBlob) throw bad();
      await run(git, ['update-index', '-z', '--index-info'], Buffer.from(`${proof.mode} ${restoredBlob}\t${proof.path}\0`)); const treeSha = sha((await run(git, ['write-tree'])).toString().trim());
      await access(); const author = (await adapter.request<any>('/api/v1/user', identity)).data; await access();
      if (author?.id !== identity.user.id || author.login !== identity.user.login || typeof author.email !== 'string' || author.email.length > 254 || !/^[^\s<>\x00-\x1f\x7f]+@[^\s<>\x00-\x1f\x7f]+$/.test(author.email) || Buffer.from(author.email).toString('utf8') !== author.email) throw unavailable();
      const child = sha((await run(git, ['-c', `user.name=${identity.user.login}`, '-c', `user.email=${author.email}`, 'commit-tree', treeSha, '-p', proof.headSha], Buffer.from('Restore selected Wiki historical body\n'))).toString().trim());
      if ((await run(git, ['rev-list', '--parents', '-n', '1', child])).toString().trim() !== `${child} ${proof.headSha}` || !(await run(git, ['diff-tree', '--no-commit-id', '--name-only', '-r', '-z', proof.headSha, child])).equals(Buffer.from(proof.path + '\0'))) throw bad();
      await beforePush(child); await access(); dispatched = true;
      const r = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=${proof.ref}:${proof.headSha}`, remote, `${child}:${proof.ref}`]), outcome = classifyLeasePush(r.code, r.out.toString(), child, proof.ref);
      if (outcome === 'stale' || outcome === 'rejected') { rejected = true; throw outcome === 'stale' ? wikiHistoryChanged() : new PortalError(409, 'WIKI_GIT_REJECTED', '原生Wiki Git拒绝恢复，请核对当前权限。'); }
      if (outcome !== 'accepted') throw wikiRestoreUncertain(); return { commitSha: child, treeSha };
    });
  } catch (e) { if (dispatched && !rejected) throw wikiRestoreUncertain(); throw e; }
};
