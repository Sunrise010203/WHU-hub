import { PortalError } from './domain';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import type { RelationContext, RelationNode, RelationEdge } from '../shared/issue-relations';
export type { RelationContext } from '../shared/issue-relations';
export interface RelationSelection { repositoryId: number; owner: string; repository: string; number: number; kind: 'issue' | 'pull'; targetId: number }
export interface RelationResponse { status: number; headers: Headers; data: unknown }
const bad = () => new PortalError(502, 'INVALID_ISSUE_RELATION_RESPONSE', '代码服务未返回完整且可核对的原生结构化关系上下文。');
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
function fields(v: any, keys: string[]): Record<string, any> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || keys.some(k => !Object.hasOwn(v, k))) throw bad(); return v;
}
function text(v: unknown, max: number): string {
  if (typeof v !== 'string' || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || /[\x00-\x1f\x7f-\x9f]/.test(v)) throw bad(); return v;
}
function node(raw: unknown): RelationNode {
  const v = fields(raw, ['id', 'repository_id', 'owner', 'repository', 'number', 'kind', 'title', 'state']);
  if (![v.id, v.repository_id, v.number].every(positive) || !['issue', 'pull'].includes(v.kind) || !['open', 'closed'].includes(v.state)) throw bad();
  const owner = text(v.owner, 100), repository = text(v.repository, 255), title = text(v.title, 4096);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(owner) || !repository || /[\\/?#]/.test(repository) || ['.', '..'].includes(repository)) throw bad();
  return { id: v.id, repository_id: v.repository_id, owner, repository, number: v.number, kind: v.kind, title, state: v.state };
}
function compare(a: RelationEdge, b: RelationEdge): number {
  if (a.type !== b.type) return a.type < b.type ? -1 : 1;
  return a.source.id - b.source.id || a.target.id - b.target.id;
}

export function parseRelationContext(response: RelationResponse, selection: RelationSelection): RelationContext {
  if (response.status !== 200) throw bad();
  if (response.headers.get('X-Gitea-Issue-Relations') !== 'guarded-v1') throw new PortalError(422, 'ISSUE_RELATIONS_UNSUPPORTED', '当前代码服务未证明可靠结构化关系能力，不会降级为旧写接口。');
  if (response.headers.get('Cache-Control') !== 'no-store, private' || !/^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers.get('Content-Type') || '') || !(response.data instanceof Uint8Array) || response.data.byteLength > 8 * 1024 * 1024) throw bad();
  let decoded: unknown;
  try { decoded = parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(response.data)); } catch { throw bad(); }
  const v = fields(decoded, ['capability', 'issue', 'target', 'relations', 'children', 'repository_archived', 'target_repository_archived', 'revision', 'complete']);
  if (v.capability !== 'issue-relations-guarded-v1' || v.complete !== true || typeof v.revision !== 'string' || !/^[a-f0-9]{64}$/.test(v.revision) || ['repository_archived', 'target_repository_archived'].some(k => typeof v[k] !== 'boolean')) throw bad();
  const issue = node(v.issue), target = node(v.target);
  if (issue.repository_id !== selection.repositoryId || issue.owner !== selection.owner || issue.repository !== selection.repository || issue.number !== selection.number || issue.kind !== selection.kind || target.id !== selection.targetId || issue.repository_id === target.repository_id && v.repository_archived !== v.target_repository_archived) throw bad();
  if (!Array.isArray(v.relations) || v.relations.length > 500) throw bad();
  const relations: RelationEdge[] = v.relations.map((raw: unknown) => {
    const e = fields(raw, ['type', 'source', 'target']);
    if (!['parent', 'duplicate', 'related'].includes(e.type)) throw bad();
    const source = node(e.source), target = node(e.target);
    if (source.id !== issue.id && target.id !== issue.id || e.type === 'related' && source.id > target.id) throw bad();
    return { type: e.type, source, target };
  });
  if (relations.some((e, i) => i > 0 && compare(relations[i - 1], e) >= 0)) throw bad();
  const identities = new Map<number, string>(), numbers = new Map<string, number>(), repositories = new Map<number, string>(), paths = new Map<string, number>();
  for (const n of [issue, target, ...relations.flatMap(e => [e.source, e.target])]) {
    const key = JSON.stringify(n), ordinal = `${n.repository_id}:${n.number}`, path = JSON.stringify([n.owner, n.repository]);
    if (identities.has(n.id) && identities.get(n.id) !== key || numbers.has(ordinal) && numbers.get(ordinal) !== n.id || repositories.has(n.repository_id) && repositories.get(n.repository_id) !== path || paths.has(path) && paths.get(path) !== n.repository_id) throw bad();
    identities.set(n.id, key); numbers.set(ordinal, n.id); repositories.set(n.repository_id, path); paths.set(path, n.repository_id);
  }
  const children = fields(v.children, ['open', 'closed', 'total']), actual = { open: 0, closed: 0, total: 0 };
  for (const e of relations) if (e.type === 'parent' && e.target.id === issue.id) { actual.total++; actual[e.source.state]++; }
  for (const k of ['open', 'closed', 'total'] as const) if (!Number.isSafeInteger(children[k]) || children[k] !== actual[k]) throw bad();
  return { capability: v.capability, issue, target, relations, children: actual, repository_archived: v.repository_archived, target_repository_archived: v.target_repository_archived, revision: v.revision, complete: true };
}
