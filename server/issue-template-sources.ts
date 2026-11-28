import { createHash } from 'node:crypto';
import type { IssueTemplateSources } from '../shared/issue-template-sources';
import { PortalError, validPath, validRef, type Identity } from './domain';
import { MetadataContext } from './issue-metadata';
import { requireManagementGrant } from './management-auth';

const directories = ['ISSUE_TEMPLATE', 'issue_template', '.gitea/ISSUE_TEMPLATE', '.gitea/issue_template', '.github/ISSUE_TEMPLATE', '.github/issue_template', '.gitlab/ISSUE_TEMPLATE', '.gitlab/issue_template'];
export const legacyIssueTemplatePaths = ['', '.gitea/', '.github/'].flatMap(prefix => ['ISSUE_TEMPLATE', 'issue_template'].flatMap(name => ['md', 'yaml', 'yml'].map(ext => prefix + name + '.' + ext)));
const configPaths = ['.gitea/ISSUE_TEMPLATE', '.gitea/issue_template', '.github/ISSUE_TEMPLATE', '.github/issue_template'].flatMap(dir => [dir + '/config.yaml', dir + '/config.yml']);
const bad = () => new PortalError(502, 'INVALID_ISSUE_TEMPLATE_SOURCES', '代码服务未返回完整可核验的模板源快照。');
const limit = () => new PortalError(413, 'ISSUE_TEMPLATE_SOURCES_LIMIT', '模板源或完整项目目录超过容量限制，不会返回部分结果。');
const changed = () => new PortalError(409, 'ISSUE_TEMPLATE_SOURCES_CHANGED', '模板源、默认分支或目录已变化，请重新读取。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_ISSUE_TEMPLATE_SOURCE', '模板候选源包含不支持的链接、子模块或非UTF8文本。');
const session = () => new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const objectSha = (kind: string, bytes: Buffer) => createHash('sha1').update(`${kind} ${bytes.length}\0`).update(bytes).digest('hex');
const inDirectory = (path: string) => directories.some(dir => path.startsWith(dir + '/'));
const candidatePath = (path: string) => inDirectory(path) || legacyIssueTemplatePaths.includes(path);
function hash(v: unknown): string { if (typeof v !== 'string' || !/^[a-f0-9]{40}$/.test(v)) throw bad(); return v; }
function actor(i: Identity) { requireManagementGrant(i, 'write:user'); if (!i.accessToken) throw session(); return digest([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }
interface Entry { path: string; type: string; mode: string; sha: string; size?: number }

// Rehash every directory, not just a server-declared count: missing child entries
// must not turn a partial recursive listing into a complete source proof.
function treeEntries(raw: any, root: string): Entry[] {
  if (!raw || raw.sha !== root || !Array.isArray(raw.tree) || typeof raw.truncated !== 'boolean' || !Number.isSafeInteger(raw.total_count)) throw bad();
  if (raw.truncated || raw.tree.length >= 1000 || raw.total_count > raw.tree.length) throw limit();
  if (raw.total_count !== raw.tree.length) throw bad();
  const entries = new Map<string, Entry>();
  for (const e of raw.tree) {
    if (!e || !['tree', 'blob', 'commit'].includes(e.type) || !({ tree: ['040000', '40000'], blob: ['100644', '100755', '120000'], commit: ['160000'] }[e.type as string]?.includes(e.mode))) throw bad();
    try { validPath(e.path, false); } catch { throw bad(); }
    if (Buffer.from(e.path).toString('utf8') !== e.path || entries.has(e.path) || e.size !== undefined && (!Number.isSafeInteger(e.size) || e.size < 0)) throw bad();
    hash(e.sha); entries.set(e.path, { path: e.path, type: e.type, mode: e.mode, sha: e.sha, ...(e.size === undefined ? {} : { size: e.size }) });
  }
  const children = new Map<string, Entry[]>(); children.set('', []);
  for (const e of entries.values()) if (e.type === 'tree') children.set(e.path, []);
  for (const e of entries.values()) {
    const parent = e.path.slice(0, e.path.lastIndexOf('/') + 1).replace(/\/$/, '');
    if (!children.has(parent)) throw bad(); children.get(parent)!.push(e);
  }
  for (const [dir, rows] of children) {
    const name = (e: Entry) => e.path.split('/').pop()!;
    rows.sort((a, b) => Buffer.compare(Buffer.from(name(a) + (a.type === 'tree' ? '/' : '')), Buffer.from(name(b) + (b.type === 'tree' ? '/' : ''))));
    const bytes = Buffer.concat(rows.map(e => Buffer.concat([Buffer.from(e.mode.replace(/^0/, '') + ' ' + name(e) + '\0'), Buffer.from(e.sha, 'hex')])));
    if (objectSha('tree', bytes) !== (dir ? entries.get(dir)!.sha : root)) throw bad();
  }
  return [...entries.values()].sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
}

// Raw authored source, not a YAML evaluator, renderer or proof of native semantics.
export async function issueTemplateSources(c: MetadataContext, verifyCatalog?: (proof: { rows: any[]; files: IssueTemplateSources['files'] }) => void): Promise<IssueTemplateSources> {
  const initial = await c.refresh(), key = actor(initial.identity), branch = initial.repo.defaultBranch;
  try { validRef(branch); } catch { throw bad(); }
  const access = async () => {
    const { identity, repo } = await c.refresh();
    if (actor(identity) !== key || actor(c.identity) !== key) throw session();
    if (repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目未开启Issue单元。');
    if (repo.issuesEnabled !== true || typeof repo.archived !== 'boolean') throw bad();
    if (repo.defaultBranch !== branch) throw changed();
  };
  const read = async (suffix: string, max = 1048576) => {
    await access(); const r = await c.adapter.request<Uint8Array>(c.root + suffix, c.identity, {}, 'bytes'); await access();
    if (r.status !== 200) throw bad();
    const bytes = Buffer.from(r.data), text = bytes.toString('utf8'); if (bytes.length > max) throw limit();
    if (!Buffer.from(text).equals(bytes)) throw bad();
    try { return JSON.parse(text); } catch { throw bad(); }
  };
  const head = async () => { const v = await read('/branches/' + encodeURIComponent(branch)); if (v?.name !== branch) throw bad(); return hash(v.commit?.id); };
  await access(); const commitSha = await head();
  const observe = async () => {
    if (await head() !== commitSha) throw changed();
    const commit = await read('/git/commits/' + commitSha + '?stat=false&verification=false&files=false');
    if (commit?.sha !== commitSha) throw bad(); const treeSha = hash(commit.commit?.tree?.sha);
    const entries = treeEntries(await read('/git/trees/' + treeSha + '?recursive=true&per_page=1000&page=1'), treeSha);
    if (entries.some(e => (candidatePath(e.path) || [...directories, ...legacyIssueTemplatePaths].some(path => path === e.path || path.startsWith(e.path + '/'))) && !(e.type === 'tree' && !legacyIssueTemplatePaths.includes(e.path) || e.type === 'blob' && ['100644', '100755'].includes(e.mode) && candidatePath(e.path)))) throw unsupported();
    const candidates = entries.filter(e => candidatePath(e.path) && e.type === 'blob');
    if (candidates.length > 50 || candidates.some(e => (e.size ?? 0) > 32768) || candidates.reduce((n, e) => n + (e.size ?? 0), 0) > 262144) throw limit();
    if (candidates.some(e => e.size === undefined)) throw bad();
    const files: IssueTemplateSources['files'] = []; let total = 0;
    for (const e of candidates) {
      const b = await read('/git/blobs/' + e.sha, 131072);
      if (!b || b.sha !== e.sha || b.encoding !== 'base64' || typeof b.content !== 'string' || b.content.length > 43692 || b.size !== e.size) throw bad();
      const bytes = Buffer.from(b.content, 'base64'); total += bytes.length;
      if (bytes.length > 32768 || total > 262144) throw limit();
      if (bytes.length !== e.size || bytes.toString('base64') !== b.content || objectSha('blob', bytes) !== e.sha) throw bad();
      const source = bytes.toString('utf8');
      if (!Buffer.from(source).equals(bytes) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(source)) throw unsupported();
      files.push({ path: e.path, sha: e.sha, size: bytes.length, source, nativeListed: false });
    }
    const raw = await read('/issue_templates'), listed = raw === null ? [] : raw;
    if (!Array.isArray(listed)) throw bad(); if (listed.length > 50) throw limit();
    const names = new Set<string>();
    for (const row of listed) {
      const path = row?.file_name, file = files.find(f => f.path === path);
      if (typeof path !== 'string' || names.has(path) || !file || !directories.includes(path.slice(0, path.lastIndexOf('/'))) || !/\.(?:md|ya?ml)$/i.test(path) || configPaths.includes(path)) throw bad();
      names.add(path); file.nativeListed = true;
    }
    if (await head() !== commitSha) throw changed();
    verifyCatalog?.({ rows: listed, files });
    return { treeSha, files, configCandidates: configPaths.filter(path => files.some(f => f.path === path)), legacyCandidates: legacyIssueTemplatePaths.filter(path => files.some(f => f.path === path)) };
  };
  const a = await observe(), b = await observe(); await access();
  if (digest(a) !== digest(b)) throw changed();
  const repo = initial.repo;
  return { defaultBranch: branch, commitSha, ...b, revision: digest([key, repo.id, repo.ownerId, c.root, repo.visibility, repo.archived, branch, commitSha, b]), scope: 'candidate-directories-and-legacy', complete: true, nonAtomic: true };
}
