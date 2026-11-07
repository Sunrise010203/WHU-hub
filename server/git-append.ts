import { isAbsolute } from 'node:path';
import type { Repository, WebChange, WebChangeResult } from '../shared/contracts';
import { PortalError, validCommit, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { withBareGit } from './git-process';
import { prepareWebChanges, webSnapshot, type WebChangeAudit } from './web-changes';

export interface GitAppendConfig { executable: string }
export function gitAppendConfig(env: NodeJS.ProcessEnv): GitAppendConfig | undefined {
  if (env.AUTO_PR_APPEND_ENABLED !== undefined && !['true', 'false'].includes(env.AUTO_PR_APPEND_ENABLED)) throw new Error('AUTO_PR_APPEND_ENABLED must be true or false');
  if (env.AUTO_PR_APPEND_ENABLED !== 'true') return;
  if (env.AUTO_PR_GIT_PATH !== undefined && (!isAbsolute(env.AUTO_PR_GIT_PATH) || /[\r\n\0]/.test(env.AUTO_PR_GIT_PATH))) throw new Error('AUTO_PR_GIT_PATH must be an absolute executable path');
  return { executable: env.AUTO_PR_GIT_PATH || 'git' };
}
export function supportsFilteredFetch(bytes: Buffer): boolean {
  const packets: string[] = []; let offset = 0, flushed = false;
  while (offset < bytes.length) {
    const header = bytes.subarray(offset, offset + 4).toString('ascii');
    if (!/^[a-f0-9]{4}$/i.test(header)) return false;
    const size = parseInt(header, 16); offset += 4;
    if (size === 0) { flushed = true; continue; }
    if (size < 4 || size > 65520 || offset + size - 4 > bytes.length) return false;
    packets.push(bytes.subarray(offset, offset + size - 4).toString('utf8').trimEnd()); offset += size - 4; flushed = false;
  }
  return flushed && packets.includes('version 2') && packets.some(line => /^fetch=/.test(line) && line.slice(6).split(' ').includes('filter'));
}
export function classifyLeasePush(code: number, stdout: string, sha: string, ref: string): 'accepted' | 'stale' | 'rejected' | 'unknown' {
  const rows = stdout.split('\n').map(line => line.split('\t')).filter(parts => parts[1] === `${sha}:${ref}`);
  if (rows.length !== 1) return 'unknown';
  const [flag, , message = ''] = rows[0];
  if (code === 0 && flag === ' ') return 'accepted';
  if (flag === '=' || flag === '!' && message === '[rejected] (stale info)') return 'stale';
  if (flag === '!' && message.startsWith('[remote rejected]')) return 'rejected';
  return 'unknown';
}
const unavailable = () => new PortalError(503, 'AUTO_PR_APPEND_UNAVAILABLE', '当前环境不满足安全 Git 追加前提，请使用已有分支提交。');
const unknown = () => new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '追加结果待核对，请检查原分支和原审核，不要自动重试。');
const stale = () => new PortalError(409, 'STALE_DRAFT', '草稿版本已变化，请刷新并重新核对修改。');
const nativeRoot = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
export async function requireGitFilter(adapter: GiteaAdapter, identity: Identity, repo: Repository): Promise<void> {
  const { data } = await adapter.request<Buffer>(`/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}.git/info/refs?service=git-upload-pack`, identity, { headers: { 'Git-Protocol': 'version=2' } }, 'bytes');
  if (!supportsFilteredFetch(data)) throw unavailable();
}
export async function gitAppendAvailable(adapter: GiteaAdapter, identity: Identity, repo: Repository, config?: GitAppendConfig): Promise<boolean> {
  if (!config || !repo.permissions.write || repo.archived || repo.empty || repo.pullsEnabled === false) return false;
  try {
    await requireGitFilter(adapter, identity, repo);
    return await withBareGit({ origin: adapter.config.giteaUrl, token: identity.accessToken!, executable: config.executable }, async git => (await git.run(['--version'])).code === 0);
  } catch { return false; }
}
export async function appendGitChanges(adapter: GiteaAdapter, input: { branch: string; expectedSha: string; baseBranch: string; baseSha: string; message: string; files: WebChange[] }, access: () => Promise<{ identity: Identity; repo: Repository }>, beforePush: () => Promise<void>, config: GitAppendConfig, audit?: WebChangeAudit): Promise<WebChangeResult> {
  const initial = await access(), { identity, repo } = initial, actorId = identity.user.id, actorLogin = identity.user.login;
  const fresh = async () => {
    const current = await access();
    if (current.repo.id !== repo.id || current.repo.owner !== repo.owner || current.repo.name !== repo.name || current.identity.user.id !== actorId || current.identity.user.login !== actorLogin) throw stale();
    if (!current.repo.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要项目写入权限。');
    if (current.repo.archived || current.repo.empty || current.repo.pullsEnabled === false) throw new PortalError(422, 'REPOSITORY_READ_ONLY', '项目当前不允许网页追加。');
  };
  const root = nativeRoot(repo), head = async (name: string) => {
    const { data } = await adapter.request<{ name: string; commit: { id: string } }>(`${root}/branches/${encodeURIComponent(name)}`, identity);
    if (data.name !== name) throw unavailable();
    return validCommit(data.commit?.id);
  };
  await fresh();
  if (await head(input.baseBranch) !== input.baseSha) throw new PortalError(409, 'STALE_BASE', '基线版本已变化，请刷新并重新核对修改。');
  if (await head(input.branch) !== input.expectedSha) throw stale();
  const { snapshot, expected } = await prepareWebChanges(adapter, identity, repo, input.expectedSha, input.files);
  await requireGitFilter(adapter, identity, repo);
  const { data: author } = await adapter.request<{ id: number; login: string; email: string }>('/api/v1/user', identity);
  if (author.id !== actorId || author.login !== actorLogin || typeof author.email !== 'string' || !/^[^\s<>\x00-\x1f\x7f]+@[^\s<>\x00-\x1f\x7f]+$/.test(author.email) || author.email.length > 254 || Buffer.from(author.email).toString('utf8') !== author.email) throw new PortalError(422, 'GIT_IDENTITY_UNAVAILABLE', '当前账号缺少可用于 Git 提交的身份信息。');
  const remote = `${adapter.config.giteaUrl}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}.git`, ref = `refs/heads/${input.branch}`;
  let pushStarted = false;
  try {
    return await withBareGit({ origin: adapter.config.giteaUrl, token: identity.accessToken!, executable: config.executable }, async git => {
      const run = async (args: string[], bytes?: Buffer) => { const result = await git.run(args, bytes); if (result.code !== 0) throw unavailable(); return result.out.toString().trim(); };
      await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=1', '--filter=blob:none', remote, ref]);
      if (await run(['rev-parse', 'FETCH_HEAD']) !== input.expectedSha) throw stale();
      if (await run(['rev-parse', `${input.expectedSha}^{tree}`]) !== snapshot.commit.commit.tree.sha) throw unavailable();
      await run(['read-tree', input.expectedSha]);
      const index: string[] = [];
      for (const file of input.files) {
        if (file.operation === 'delete') index.push(`0 ${'0'.repeat(40)}\t${file.path}\0`);
        else {
          const sha = await run(['hash-object', '-w', '--no-filters', '--stdin'], Buffer.from(file.content));
          if (sha !== expected.get(file.path)?.sha) throw unavailable();
          index.push(`${expected.get(file.path)!.mode} ${sha}\t${file.path}\0`);
        }
      }
      await run(['update-index', '-z', '--index-info'], Buffer.from(index.join('')));
      const tree = validCommit(await run(['write-tree']));
      const sha = validCommit(await run(['-c', `user.name=${actorLogin}`, '-c', `user.email=${author.email}`, 'commit-tree', tree, '-p', input.expectedSha], Buffer.from(input.message + '\n')));
      if (await run(['rev-list', '--parents', '-n', '1', sha]) !== `${sha} ${input.expectedSha}`) throw unavailable();
      await beforePush(); await fresh();
      if (await head(input.baseBranch) !== input.baseSha) throw new PortalError(409, 'STALE_BASE', '基线版本已变化，请刷新并重新核对修改。');
      audit?.('auto-pr.append.started', repo.id, actorId, input.expectedSha, input.branch);
      pushStarted = true;
      const result = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=${ref}:${input.expectedSha}`, remote, `${sha}:${ref}`]);
      const outcome = classifyLeasePush(result.code, result.out.toString(), sha, ref);
      if (outcome === 'stale') throw stale();
      if (outcome === 'rejected') throw new PortalError(409, 'GIT_WRITE_REJECTED', '原生 Git 拒绝追加，请核对分支保护和当前权限。');
      if (outcome !== 'accepted') throw unknown();
      const output = await webSnapshot(adapter, identity, repo, sha);
      if (output.commit.parents.length !== 1 || output.commit.parents[0].sha !== input.expectedSha || output.entries.size !== expected.size || [...expected].some(([path, entry]) => output.entries.get(path)?.sha !== entry.sha || output.entries.get(path)?.mode !== entry.mode)) throw unknown();
      await fresh(); if (await head(input.branch) !== sha || await head(input.baseBranch) !== input.baseSha) throw unknown();
      audit?.('auto-pr.append.created', repo.id, actorId, sha, input.branch);
      return { branch: input.branch, baseSha: input.expectedSha, commitSha: sha, files: input.files.map(({ operation, path }) => ({ operation, path })) };
    });
  } catch (error) {
    if (!pushStarted || error instanceof PortalError && ['STALE_DRAFT', 'GIT_WRITE_REJECTED'].includes(error.code)) throw error;
    try { audit?.('auto-pr.append.uncertain', repo.id, actorId, input.expectedSha, input.branch); } catch { /* Preserve uncertainty, never retry. */ }
    throw unknown();
  }
}
