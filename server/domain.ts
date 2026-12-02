import type { FileResponse, Repository, RepoPage, RepositorySort, RepositoryFilter, TreeEntry, TreeResponse, User } from '../shared/contracts';

export class PortalError extends Error {
  constructor(public status: number, public code: string, message: string, public upstreamStatus?: number) { super(message); }
}
export const missing = () => new PortalError(404, 'NOT_FOUND', '项目或文件不存在，或你没有访问权限。');
export interface Identity { user: User; accessToken?: string; tokenExpiresAt?: number; oauthScopes?: readonly string[] }
export interface ListOptions {
  scope: 'mine' | 'campus'; query: string; page: number; limit: number;
  sort?: RepositorySort; filter?: RepositoryFilter;
  language?: string; topic?: string; college?: string;
  skipMetadataEnrichment?: boolean;
}
export interface ProjectSnapshot { entries: TreeEntry[]; truncated: boolean; complete?: boolean; blobId?(path: string): string | undefined; readFile(path: string): Promise<FileResponse>; readBytes?(path: string, maxBytes?: number): Promise<Buffer> }
export interface RepositoryAdapter {
  currentUser(identity: Identity): Promise<User>;
  list(identity: Identity, options: ListOptions): Promise<RepoPage>;
  repo(identity: Identity, id: number): Promise<Repository>;
  tree(identity: Identity, id: number, ref: string, path: string): Promise<TreeResponse>;
  file(identity: Identity, id: number, commit: string, path: string): Promise<FileResponse>;
  snapshot(identity: Identity, id: number, commit: string): Promise<ProjectSnapshot>;
}
export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_FILE_LINES = 20_000;
export function validPath(value: unknown, allowEmpty = true): string {
  if (typeof value !== 'string' || value.length > 2048 || (!allowEmpty && !value) || /[\\\x00-\x1f\x7f]/.test(value) || value.startsWith('/') || value.split('/').some(p => p === '..' || p === '.' || (p === '' && value !== ''))) {
    throw new PortalError(400, 'INVALID_PATH', '文件路径无效。');
  }
  return value;
}
export function validCommit(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{40}$/i.test(value)) throw new PortalError(400, 'INVALID_COMMIT', '请使用完整的提交编号读取文件。');
  return value.toLowerCase();
}
export function validRef(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 256 || /[\x00-\x20\x7f\\?*\[~^:]/.test(value) || value.includes('..') || value.includes('@{') || value.startsWith('-') || value.startsWith('/') || value.endsWith('/')) throw new PortalError(400, 'INVALID_REF', '版本名称无效。');
  return value;
}
export function language(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase();
  return ({ ts: 'typescript', tsx: 'tsx', js: 'javascript', jsx: 'jsx', py: 'python', md: 'markdown', json: 'json', yml: 'yaml', yaml: 'yaml', css: 'css', html: 'html', toml: 'toml', sh: 'bash', go: 'go', rs: 'rust', java: 'java', c: 'c', cpp: 'cpp', txt: 'text', csv: 'text' } as Record<string, string>)[ext ?? ''] ?? 'text';
}
export function fileResponse(path: string, commitSha: string, data: Buffer | null, size: number, downloadUrl: string): FileResponse {
  let content: string | null = null;
  let binary = false;
  let truncated = size > MAX_FILE_BYTES;
  if (data && !truncated) {
    binary = data.includes(0);
    if (!binary) {
      try { content = new TextDecoder('utf-8', { fatal: true }).decode(data); }
      catch { binary = true; }
    }
    if (content && content.split('\n').length > MAX_FILE_LINES) { content = null; truncated = true; }
  }
  const utf8Bom = content !== null && data?.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]));
  return { commitSha, path, name: path.split('/').pop()!, size, language: language(path), content, truncated, binary, downloadUrl, ...(utf8Bom && { utf8Bom: true as const }) };
}
