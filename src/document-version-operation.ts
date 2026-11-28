import type { FileResponse, PageResult, PullRequest, TreeResponse } from '../shared/contracts';
import type { WebChangeReconcileRequest } from '../shared/version-lifecycle';
import { ApiFailure, request } from './api';

export type SavedDocumentOperation = {
  baseBranch: string;
  fingerprint: WebChangeReconcileRequest;
  commit?: string;
  pullAttempted?: boolean;
  pullNumber?: number;
  reviewer?: { id: number; login: string };
};
export const shaPattern = /^[a-f0-9]{40}$/i;
export function readDocumentOperation(key: string): SavedDocumentOperation | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) || 'null') as SavedDocumentOperation | null;
    if (!data || !data.baseBranch || !data.fingerprint?.branch || !shaPattern.test(data.fingerprint.baseSha) ||
        !Array.isArray(data.fingerprint.files) || data.fingerprint.files.length !== 1) return null;
    return data;
  } catch { return null; }
}

export async function encodeDocument(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const header = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const gitBlob = new Uint8Array(header.length + bytes.length);
  gitBlob.set(header);
  gitBlob.set(bytes, header.length);
  const hash = await crypto.subtle.digest('SHA-1', gitBlob);
  const blobSha = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  const contentBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('无法读取文件，请重新选择。'));
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1]);
    reader.readAsDataURL(file);
  });
  return { blobSha, contentBase64 };
}
export function matchesDocumentPull(pull: PullRequest, repoId: number, op: SavedDocumentOperation) {
  return pull.baseRepoId === repoId && pull.headRepoId === repoId && pull.base === op.baseBranch &&
    pull.head === op.fingerprint.branch && pull.headSha === op.commit && pull.baseSha === op.fingerprint.baseSha;
}
export async function findDocumentPull(prefix: string, repoId: number, op: SavedDocumentOperation) {
  if (op.pullNumber) return request<PullRequest>(`${prefix}/pulls/${op.pullNumber}`);
  const matches: PullRequest[] = [];
  for (let page = 1; page <= 10; page++) {
    const result = await request<PageResult<PullRequest>>(`${prefix}/pulls?state=all&page=${page}`);
    matches.push(...result.items.filter(pull => matchesDocumentPull(pull, repoId, op)));
    if (matches.length > 1) return null;
    if (!result.hasMore) return matches.length === 1 ? request<PullRequest>(`${prefix}/pulls/${matches[0].number}`) : null;
  }
  return null;
}
export async function currentDocument(prefix: string, branch: string, path: string) {
  const tree = await request<TreeResponse>(`${prefix}/tree?${new URLSearchParams({ ref: branch })}`);
  if (!shaPattern.test(tree.commitSha)) throw Error('无法确认当前版本。');
  try {
    const file = await request<FileResponse>(`${prefix}/file?${new URLSearchParams({ commit: tree.commitSha, path })}`);
    if (file.commitSha !== tree.commitSha || file.path !== path) throw Error('服务器返回的文件版本不一致。');
    return { commit: tree.commitSha, exists: true };
  } catch (error) {
    if (!(error instanceof ApiFailure) || error.status !== 404) throw error;
    // Recheck the directory instead of assuming a generic 404 means a new file.
    const folder = path.split('/').slice(0, -1).join('/');
    const dir = await request<TreeResponse>(`${prefix}/tree?${new URLSearchParams({ ref: tree.commitSha, path: folder })}`);
    if (dir.commitSha !== tree.commitSha || dir.path !== folder || dir.entries.some(item => item.path === path)) throw error;
    return { commit: tree.commitSha, exists: false };
  }
}
