import type { ForkConflict, ForkConflictChoice, ForkConflictEntry, ForkConflictPlan, ForkConflictRead, ForkConflictResult } from '../shared/fork-conflict-resolution';
import type { ForkSyncPreview } from '../shared/fork-sync-preview';
import type { ForkSyncSelection, ForkSyncWritePlan, ForkSyncWriteResult } from '../shared/fork-sync-write';
import type { Repository } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import { positiveId } from './admin-reads';

export const MAX_CONFLICT_FILE = 64 * 1024;
export const MAX_CONFLICT_TOTAL = 256 * 1024;
export const upstreamKey = (upstreamId: number, forkId: number) => `/repos/${upstreamId}/forks/${forkId}`;
export const selectionQuery = (selection: ForkSyncSelection) => new URLSearchParams({ ...selection }).toString();
export const sha = (value: unknown): value is string => typeof value === 'string' && /^(?!0{40}$)[a-f0-9]{40}$/.test(value);
const revision = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const bad = () => Error('服务器返回的 Fork、分支或版本与本次选择不一致，请重新核对。');

export async function listForkAncestors(fork: Repository, signal?: AbortSignal) {
  const seen = new Set([fork.id]), repos: Repository[] = [];
  let node = fork, incomplete = false;
  while (node.fork && repos.length < 17) {
    const id = node.parentId;
    if (!positiveId(id) || seen.has(id)) { incomplete = true; break; }
    try {
      const parent = await request<Repository>(API + '/repos/' + id, signal, { cache: 'no-store' });
      if (parent?.id !== id || parent.permissions?.read !== true || parent.visibility !== fork.visibility || parent.archived || parent.empty
        || typeof parent.owner !== 'string' || !parent.owner || typeof parent.name !== 'string' || !parent.name || !parent.defaultBranch) {
        incomplete = true; break;
      }
      seen.add(id); repos.push(parent); node = parent;
    } catch (error) {
      if (!repos.length || signal?.aborted || !(error instanceof ApiFailure) || ![403, 404].includes(error.status)) throw error;
      incomplete = true; break;
    }
  }
  return { repos, incomplete: incomplete || repos.length === 17 && node.fork };
}

export function checkSyncPreview(value: ForkSyncPreview, selection: ForkSyncSelection, upstreamId: number, forkId: number) {
  if (!value || value.upstreamRepoId !== upstreamId || value.forkRepoId !== forkId || value.upstreamBranch !== selection.upstreamBranch || value.forkBranch !== selection.forkBranch
    || value.upstreamSha !== selection.upstream || value.forkSha !== selection.fork
    || !['identical', 'fork-behind', 'fork-ahead', 'both-have-unique-commits'].includes(value.state)
    || selection.upstream === selection.fork && value.state !== 'identical') throw bad();
  return value;
}

export function checkSyncPlan(value: ForkSyncWritePlan, selection: ForkSyncSelection, upstreamId: number, forkId: number) {
  if (!value || value.upstreamRepoId !== upstreamId || value.forkRepoId !== forkId || value.upstreamBranch !== selection.upstreamBranch || value.forkBranch !== selection.forkBranch
    || value.upstream !== selection.upstream || value.fork !== selection.fork || !revision(value.revision)
    || !['identical', 'fork-ahead', 'fast-forward', 'merge', 'conflict'].includes(value.state)
    || value.nonAtomic !== true || value.historyRetained !== true || value.pullPublicationPossible !== true
    || value.mergePolicy !== 'builtin-text-no-renames-ignore-attributes'
    || (value.state === 'conflict' ? value.treeSha !== undefined : !sha(value.treeSha))) throw bad();
  return value;
}

export function matchesGraph(plan: ForkSyncWritePlan, preview?: ForkSyncPreview) {
  if (!preview) return true;
  if (preview.state === 'identical') return plan.state === 'identical';
  if (preview.state === 'fork-ahead') return plan.state === 'fork-ahead';
  if (preview.state === 'fork-behind') return plan.state === 'fast-forward';
  return plan.state === 'merge' || plan.state === 'conflict';
}

