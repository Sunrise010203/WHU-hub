import test from 'node:test';
import assert from 'node:assert/strict';
import type { DependencyContext, DependencyNode } from '../shared/issue-dependencies';
import { projectDependencyClosure } from './project-dependency-closure';
import { PortalError } from './domain';

const node = (id: number, repo = 10): DependencyNode => ({ id, repository_id: repo, owner: 'owner', repository: 'repo' + repo, number: id + 100, kind: id % 2 ? 'issue' : 'pull', title: 'Task ' + id, state: 'open' });
function fixture(nodes: DependencyNode[], edges: number[][]) {
  const byId = new Map(nodes.map(n => [n.id, n])), calls: number[] = [];
  const read = async (n: DependencyNode): Promise<DependencyContext> => {
    calls.push(n.id); const issue = byId.get(n.id)!;
    return { capability: 'issue-dependencies-guarded-v1', issue, dependency: issue, dependencies: edges.filter(e => e[1] === n.id).map(e => byId.get(e[0])!).sort((a, b) => a.id - b.id), blocks: edges.filter(e => e[0] === n.id).map(e => byId.get(e[1])!).sort((a, b) => a.id - b.id), repository_archived: false, dependencies_enabled: true, cross_repository_enabled: true, revision: 'a'.repeat(64), complete: true };
  };
  return { read, calls };
}
const rejects = (run: () => Promise<unknown>, status: number, code: string) => assert.rejects(run, e => e instanceof PortalError && e.status === status && e.code === code);

