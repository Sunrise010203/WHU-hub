import { PortalError } from './domain';
import { parseNativeReviewJSON } from './native-review-thread-contract';

export interface DependencySelection {
  repositoryId: number; owner: string; repository: string; number: number; kind: 'issue' | 'pull'; dependencyId: number;
}
export interface DependencyResponse { status: number; headers: Headers; data: unknown }
export interface DependencyNode {
  id: number; repository_id: number; owner: string; repository: string; number: number; kind: 'issue' | 'pull'; title: string; state: 'open' | 'closed';
}
export interface DependencyContext {
  capability: 'issue-dependencies-guarded-v1'; issue: DependencyNode; dependency: DependencyNode;
  dependencies: DependencyNode[]; blocks: DependencyNode[]; repository_archived: boolean; dependencies_enabled: boolean;
  cross_repository_enabled: boolean; revision: string; complete: true;
}

const bad = () => new PortalError(502, 'INVALID_ISSUE_DEPENDENCY_RESPONSE', '代码服务未返回完整且可核对的原生依赖上下文。');
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
function fields(v: any, keys: string[]): Record<string, any> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || keys.some(k => !Object.hasOwn(v, k))) throw bad(); return v;
}
function text(v: unknown, max: number): string {
  if (typeof v !== 'string' || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || /[\x00-\x1f\x7f-\x9f]/.test(v)) throw bad(); return v;
}
function node(raw: unknown): DependencyNode {
  const v = fields(raw, ['id', 'repository_id', 'owner', 'repository', 'number', 'kind', 'title', 'state']);
  if (![v.id, v.repository_id, v.number].every(positive) || !['issue', 'pull'].includes(v.kind) || !['open', 'closed'].includes(v.state)) throw bad();
  const owner = text(v.owner, 100), repository = text(v.repository, 255), title = text(v.title, 4096);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(owner) || !repository || /[\\/?#]/.test(repository) || ['.', '..'].includes(repository)) throw bad();
  return { id: v.id, repository_id: v.repository_id, owner, repository, number: v.number, kind: v.kind, title, state: v.state };
}

export function parseDependencyContext(response: DependencyResponse, selection: DependencySelection): DependencyContext {
  if (response.status !== 200) throw bad();
  if (response.headers.get('X-Gitea-Issue-Dependencies') !== 'guarded-v1') throw new PortalError(422, 'ISSUE_DEPENDENCIES_UNSUPPORTED', '当前代码服务未证明可靠依赖能力，不会降级为旧写接口。');
  if (response.headers.get('Cache-Control') !== 'no-store, private' || !/^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers.get('Content-Type') || '') || !(response.data instanceof Uint8Array) || response.data.byteLength > 2 * 1024 * 1024) throw bad();
  let decoded: unknown;
  try { decoded = parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(response.data)); } catch { throw bad(); }
  const v = fields(decoded, ['capability', 'issue', 'dependency', 'dependencies', 'blocks', 'repository_archived', 'dependencies_enabled', 'cross_repository_enabled', 'revision', 'complete']);
  if (v.capability !== 'issue-dependencies-guarded-v1' || v.complete !== true || typeof v.revision !== 'string' || !/^[a-f0-9]{64}$/.test(v.revision) || ['repository_archived', 'dependencies_enabled', 'cross_repository_enabled'].some(k => typeof v[k] !== 'boolean')) throw bad();
  const issue = node(v.issue), dependency = node(v.dependency);
  if (issue.repository_id !== selection.repositoryId || issue.owner !== selection.owner || issue.repository !== selection.repository || issue.number !== selection.number || issue.kind !== selection.kind || dependency.id !== selection.dependencyId) throw bad();
  const list = (raw: unknown) => {
    if (!Array.isArray(raw) || raw.length > 500) throw bad(); const values = raw.map(node);
    if (values.some((n, i) => i > 0 && n.id <= values[i - 1].id)) throw bad(); return values;
  };
  const dependencies = list(v.dependencies), blocks = list(v.blocks), selfDependency = dependencies.some(n => n.id === issue.id), selfBlock = blocks.some(n => n.id === issue.id);
  if (selfDependency !== selfBlock || dependencies.length + blocks.length - Number(selfDependency) > 500) throw bad();
  const identities = new Map<number, string>(), numbers = new Map<string, number>(), repositories = new Map<number, string>(), paths = new Map<string, number>();
  for (const n of [issue, dependency, ...dependencies, ...blocks]) {
    const key = JSON.stringify(n), ordinal = `${n.repository_id}:${n.number}`, path = JSON.stringify([n.owner, n.repository]);
    if (identities.has(n.id) && identities.get(n.id) !== key || numbers.has(ordinal) && numbers.get(ordinal) !== n.id || repositories.has(n.repository_id) && repositories.get(n.repository_id) !== path || paths.has(path) && paths.get(path) !== n.repository_id) throw bad();
    identities.set(n.id, key); numbers.set(ordinal, n.id); repositories.set(n.repository_id, path); paths.set(path, n.repository_id);
  }
  return { capability: v.capability, issue, dependency, dependencies, blocks, repository_archived: v.repository_archived, dependencies_enabled: v.dependencies_enabled, cross_repository_enabled: v.cross_repository_enabled, revision: v.revision, complete: true };
}