export const conflictSides = ['base', 'fork', 'upstream'] as const;
const pathOk = (path: unknown) => typeof path === 'string' && !!path && path.length <= 2048 && new TextEncoder().encode(path).length <= 4096
  && !/[\\\x00-\x1f\x7f]/.test(path) && !path.split('/').some(part => ['', '.', '..', '.git'].includes(part.toLowerCase()));

export function base64Bytes(value: string) {
  if (typeof value !== 'string' || value.length > 87384) throw bad();
  const decoded = atob(value);
  if (btoa(decoded) !== value || decoded.length > MAX_CONFLICT_FILE) throw bad();
  return Uint8Array.from(decoded, byte => byte.charCodeAt(0));
}
export function asBase64(bytes: Uint8Array) {
  let raw = '';
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw);
}
export function conflictText(entry: ForkConflictEntry) {
  if (entry.contentBase64 === undefined) return undefined;
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(base64Bytes(entry.contentBase64));
    return /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text) ? undefined : text;
  } catch { return undefined; }
}

export function checkConflicts(value: ForkConflictRead, selection: ForkSyncSelection, upstreamId: number, forkId: number) {
  const checked = checkSyncPlan(value, selection, upstreamId, forkId);
  if (checked.state !== 'conflict' || !Array.isArray(value.conflicts) || !value.conflicts.length || value.conflicts.length > 32) throw bad();
  let bytes = 0, previous = '';
  for (const row of value.conflicts) {
    if (!row || !pathOk(row.path) || row.path <= previous || !conflictSides.some(side => row[side] !== undefined)) throw bad();
    previous = row.path;
    for (const side of conflictSides) {
      const entry = row[side];
      if (entry === undefined) continue;
      if (!entry || !['100644', '100755', '120000', '160000'].includes(entry.mode) || !sha(entry.sha)) throw bad();
      if (entry.mode === '160000') { if (entry.contentBase64 !== undefined) throw bad(); }
      else bytes += base64Bytes(entry.contentBase64!).length;
    }
  }
  if (bytes > 512 * 1024) throw bad();
  return value;
}

export function completeChoices(conflicts: ForkConflict[], choices: Map<string, ForkConflictChoice>) {
  let bytes = 0;
  if (choices.size !== conflicts.length) throw Error('请逐一选择每个冲突文件的处理方式。');
  const ordered = conflicts.map(row => {
    const choice = choices.get(row.path);
    if (!choice || choice.path !== row.path) throw bad();
    if (choice.action === 'content') {
      if (!['100644', '100755'].includes(choice.mode)) throw bad();
      bytes += base64Bytes(choice.contentBase64).length;
      return { path: row.path, action: 'content', mode: choice.mode, contentBase64: choice.contentBase64 } as const;
    }
    if (choice.action !== 'delete' && !row[choice.action]) throw bad();
    return { path: row.path, action: choice.action };
  });
  if (bytes > MAX_CONFLICT_TOTAL) throw Error('所有手动编辑及上传内容合计最多 256 KiB。');
  return ordered;
}

export async function checkResolutionPlan(value: ForkConflictPlan, selection: ForkSyncSelection, upstreamId: number, forkId: number, choices: ForkConflictChoice[]) {
  checkSyncPlan(value, selection, upstreamId, forkId);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(choices)));
  const expected = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  if (value.state !== 'merge' || value.operation !== 'conflict-resolution' || value.resolutionHash !== expected) throw bad();
  return value;
}

export function checkSyncResult(value: ForkSyncWriteResult | ForkConflictResult, plan: ForkSyncWritePlan | ForkConflictPlan) {
  const conflict = 'operation' in plan;
  return !!value && value.upstreamRepoId === plan.upstreamRepoId && value.forkRepoId === plan.forkRepoId && value.upstreamSha === plan.upstream
    && value.previousForkSha === plan.fork && value.treeSha === plan.treeSha && sha(value.commitSha)
    && value.nonAtomic === true && value.historyRetained === true && value.pullPublicationPossible === true
    && (conflict ? value.method === 'conflict-resolution' && value.resolutionHash === plan.resolutionHash && value.commitSha !== plan.upstream && value.commitSha !== plan.fork
      : value.method === plan.state && (value.method === 'fast-forward' ? value.commitSha === plan.upstream : value.commitSha !== plan.upstream && value.commitSha !== plan.fork));
}