test('recursive dependencies follow all predecessor and successor hops including cross-repo PR aliases', async () => {
  const nodes = [node(1), node(2, 20), node(3), node(4, 20)], f = fixture(nodes, [[1, 2], [2, 3], [3, 4]]);
  const v = await projectDependencyClosure([nodes[1]], [10, 20], f.read);
  assert.deepEqual(v.nodes.map(n => n.id), [1, 2, 3, 4]); assert.deepEqual(v.edges, [{ from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 4 }]);
  assert.deepEqual([...f.calls].sort(), [1, 2, 3, 4]); assert.equal(v.nodes[1].kind, 'pull');
});
test('duplicate roots and diamond observations visit each Issue once and retain all edges', async () => {
  const nodes = [node(1), node(2), node(3), node(4)], f = fixture(nodes, [[1, 2], [1, 3], [2, 4], [3, 4]]);
  const v = await projectDependencyClosure([nodes[3], nodes[0], nodes[0]], [10], f.read);
  assert.equal(v.nodes.length, 4); assert.equal(v.edges.length, 4); assert.equal(f.calls.length, 4); assert.equal(v.contexts.length, 4);
});
test('cycles and self loops terminate without deleting real edges or hiding downstream work', async () => {
  const nodes = [node(1), node(2), node(3)], f = fixture(nodes, [[1, 1], [1, 2], [2, 1], [2, 3]]);
  const v = await projectDependencyClosure([nodes[0]], [10], f.read); assert.equal(v.nodes.length, 3); assert.equal(v.edges.length, 4); assert.equal(f.calls.length, 3);
});
test('out of scope roots reject before reading and discovered repos are never followed implicitly', async () => {
  const nodes = [node(1), node(2, 20)], f = fixture(nodes, [[1, 2]]);
  await rejects(() => projectDependencyClosure(nodes, [10], f.read), 422, 'PROJECT_PLANNING_SCOPE_REQUIRED'); assert.equal(f.calls.length, 0);
  await rejects(() => projectDependencyClosure([nodes[0]], [10], f.read), 422, 'PROJECT_PLANNING_SCOPE_REQUIRED'); assert.deepEqual(f.calls, [1]);
});
test('source metadata changes and contradictory observations reject instead of absorbing a new snapshot', async () => {
  const a = node(1), b = node(2), f = fixture([a, b], [[1, 2]]);
  await rejects(() => projectDependencyClosure([a], [10], async n => { const c = await f.read(n); return n.id === 2 ? { ...c, issue: { ...c.issue, title: 'Changed' } } : c; }), 409, 'PROJECT_PLANNING_CHANGED');
});
test('each directed relation must be confirmed by both endpoint contexts', async () => {
  const nodes = [node(1), node(2)], f = fixture(nodes, [[1, 2]]);
  await rejects(() => projectDependencyClosure(nodes, [10], async n => { const c = await f.read(n); return n.id === 2 ? { ...c, dependencies: [] } : c; }), 409, 'PROJECT_PLANNING_CHANGED');
});
test('node identity collisions across repositories or discussion numbers reject', async () => {
  const a = node(1), f = fixture([a], []);
  await rejects(() => projectDependencyClosure([a, { ...a, repository_id: 20, repository: 'repo20' }], [10, 20], f.read), 409, 'PROJECT_PLANNING_CHANGED');
  await rejects(() => projectDependencyClosure([a, { ...node(2), number: a.number }], [10], f.read), 409, 'PROJECT_PLANNING_CHANGED');
});
test('repository path aliases cannot silently join different stable repositories', async () => {
  const a = node(1), f = fixture([a], []);
  await rejects(() => projectDependencyClosure([a, { ...node(2), repository: 'renamed' }], [10], f.read), 409, 'PROJECT_PLANNING_CHANGED');
  await rejects(() => projectDependencyClosure([a, { ...node(2, 20), repository: a.repository }], [10, 20], f.read), 409, 'PROJECT_PLANNING_CHANGED');
});
test('the reliable candidate must be exactly the source, not another accessible Issue', async () => {
  const a = node(1), b = node(2), f = fixture([a, b], []);
  await rejects(() => projectDependencyClosure([a], [10], async n => ({ ...await f.read(n), dependency: b })), 409, 'PROJECT_PLANNING_CHANGED');
});
test('read callbacks cannot mutate previously captured endpoint metadata', async () => {
  const nodes = [node(1), node(2)], f = fixture(nodes, [[1, 2]]); let first: DependencyContext | undefined;
  const v = await projectDependencyClosure([nodes[0]], [10], async n => { const c = structuredClone(await f.read(n)); if (n.id === 1) first = c; else first!.issue.title = 'Mutated old object'; return c; });
  assert.equal(v.nodes[0].title, 'Task 1'); assert.equal(v.contexts[0].issue.title, 'Task 1');
});
test('200-node closure is complete and the 201st is rejected without partial output', async () => {
  const nodes = Array.from({ length: 201 }, (_, i) => node(i + 1)), edges = nodes.slice(1).map((n, i) => [nodes[i].id, n.id]);
  const ok = fixture(nodes.slice(0, 200), edges.slice(0, 199)); assert.equal((await projectDependencyClosure([nodes[0]], [10], ok.read)).nodes.length, 200);
  const overflow = fixture(nodes, edges); await rejects(() => projectDependencyClosure([nodes[0]], [10], overflow.read), 413, 'PROJECT_PLANNING_LIMIT'); assert.ok(overflow.calls.length <= 200);
});
test('1000 edges are retained and the 1001st rejects even with a single root', async () => {
  const nodes = Array.from({ length: 46 }, (_, i) => node(i + 1)), edges: number[][] = [];
  for (const a of nodes) for (const b of nodes) if (a.id < b.id) edges.push([a.id, b.id]);
  assert.equal((await projectDependencyClosure([nodes[0]], [10], fixture(nodes, edges.slice(0, 1000)).read)).edges.length, 1000);
  await rejects(() => projectDependencyClosure([nodes[0]], [10], fixture(nodes, edges.slice(0, 1001)).read), 413, 'PROJECT_PLANNING_LIMIT');
});
test('native hidden endpoint or access failure propagates rather than returning a partial closure', async () => {
  const nodes = [node(1), node(2)], f = fixture(nodes, [[1, 2]]);
  await rejects(() => projectDependencyClosure([nodes[0]], [10], async n => { if (n.id === 2) throw new PortalError(404, 'NOT_FOUND', 'hidden'); return f.read(n); }), 404, 'NOT_FOUND');
});
test('empty roots do not read and graph output is deterministic independent of root order', async () => {
  const nodes = [node(1), node(2), node(3)], f = fixture(nodes, [[1, 2], [2, 3]]);
  assert.deepEqual(await projectDependencyClosure([], [10], f.read), { nodes: [], edges: [], contexts: [] }); assert.equal(f.calls.length, 0);
  assert.deepEqual(await projectDependencyClosure([nodes[2], nodes[0]], [10], f.read), await projectDependencyClosure([nodes[0], nodes[2]], [10], f.read));
});
