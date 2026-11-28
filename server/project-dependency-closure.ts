import type { DependencyContext, DependencyNode } from '../shared/issue-dependencies';
import { isDeepStrictEqual } from 'node:util';
import { PortalError } from './domain';

const changed = () => new PortalError(409, 'PROJECT_PLANNING_CHANGED', '完整递归依赖或端点身份已变化，请重新读取。');
const limit = () => new PortalError(413, 'PROJECT_PLANNING_LIMIT', '完整递归规划超过容量，不会截断节点或依赖。');

// The reader must authorize the current node and strictly decode reliable native
// bytes with that node as its own read-only candidate; no legacy list fallback.
export async function projectDependencyClosure(roots: DependencyNode[], repositories: number[], read: (node: DependencyNode) => Promise<DependencyContext>) {
  const allowed = new Set(repositories), nodes = new Map<number, DependencyNode>(), contexts = new Map<number, DependencyContext>();
  const numbers = new Map<string, number>(), repoPaths = new Map<number, string>(), pathRepos = new Map<string, number>(), queue: number[] = [];
  const edges = new Map<string, { from: number; to: number }>();
  const add = (n: DependencyNode) => {
    if (!allowed.has(n.repository_id)) throw new PortalError(422, 'PROJECT_PLANNING_SCOPE_REQUIRED', '递归依赖超出明确选择的仓库范围，请选择完整范围后重读。');
    const previous = nodes.get(n.id), ordinal = `${n.repository_id}:${n.number}`, path = JSON.stringify([n.owner, n.repository]);
    if (previous && !isDeepStrictEqual(previous, n) || numbers.has(ordinal) && numbers.get(ordinal) !== n.id || repoPaths.has(n.repository_id) && repoPaths.get(n.repository_id) !== path || pathRepos.has(path) && pathRepos.get(path) !== n.repository_id) throw changed();
    if (!previous) {
      if (nodes.size >= 200) throw limit();
      nodes.set(n.id, structuredClone(n)); queue.push(n.id); numbers.set(ordinal, n.id); repoPaths.set(n.repository_id, path); pathRepos.set(path, n.repository_id);
    }
  };
  const edge = (from: number, to: number) => { edges.set(`${from}:${to}`, { from, to }); if (edges.size > 1000) throw limit(); };
  for (const root of roots) add(root);
  for (let i = 0; i < queue.length; i++) {
    const expected = nodes.get(queue[i])!, c = await read(structuredClone(expected));
    if (!isDeepStrictEqual(c.issue, expected) || !isDeepStrictEqual(c.dependency, expected)) throw changed();
    contexts.set(expected.id, structuredClone(c));
    for (const n of c.dependencies) { add(n); edge(n.id, expected.id); }
    for (const n of c.blocks) { add(n); edge(expected.id, n.id); }
  }
  for (const e of edges.values()) {
    if (!contexts.get(e.from)!.blocks.some(n => n.id === e.to) || !contexts.get(e.to)!.dependencies.some(n => n.id === e.from)) throw changed();
  }
  return { nodes: [...nodes.values()].sort((a, b) => a.id - b.id), edges: [...edges.values()].sort((a, b) => a.from - b.from || a.to - b.to), contexts: [...contexts.values()].sort((a, b) => a.issue.id - b.issue.id) };
}
