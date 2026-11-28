import test from 'node:test';
import assert from 'node:assert/strict';
import { PortalError } from './domain';
import { parseRelationContext, type RelationResponse, type RelationSelection } from './issue-relations-contract';

const selected: RelationSelection = { repositoryId: 1, owner: 'owner', repository: 'source', number: 1, kind: 'issue', targetId: 2 };
const node = (id: number) => ({ id, repository_id: 1, owner: 'owner', repository: 'source', number: id, kind: 'issue', title: 'PRIVATE-RELATION-' + id, state: 'open' });
const value = () => ({ capability: 'issue-relations-guarded-v1', issue: node(1), target: { ...node(2), repository_id: 3, repository: 'peer', kind: 'pull' }, relations: [] as any[], children: { open: 0, closed: 0, total: 0 }, repository_archived: false, target_repository_archived: false, revision: 'a'.repeat(64), complete: true });
const edge = (type = 'related', source = node(1), target = node(9)) => ({ type, source, target });
const response = (v: unknown = value()): RelationResponse => ({ status: 200, headers: new Headers({ 'X-Gitea-Issue-Relations': 'guarded-v1', 'Cache-Control': 'no-store, private', 'Content-Type': 'application/json; charset=utf-8' }), data: Buffer.from(JSON.stringify(v)) });
function rejected(r: RelationResponse, selection = selected, code = 'INVALID_ISSUE_RELATION_RESPONSE') {
  assert.throws(() => parseRelationContext(r, selection), e => e instanceof PortalError && e.code === code && !/PRIVATE|peer|owner/.test(e.message));
}

test('relation decoder accepts independent Issue PR and cross-repository selection without URL identity', () => {
  const v = value(); assert.deepEqual(parseRelationContext(response(v), selected), v);
  const p = { ...v, issue: { ...v.issue, kind: 'pull' }, relations: [edge('duplicate', { ...node(1), kind: 'pull' })] };
  assert.deepEqual(parseRelationContext(response(p), { ...selected, kind: 'pull' }), p);
});

test('relation decoder requires its own capability cache JSON status and exact complete schema', () => {
  for (const h of ['X-Gitea-Issue-Relations', 'Cache-Control', 'Content-Type']) { const r = response(); r.headers.delete(h); rejected(r, selected, h === 'X-Gitea-Issue-Relations' ? 'ISSUE_RELATIONS_UNSUPPORTED' : undefined); }
  const r = response(); r.headers.delete('X-Gitea-Issue-Relations'); r.headers.set('X-Gitea-Issue-Dependencies', 'guarded-v1'); rejected(r, selected, 'ISSUE_RELATIONS_UNSUPPORTED');
  for (const status of [201, 204, 302, 404]) rejected({ ...response(), status });
  for (const [key, raw] of [['capability', 'issue-dependencies-guarded-v1'], ['complete', false], ['revision', 'A'.repeat(64)], ['repository_archived', null], ['target_repository_archived', 1], ['extra', 'PRIVATE']] as const) rejected(response({ ...value(), [key]: raw }));
  for (const key of Object.keys(value())) { const v: any = value(); delete v[key]; rejected(response(v)); }
});

test('relation decoder binds independently selected source path kind and target stable ID', () => {
  for (const change of [{ repositoryId: 2 }, { owner: 'other' }, { repository: 'other' }, { number: 2 }, { kind: 'pull' as const }, { targetId: 3 }]) rejected(response(), { ...selected, ...change });
  for (const id of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) rejected(response({ ...value(), target: { ...value().target, id } }));
});

