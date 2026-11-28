import test from 'node:test';
import assert from 'node:assert/strict';
import { PortalError } from './domain';
import { parseDependencyContext, type DependencySelection, type DependencyResponse } from './issue-dependencies-contract';

const selected: DependencySelection = { repositoryId: 1, owner: 'owner', repository: 'source', number: 1, kind: 'issue', dependencyId: 2 };
const node = (id: number) => ({ id, repository_id: 1, owner: 'owner', repository: 'source', number: id, kind: 'issue', title: 'PRIVATE-DEPENDENCY-' + id, state: 'open' });
const value = () => ({ capability: 'issue-dependencies-guarded-v1', issue: node(1), dependency: { ...node(2), repository_id: 3, repository: 'peer', kind: 'pull' }, dependencies: [], blocks: [], repository_archived: false, dependencies_enabled: true, cross_repository_enabled: true, revision: 'a'.repeat(64), complete: true });
const response = (v: unknown = value()): DependencyResponse => ({ status: 200, headers: new Headers({ 'X-Gitea-Issue-Dependencies': 'guarded-v1', 'Cache-Control': 'no-store, private', 'Content-Type': 'application/json; charset=utf-8' }), data: Buffer.from(JSON.stringify(v)) });
function rejected(r: DependencyResponse, selection = selected, code = 'INVALID_ISSUE_DEPENDENCY_RESPONSE') {
  assert.throws(() => parseDependencyContext(r, selection), e => e instanceof PortalError && e.code === code && !/PRIVATE|peer|owner/.test(e.message));
}

test('dependency consumer accepts a proved complete Issue/PR context without deriving identities from URLs', () => {
  const v = value(); assert.deepEqual(parseDependencyContext(response(v), selected), v);
  const p = { ...v, issue: { ...v.issue, kind: 'pull' } }; assert.deepEqual(parseDependencyContext(response(p), { ...selected, kind: 'pull' }), p);
});

test('dependency consumer requires current capability, status, cache and JSON proof, not version or URL', () => {
  for (const header of ['X-Gitea-Issue-Dependencies', 'Cache-Control', 'Content-Type']) {
    const r = response(); r.headers.delete(header); rejected(r, selected, header === 'X-Gitea-Issue-Dependencies' ? 'ISSUE_DEPENDENCIES_UNSUPPORTED' : undefined);
  }
  const r = response(); r.headers.set('X-Gitea-Issue-Dependencies', 'guarded-v2'); rejected(r, selected, 'ISSUE_DEPENDENCIES_UNSUPPORTED');
  for (const status of [201, 204, 302, 404]) rejected({ ...response(), status });
  for (const [field, raw] of [['capability', 'stock'], ['complete', false], ['revision', 'A'.repeat(64)], ['repository_archived', null], ['dependencies_enabled', 1], ['cross_repository_enabled', 'true']] as const) rejected(response({ ...value(), [field]: raw }));
  rejected(response({ ...value(), next: 'PRIVATE-UNEXPECTED' }));
});

test('dependency consumer rejects source path, kind, stable repository and candidate identity aliases', () => {
  for (const change of [{ repositoryId: 2 }, { owner: 'other' }, { repository: 'renamed' }, { number: 2 }, { kind: 'pull' as const }, { dependencyId: 3 }]) rejected(response(), { ...selected, ...change });
  for (const n of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    rejected(response({ ...value(), issue: { ...node(1), id: n } })); rejected(response({ ...value(), dependency: { ...node(2), repository_id: n } }));
  }
});

test('dependency consumer fails closed on hidden placeholders, missing fields and malformed endpoint text', () => {
  for (const bad of [{}, { id: 9 }, { ...node(9), kind: 'hidden' }, { ...node(9), state: 'redacted' }, { ...node(9), title: 'PRIVATE\nTITLE' }, { ...node(9), title: '\ud800' }, { ...node(9), repository: '../PRIVATE' }, { ...node(9), owner: 'PRIVATE/owner' }, { ...node(9), html_url: 'https://invalid/PRIVATE' }]) rejected(response({ ...value(), dependencies: [bad] }));
  for (const field of Object.keys(node(9))) { const bad: any = node(9); delete bad[field]; rejected(response({ ...value(), blocks: [bad] })); }
  for (const bad of [null, {}, ['PRIVATE'], [{ id: 9 }]]) rejected(response({ ...value(), dependencies: bad }));
});

test('dependency consumer rejects duplicate, unsorted and inconsistent graph identities without partial output', () => {
  for (const deps of [[node(9), node(9)], [node(10), node(9)], [{ ...node(2), title: 'PRIVATE-OTHER' }], [{ ...node(9), number: 1 }]]) rejected(response({ ...value(), dependencies: deps }));
  rejected(response({ ...value(), dependencies: [node(9)], blocks: [{ ...node(9), state: 'closed' }] }));
  rejected(response({ ...value(), issue: { ...node(1), kind: 'pull' }, dependency: node(1) }), { ...selected, kind: 'pull', dependencyId: 1 });
});

test('dependency consumer accepts 500 complete raw edges and legacy self/bidirectional contexts but never 501', () => {
  const edges = Array.from({ length: 500 }, (_, i) => node(100 + i)), full = { ...value(), dependencies: edges };
  assert.equal(parseDependencyContext(response(full), selected).dependencies.length, 500);
  rejected(response({ ...full, blocks: [node(900)] }));
  const self = { ...value(), dependencies: [node(1), ...edges.slice(0, 499)], blocks: [node(1)] };
  assert.equal(parseDependencyContext(response(self), selected).dependencies.length, 500);
  const reciprocal = { ...value(), dependencies: [node(9)], blocks: [node(9)] };
  assert.deepEqual(parseDependencyContext(response(reciprocal), selected), reciprocal);
});

test('dependency consumer retains explicit disabled/archive policy and closed cross-repo nodes for authorized read/repair', () => {
  const v = { ...value(), repository_archived: true, dependencies_enabled: false, cross_repository_enabled: false, dependency: { ...value().dependency, state: 'closed' } };
  assert.deepEqual(parseDependencyContext(response(v), selected), v);
});

test('dependency consumer rejects duplicate JSON members, trailing documents, invalid UTF8 and bounded body overflow', () => {
  const good = JSON.stringify(value());
  for (const text of [good.slice(0, -1) + ',"complete":true}', good + '{}', good.slice(0, -1) + ',"issue":' + JSON.stringify(node(1)) + '}', good.replace('PRIVATE-DEPENDENCY-1', 'PRIVATE\u0000TITLE')]) rejected({ ...response(), data: Buffer.from(text) });
  rejected({ ...response(), data: Buffer.concat([Buffer.from(good.slice(0, -1)), Buffer.from([0xff]), Buffer.from('}')]) });
  rejected({ ...response(), data: Buffer.from(' '.repeat(2 * 1024 * 1024) + good) });
  for (const data of [good, value(), undefined]) rejected({ ...response(), data });
});
