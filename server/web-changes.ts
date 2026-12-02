import { createHash } from 'node:crypto';
import type { Repository, WebChange, WebChangeRequest, WebChangeResult } from '../shared/contracts';
import { missing, PortalError, validCommit, validPath, validRef, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { BINARY_CHANGE_MAX_BYTES, type BinaryWebChangeRequest, type WebChangeReconcileRequest, type WebChangeReconcileResult } from '../shared/version-lifecycle';
import { EMPTY_WEB_BASE, WEB_FILE_BYTES as FILE_BYTES, WEB_TOTAL_BYTES as TOTAL_BYTES, WEB_FILE_COUNT } from '../shared/web-edit';

const invalid = () => new PortalError(400, 'INVALID_CHANGE', '修改参数、路径或分支名称无效。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_EDIT', '文件、仓库或完整目录超出当前网页文本编辑范围，请使用 Git。');
const tooLarge = () => new PortalError(413, 'CHANGE_TOO_LARGE', '修改超过当前网页提交预算，请缩小改动或使用 Git。');
const binaryTooLarge = () => new PortalError(413, 'CHANGE_TOO_LARGE', '单个文件及本次提交的文件总大小不得超过 100 MB。');
const MAX_BASE64_LENGTH = 4 * Math.ceil(BINARY_CHANGE_MAX_BYTES / 3);
const object = (value: unknown, keys: string[]): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw invalid();
  return value as Record<string, unknown>;
};
function branch(value: unknown): string {
  try {
    const result = validRef(value);
    if (Buffer.from(result).toString('utf8') !== result || /[<>"|]/.test(result) || /^(?:HEAD|@)$/i.test(result) || /^[a-f0-9]{40}$/i.test(result) || result.startsWith('refs/') || result.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.') || /\.lock$/i.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw invalid();
    return result;
  } catch { throw invalid(); }
}
export function editPath(value: unknown): string {
  try {
    const result = validPath(value, false), parts = result.split('/'), lower = parts.map(part => part.toLowerCase());
    if (Buffer.from(result).toString('utf8') !== result || /[<>:"|?*]/.test(result) || result !== result.normalize('NFC') || parts.some(part => /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)) || lower.some(part => part === '.git' || /^git~\d+$/i.test(part)) || lower.includes('.gitmodules') || ['.gitea', '.github', '.forgejo'].includes(lower[0]) && lower[1] === 'workflows') throw invalid();
    return result;
  } catch { throw invalid(); }
}
export function webWriteEnabled(env: NodeJS.ProcessEnv): boolean {
  if (env.WEB_WRITE_ENABLED && !['true', 'false'].includes(env.WEB_WRITE_ENABLED)) throw new Error('WEB_WRITE_ENABLED must be true or false');
  return env.WEB_WRITE_ENABLED === 'true';
}
export function validateWebChange(value: unknown): WebChangeRequest {
  const data = object(value, ['baseBranch', 'baseSha', 'newBranch', 'message', 'files']);
  return validateTextChange(data, false);
}
export function validateDefaultBranchChange(value: unknown): Omit<WebChangeRequest, 'newBranch'> {
  const data = object(value, ['baseBranch', 'baseSha', 'message', 'files', 'confirm']);
  if (data.confirm !== true) throw invalid();
  const { newBranch: _, ...input } = validateTextChange({ ...data, newBranch: data.baseBranch }, true);
  return input;
}
export function validateInitialBranchChange(value: unknown) {
  const input = validateDefaultBranchChange(value);
  if (input.baseSha !== EMPTY_WEB_BASE || input.files.some(file => file.operation !== 'create')) throw invalid();
  return input;
}
function validateTextChange(data: Record<string, unknown>, direct: boolean): WebChangeRequest {
  const baseBranch = branch(data.baseBranch), newBranch = branch(data.newBranch);
  let baseSha: string; try { baseSha = validCommit(data.baseSha); } catch { throw invalid(); }
  if (!direct && baseBranch.toLowerCase() === newBranch.toLowerCase() || typeof data.message !== 'string' || Buffer.from(data.message).toString('utf8') !== data.message || !data.message.trim() || data.message.length > 500 || /[\x00-\x1f\x7f]/.test(data.message) || !Array.isArray(data.files) || !data.files.length || data.files.length > WEB_FILE_COUNT) throw invalid();
  let total = 0;
  const files: WebChange[] = data.files.map(value => {
    const file = object(value, ['operation', 'path', 'content']), path = editPath(file.path);
    if (file.operation === 'delete') { if (Object.hasOwn(file, 'content')) throw invalid(); return { operation: 'delete', path }; }
    if (!['create', 'update'].includes(String(file.operation)) || typeof file.content !== 'string' || file.content.includes('\0') || Buffer.from(file.content).toString('utf8') !== file.content) throw invalid();
    const bytes = Buffer.byteLength(file.content); total += bytes;
    if (bytes > FILE_BYTES || total > TOTAL_BYTES) throw tooLarge();
    return { operation: file.operation as 'create' | 'update', path, content: file.content };
  });
  const paths = files.map(file => file.path.toLowerCase());
  if (new Set(paths).size !== paths.length || paths.some(path => paths.some(other => other !== path && other.startsWith(path + '/')))) throw invalid();
  const spelling = new Map<string, string>();
  for (const file of files) {
    const parts = file.path.split('/');
    for (let n = 1; n <= parts.length; n++) { const prefix = parts.slice(0, n).join('/'), lower = prefix.toLowerCase(); if (spelling.has(lower) && spelling.get(lower) !== prefix) throw invalid(); spelling.set(lower, prefix); }
  }
  return { baseBranch, baseSha, newBranch, message: data.message.trim(), files };
}
export function validateBinaryChange(raw: unknown): BinaryWebChangeRequest {
  const v = object(raw, ['baseBranch', 'baseSha', 'newBranch', 'message', 'files', 'confirm']);
  if (v.confirm !== true || !Array.isArray(v.files) || !v.files.length || v.files.length > 8) throw invalid();
  let total = 0;
  const files = v.files.map(raw => {
    const f = object(raw, ['operation', 'path', 'contentBase64']);
    if (f.operation === 'delete') { if (Object.hasOwn(f, 'contentBase64')) throw invalid(); return { operation: 'delete' as const, path: f.path as string }; }
    if (!['create', 'update'].includes(String(f.operation)) || typeof f.contentBase64 !== 'string') throw invalid();
    const content = f.contentBase64;
    if (content.length > MAX_BASE64_LENGTH) throw binaryTooLarge();
    const padding = content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0;
    const dataLength = content.length - padding;
    if (content.length % 4 || /[^A-Za-z0-9+/]/.test(content.slice(0, dataLength)) ||
      padding === 2 && !'AQgw'.includes(content[dataLength - 1]) ||
      padding === 1 && !'AEIMQUYcgkosw048'.includes(content[dataLength - 1])) throw invalid();
    const size = content.length / 4 * 3 - padding;
    total += size;
    if (size > BINARY_CHANGE_MAX_BYTES || total > BINARY_CHANGE_MAX_BYTES) throw binaryTooLarge();
    return { operation: f.operation as 'create' | 'update', path: f.path as string, contentBase64: f.contentBase64 };
  });
  // Reuse all existing branch/path/alias/message/count validation without letting binary enter the text API.
  const skeleton = validateWebChange({ baseBranch: v.baseBranch, baseSha: v.baseSha, newBranch: v.newBranch, message: v.message, files: files.map(f => f.operation === 'delete' ? f : { operation: f.operation, path: f.path, content: '' }) });
  return { ...skeleton, files, confirm: true };
}
type ByteChange = { operation: 'create' | 'update'; path: string; bytes: Buffer | string } | { operation: 'delete'; path: string };
const textBytes = (files: WebChange[]): ByteChange[] => files.map(f => f.operation === 'delete' ? f : { operation: f.operation, path: f.path, bytes: Buffer.from(f.content) });

interface Entry { path: string; type: string; mode: string; sha: string; size?: number }
interface Commit { sha: string; commit: { tree: { sha: string } }; parents: Array<{ sha: string }> }
type Access = () => Promise<{ identity: Identity; repo: Repository }>;
export type WebChangeAudit = (event: string, repo: number, user: number, sha: string, branch: string) => void;
const blobSha = (bytes: Buffer) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

export async function webSnapshot(adapter: GiteaAdapter, identity: Identity, repo: Repository, sha: string, strict = false) {
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async <T>(suffix: string): Promise<T> => (await adapter.request<T>(root + suffix, identity)).data;
  const commit = await send<Commit>(`/git/commits/${validCommit(sha)}?stat=false&verification=false&files=false`);
  if (commit.sha !== sha) throw unsupported();
  const data = await send<{ tree: Entry[]; truncated?: boolean; total_count?: number }>(`/git/trees/${validCommit(commit.commit?.tree?.sha)}?recursive=true&per_page=1000&page=1`);
  if (!Array.isArray(data.tree) || data.truncated || data.tree.length >= 1000 || data.total_count !== undefined && data.total_count !== data.tree.length || strict && (data.truncated !== false || data.total_count !== data.tree.length)) throw unsupported();
  const entries = new Map<string, Entry>(), folded = new Set<string>();
  for (const entry of data.tree) {
    if (typeof entry.path !== 'string' || folded.has(entry.path.toLowerCase())) throw unsupported();
    validPath(entry.path, false); validCommit(entry.sha); folded.add(entry.path.toLowerCase());
    if (entry.type === 'tree' && ['040000', '40000'].includes(entry.mode)) continue;
    if (!(entry.type === 'blob' && ['100644', '100755', '120000'].includes(entry.mode) || entry.type === 'commit' && entry.mode === '160000')) throw unsupported();
    entries.set(entry.path, entry);
  }
  return { commit, entries, allPaths: data.tree.map(entry => entry.path) };
}

export async function reconcileWebChanges(adapter: GiteaAdapter, raw: unknown, access: Access): Promise<WebChangeReconcileResult> {
  const value = object(raw, ['branch', 'baseSha', 'files']);
  const name = branch(value.branch), baseSha = validCommit(value.baseSha);
  if (!Array.isArray(value.files) || !value.files.length || value.files.length > 8) throw invalid();
  const files: WebChangeReconcileRequest['files'] = value.files.map(rawFile => {
    const file = object(rawFile, ['operation', 'path', 'blobSha']), path = editPath(file.path);
    if (file.operation === 'delete' && !Object.hasOwn(file, 'blobSha')) return { operation: 'delete', path };
    if (file.operation !== 'create' && file.operation !== 'update') throw invalid();
    return { operation: file.operation, path, blobSha: validCommit(file.blobSha) };
  });
  const paths = files.map(file => file.path.toLowerCase());
  if (new Set(paths).size !== paths.length || paths.some(path => paths.some(other => path.startsWith(other + '/')))) throw invalid();

  const { identity, repo } = await access(), actor = { id: identity.user.id, login: identity.user.login };
  if (!repo.permissions.read || repo.empty || name.toLowerCase() === repo.defaultBranch.toLowerCase()) throw missing();
  const result = { branch: name, baseSha };
  const unknown: WebChangeReconcileResult = { ...result, state: 'unknown', commitSha: null };
  const currentHead = async () => {
    const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
    const { data } = await adapter.request<{ name: string; commit: { id: string } }>(`${root}/branches/${encodeURIComponent(name)}`, identity);
    if (data?.name !== name) throw unsupported();
    return validCommit(data.commit?.id);
  };
  let confirmed: WebChangeReconcileResult = unknown;
  try {
    const sha = await currentHead();
    if (sha !== baseSha) {
      const { entries } = await webSnapshot(adapter, identity, repo, baseSha, true);
      const output = await webSnapshot(adapter, identity, repo, sha, true);
      let changed = false;
      const matches = files.every(file => {
        const old = entries.get(file.path);
        if (file.operation === 'create' ? !!old : old?.type !== 'blob' || !['100644', '100755'].includes(old.mode)) return false;
        if (file.operation === 'delete') { entries.delete(file.path); changed = true; }
        else {
          changed ||= old?.sha !== file.blobSha;
          entries.set(file.path, { path: file.path, type: 'blob', mode: old?.mode || '100644', sha: file.blobSha });
        }
        return true;
      });
      if (matches && changed && output.commit.parents?.length === 1 && output.commit.parents[0]?.sha === baseSha &&
        entries.size === output.entries.size && [...entries].every(([path, entry]) => {
          const actual = output.entries.get(path);
          return actual?.sha === entry.sha && actual.mode === entry.mode && actual.type === entry.type;
        }) && await currentHead() === sha) confirmed = { ...result, state: 'confirmed', commitSha: sha };
    }
  } catch (error) {
    if (!(error instanceof PortalError && [400, 404, 413, 422].includes(error.status))) throw error;
  }
  const latest = await access();
  if (latest.identity !== identity || latest.identity.user.id !== actor.id || latest.identity.user.login !== actor.login) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
  if (!latest.repo.permissions.read || latest.repo.id !== repo.id || latest.repo.ownerId !== repo.ownerId || latest.repo.owner !== repo.owner || latest.repo.name !== repo.name || latest.repo.visibility !== repo.visibility || name.toLowerCase() === latest.repo.defaultBranch.toLowerCase()) throw missing();
  return confirmed;
}

export async function prepareWebChanges(adapter: GiteaAdapter, identity: Identity, repo: Repository, baseSha: string, files: WebChange[]) {
  return prepareByteChanges(adapter, identity, repo, baseSha, textBytes(files), false);
}
const binaryBytes = (files: BinaryWebChangeRequest['files']): ByteChange[] => files.map(file =>
  file.operation === 'delete' ? file : { operation: file.operation, path: file.path, bytes: file.contentBase64 });

export function prepareBinaryWebChanges(adapter: GiteaAdapter, identity: Identity, repo: Repository, baseSha: string, files: BinaryWebChangeRequest['files']) {
  return prepareByteChanges(adapter, identity, repo, baseSha, binaryBytes(files), true);
}

async function prepareByteChanges(adapter: GiteaAdapter, identity: Identity, repo: Repository, baseSha: string, files: ByteChange[], binary: boolean) {
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async <T>(suffix: string): Promise<T> => (await adapter.request<T>(root + suffix, identity)).data;
  const snapshot = await webSnapshot(adapter, identity, repo, baseSha), expected = new Map(snapshot.entries), operations: Array<Record<string, string>> = [];
  const existingSpelling = new Map(snapshot.allPaths.map(path => [path.toLowerCase(), path]));
  let oldBytes = 0, changed = false;
  for (const file of files) {
    const old = snapshot.entries.get(file.path), lower = file.path.toLowerCase();
    const parts = file.path.split('/');
    for (let n = 1; n <= parts.length; n++) { const prefix = parts.slice(0, n).join('/'), existing = existingSpelling.get(prefix.toLowerCase()); if (existing && existing !== prefix) throw unsupported(); }
    if (snapshot.allPaths.some(path => path.toLowerCase() === lower && path !== file.path) || snapshot.entries.has(file.path) && file.operation === 'create' || snapshot.allPaths.includes(file.path) && !old || [...snapshot.entries.keys()].some(path => lower.startsWith(path.toLowerCase() + '/') || path.toLowerCase().startsWith(lower + '/'))) throw unsupported();
    if (file.operation !== 'create') {
      if (!old || old.type !== 'blob' || !['100644', '100755'].includes(old.mode)) throw unsupported();
      if (binary) {
        if (typeof old.size !== 'number' || !Number.isSafeInteger(old.size) || old.size < 0) throw unsupported();
        oldBytes += old.size;
        if (old.size > BINARY_CHANGE_MAX_BYTES || oldBytes > BINARY_CHANGE_MAX_BYTES) throw binaryTooLarge();
      } else {
        if ((old.size || 0) > FILE_BYTES) throw unsupported();
        const data = await send<{ content: string; encoding: string; size: number }>(`/git/blobs/${old.sha}`);
        if (data.encoding !== 'base64' || typeof data.content !== 'string') throw unsupported();
        const bytes = Buffer.from(data.content, 'base64'); oldBytes += bytes.length;
        if (bytes.length > FILE_BYTES || oldBytes > TOTAL_BYTES) throw tooLarge();
        if (blobSha(bytes) !== old.sha) throw unsupported();
        if (bytes.includes(0)) throw unsupported();
        try { new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { throw unsupported(); }
      }
    }
    if (file.operation === 'delete') { expected.delete(file.path); operations.push({ operation: 'delete', path: file.path, sha: old!.sha }); changed = true; }
    else {
      const bytes = typeof file.bytes === 'string' ? Buffer.from(file.bytes, 'base64') : file.bytes, sha = blobSha(bytes);
      expected.set(file.path, { path: file.path, type: 'blob', mode: old?.mode || '100644', sha }); changed ||= sha !== old?.sha;
      operations.push({ operation: file.operation, path: file.path, content: typeof file.bytes === 'string' ? file.bytes : bytes.toString('base64'), ...(old ? { sha: old.sha } : {}) });
    }
  }
  if (!changed) throw new PortalError(422, 'NO_CHANGES', '没有可提交的文件修改。');
  return { snapshot, expected, operations };
}

export async function publishWebChanges(adapter: GiteaAdapter, raw: unknown, access: Access, audit?: WebChangeAudit): Promise<WebChangeResult> {
  const v = validateWebChange(raw); return publishByteChanges(adapter, { ...v, files: textBytes(v.files) }, access, false, audit);
}
export async function publishBinaryChanges(adapter: GiteaAdapter, raw: unknown, access: Access, audit?: WebChangeAudit): Promise<WebChangeResult> {
  const v = validateBinaryChange(raw);
  return publishByteChanges(adapter, { ...v, files: binaryBytes(v.files) }, access, true, audit);
}
async function publishByteChanges(adapter: GiteaAdapter, input: Omit<WebChangeRequest, 'files'> & { files: ByteChange[] }, access: Access, binary: boolean, audit?: WebChangeAudit): Promise<WebChangeResult> {
  const initial = await access(), { identity, repo } = initial, actor = { id: identity.user.id, login: identity.user.login };
  const writable = (current: typeof initial) => {
    if (!current.repo.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要项目写入权限。');
    if (current.repo.archived) throw new PortalError(422, 'REPOSITORY_READ_ONLY', '归档项目不能进行网页写入。');
    if (current.repo.empty) throw unsupported();
    if (current.repo.id !== repo.id || current.repo.owner !== repo.owner || current.repo.name !== repo.name || current.identity.user.id !== actor.id || current.identity.user.login !== actor.login) throw new PortalError(409, 'WRITE_CONFLICT', '项目或身份已变化，请停止提交并核对。');
  };
  writable(initial);
  const fresh = async () => writable(await access());
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async <T>(suffix: string, method = 'GET', data?: unknown): Promise<T> => (await adapter.request<T>(root + suffix, identity, {
    method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  })).data;
  const head = async (name: string) => {
    const data = await send<{ name: string; commit: { id: string } }>(`/branches/${encodeURIComponent(name)}`);
    if (data.name !== name) throw unsupported();
    return validCommit(data.commit?.id);
  };
  const note = (event: string, sha = input.baseSha) => audit?.(event, repo.id, identity.user.id, sha, input.newBranch);
  const unknown = () => {
    try { note('web.change.uncertain'); } catch { /* The write is already uncertain; an audit error must not turn it into success. */ }
    return new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '提交结果待核对，请检查目标分支，不要自动重试或更换分支重复提交。');
  };
  const checkBase = async () => {
    if (await head(input.baseBranch) !== input.baseSha) throw new PortalError(409, 'STALE_BASE', '基线版本已变化，请刷新并重新核对修改。');
  };
  await checkBase();
  const { expected, operations } = await prepareByteChanges(adapter, identity, repo, input.baseSha, input.files, binary);
  try { await head(input.newBranch); throw new PortalError(409, 'BRANCH_EXISTS', '目标分支已存在，请先核对是否为前次提交的结果。'); }
  catch (error) { if (!(error instanceof PortalError && error.status === 404)) throw error; }
  await checkBase(); await fresh(); note('web.change.started');
  try {
    const result = await send<{ name: string; commit: { id: string } }>('/branches', 'POST', { new_branch_name: input.newBranch, old_ref_name: input.baseSha });
    if (result.name !== input.newBranch || result.commit?.id !== input.baseSha) throw new Error('Unexpected branch response');
  } catch (error) {
    if (error instanceof PortalError && error.status === 409) throw new PortalError(409, 'WRITE_CONFLICT', '目标分支创建冲突，请核对已有分支，不要覆盖或强推。');
    throw unknown();
  }
  let branchHead: string; try { branchHead = await head(input.newBranch); } catch { throw unknown(); }
  if (branchHead !== input.baseSha) throw new PortalError(409, 'WRITE_CONFLICT', '新分支已被修改，请停止提交并核对。');
  await fresh();
  try {
    const payload = { branch: input.newBranch, message: input.message, force_push: false, files: operations };
    const response = binary ? await adapter.writeBinaryContents(identity, repo, JSON.stringify(payload)) : await send<{ commit: { sha: string } }>('/contents', 'POST', payload);
    const sha = validCommit(response.commit?.sha), output = await webSnapshot(adapter, identity, repo, sha);
    if (output.commit.parents.length !== 1 || output.commit.parents[0].sha !== input.baseSha || output.entries.size !== expected.size || [...expected].some(([path, entry]) => output.entries.get(path)?.sha !== entry.sha || output.entries.get(path)?.mode !== entry.mode)) throw new Error('Unexpected commit result');
    await fresh(); if (await head(input.newBranch) !== sha) throw new Error('Target branch advanced');
    note('web.change.created', sha);
    return { branch: input.newBranch, baseSha: input.baseSha, commitSha: sha, files: input.files.map(({ operation, path }) => ({ operation, path })) };
  } catch { throw unknown(); }
}