test('relation decoder rejects hidden malformed and inconsistent endpoint identities as one whole response', () => {
  for (const bad of [{}, { id: 9 }, { ...node(9), kind: 'hidden' }, { ...node(9), state: 'redacted' }, { ...node(9), title: 'PRIVATE\nTITLE' }, { ...node(9), title: '\ud800' }, { ...node(9), repository: '../PRIVATE' }, { ...node(9), owner: 'PRIVATE/owner' }, { ...node(9), html_url: 'https://invalid/PRIVATE' }]) rejected(response({ ...value(), relations: [edge('parent', node(1), bad as any)] }));
  for (const key of Object.keys(node(9))) { const bad: any = node(9); delete bad[key]; rejected(response({ ...value(), relations: [edge('parent', bad)] })); }
  for (const other of [{ ...node(1), title: 'PRIVATE-OTHER' }, { ...node(9), number: 1 }, { ...node(9), repository: 'alias' }, { ...node(9), repository_id: 99 }]) rejected(response({ ...value(), relations: [edge('parent', node(1), other)] }));
  rejected(response({ ...value(), relations: [edge('parent'), edge('related', node(1), { ...node(9), state: 'closed' })] }));
  rejected(response({ ...value(), target: { ...node(1), kind: 'pull' } }), { ...selected, targetId: 1 });
});

test('relation decoder requires source adjacency unique sorted typed edges and canonical symmetric orientation', () => {
  for (const relations of [null, {}, [edge('unknown')], [edge(), edge()], [edge('related'), edge('parent')], [edge('parent', node(1), node(10)), edge('parent')], [edge('related', node(9), node(1))], [edge('parent', node(8), node(9))], [{ ...edge(), id: 1 }]]) rejected(response({ ...value(), relations }));
  const v = { ...value(), relations: [edge('parent', node(9), node(1)), edge('related')], children: { open: 1, closed: 0, total: 1 } }; assert.deepEqual(parseRelationContext(response(v), selected), v);
});

test('relation decoder derives complete child counts from current parent in-edges including closed PRs', () => {
  const v = { ...value(), relations: [edge('parent', node(9), node(1)), edge('parent', { ...node(10), kind: 'pull', state: 'closed' }, node(1)), edge('related')], children: { open: 1, closed: 1, total: 2 } };
  assert.deepEqual(parseRelationContext(response(v), selected), v);
  for (const children of [null, {}, { open: 2, closed: 0, total: 2 }, { open: 1, closed: 1, total: 3 }, { open: -1, closed: 3, total: 2 }, { open: 1.5, closed: 0.5, total: 2 }, { open: 1, closed: 1, total: 2, extra: true }]) rejected(response({ ...v, children }));
});

test('relation decoder accepts 500 complete raw edges and legacy repair contexts but never 501', () => {
  const v = { ...value(), relations: Array.from({ length: 500 }, (_, i) => edge('parent', node(100 + i), node(1))), children: { open: 500, closed: 0, total: 500 } };
  assert.equal(parseRelationContext(response(v), selected).relations.length, 500);
  rejected(response({ ...v, relations: [...v.relations, edge('related')] }));
  const legacy = { ...value(), relations: [edge('parent', node(1), node(1)), edge('parent', node(1), node(9)), edge('parent', node(9), node(1)), edge('related', node(1), node(1))], children: { open: 2, closed: 0, total: 2 } };
  assert.deepEqual(parseRelationContext(response(legacy), selected), legacy);
});

test('relation decoder retains explicit archive and closed state for authorized read but rejects same-repo archive disagreement', () => {
  const v = { ...value(), repository_archived: true, target_repository_archived: true, target: { ...value().target, state: 'closed' } }; assert.deepEqual(parseRelationContext(response(v), selected), v);
  rejected(response({ ...value(), target: node(2), repository_archived: true }));
});

test('relation decoder rejects duplicate escaped JSON keys trailing documents malformed UTF8 and oversized body', () => {
  const good = JSON.stringify(value());
  for (const raw of [good.slice(0, -1) + ',"complete":true}', good.slice(0, -1) + ',"comple\\u0074e":true}', good + '{}', good.replace('PRIVATE-RELATION-1', 'PRIVATE\u0000TITLE')]) rejected({ ...response(), data: Buffer.from(raw) });
  rejected({ ...response(), data: Buffer.concat([Buffer.from(good.slice(0, -1)), Buffer.from([0xff]), Buffer.from('}')]) });
  rejected({ ...response(), data: Buffer.from(' '.repeat(8 * 1024 * 1024) + good) });
  for (const data of [good, value(), undefined]) rejected({ ...response(), data });
});
