import test from 'node:test';
import assert from 'node:assert/strict';
import { PortalError } from './domain';
import { parseMembershipContext, type MembershipResponse, type MembershipSelection } from './project-membership-contract';

const selected: MembershipSelection = { repositoryId: 1, owner: 'owner', repository: 'source', projectId: 2, targetId: 4 };
const issue = (id: number) => ({ issue: { id, repository_id: 1, owner: 'owner', repository: 'source', number: id, kind: id === 4 ? 'pull' : 'issue', title: 'PRIVATE-MEMBER-' + id, state: 'open' }, content_sha256: 'b'.repeat(64), updated_unix: 0 });
const row = (id = 1, issueId = 3, projectId = 2) => ({ id, issue_id: issueId, project_id: projectId, stored_column_id: 0, unassigned: true, column_id: null as number | null, sorting: '0' });
const column = (id = 5) => ({ id, project_id: 2, creator_id: 0, title: 'PRIVATE-COLUMN', color: '', default: true, sorting: 0, created_unix: 0, updated_unix: 0 });
const value = () => ({ capability: 'project-membership-guarded-v1', projects_write: true, repository_id: 1, owner: 'owner', repository: 'source', repository_archived: false, project_id: 2, exists: true, project: { id: 2, repository_id: 1, creator_id: 0, title: 'PRIVATE-PROJECT', description: 'line1\nline2', is_closed: false, template_type: 0, card_type: 0, created_unix: 0, updated_unix: 0, closed_date_unix: 0 }, columns: [] as any[], members: [row()] as any[], other_memberships: [] as any[], issues: [issue(3), issue(4)] as any[], target_id: 4, revision: 'a'.repeat(64), complete: true });
const response = (v: unknown = value()): MembershipResponse => ({ status: 200, headers: new Headers({ 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private', 'Content-Type': 'application/json; charset=utf-8' }), data: Buffer.from(JSON.stringify(v)) });
function rejected(r: MembershipResponse, selection = selected, code = 'INVALID_PROJECT_MEMBERSHIP_RESPONSE') {
  assert.throws(() => parseMembershipContext(r, selection), e => e instanceof PortalError && e.code === code && !/PRIVATE|owner|source/.test(e.message));
}

test('membership decoder preserves true unassigned PR selected endpoint and signed int64 strings without numeric coercion', () => {
  const v = value(); v.members[0].sorting = '9223372036854775807'; assert.deepEqual(parseMembershipContext(response(v), selected), v);
  v.members[0].sorting = '-9223372036854775808'; assert.equal(parseMembershipContext(response(v), selected).members[0].sorting, v.members[0].sorting);
});

test('membership decoder requires independent capability status cache JSON and exact complete schema', () => {
  for (const h of ['X-Gitea-Project-Membership', 'Cache-Control', 'Content-Type']) { const r = response(); r.headers.delete(h); rejected(r, selected, h === 'X-Gitea-Project-Membership' ? 'PROJECT_MEMBERSHIP_UNSUPPORTED' : undefined); }
  for (const status of [201, 204, 302, 404]) rejected({ ...response(), status });
  for (const [k, raw] of [['capability', 'issue-relations-guarded-v1'], ['complete', false], ['revision', 'A'.repeat(64)], ['repository_archived', null], ['exists', 1], ['projects_write', null], ['projects_write', 1], ['extra', true]] as const) rejected(response({ ...value(), [k]: raw }));
  for (const k of Object.keys(value())) { const v: any = value(); delete v[k]; rejected(response(v)); }
});

test('membership decoder binds all independently selected repository project and target identities', () => {
  for (const change of [{ repositoryId: 9 }, { owner: 'other' }, { repository: 'other' }, { projectId: 9 }, { targetId: 9 }]) rejected(response(), { ...selected, ...change });
  for (const n of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) rejected(response({ ...value(), project_id: n }));
  for (const change of [{ id: 9 }, { repository_id: 9 }, { card_type: 2 }, { template_type: 3 }, { is_closed: 1 }, { created_unix: 1.5 }, { title: '\ud800' }]) rejected(response({ ...value(), project: { ...value().project, ...change } }));
});

test('membership decoder distinguishes legacy default alias explicit column and true unassigned and rejects ambiguous columns', () => {
  const v = value(); v.columns = [column()]; v.members[0] = { ...row(), unassigned: false, column_id: 5 };
  assert.deepEqual(parseMembershipContext(response(v), selected), v);
  v.members[0].stored_column_id = 5; assert.deepEqual(parseMembershipContext(response(v), selected), v);
  for (const change of [{ unassigned: true }, { column_id: null }, { column_id: 99 }, { stored_column_id: 99 }]) rejected(response({ ...v, members: [{ ...v.members[0], ...change }] }));
  for (const columns of [[], [column(), column()], [column(), { ...column(6), default: true }], [{ ...column(), project_id: 9 }], [{ ...column(), sorting: 128 }], [{ ...column(), color: '#GG0000' }]]) rejected(response({ ...v, columns }));
  rejected(response({ ...v, members: [{ ...row(), unassigned: false, column_id: 5 }], columns: [{ ...column(), default: false }] }));
});

test('membership decoder rejects lossy or malformed ranks and duplicate unsorted foreign orphan or inconsistent memberships', () => {
  for (const sorting of [0, 1.5, '', '01', '-0', '+1', '1e3', '9223372036854775808', '-9223372036854775809', '0\n', ' '.repeat(30)]) rejected(response({ ...value(), members: [{ ...row(), sorting }] }));
  for (const members of [[row(), row()], [row(2), row(1)], [{ ...row(), project_id: 9 }], [{ ...row(), issue_id: 99 }], [{ ...row(), id: Number.MAX_SAFE_INTEGER + 1 }], [{ ...row(), unassigned: true, stored_column_id: 5 }]]) rejected(response({ ...value(), members }));
  for (const other_memberships of [[row(1, 3, 9)], [row(2, 3, 2)], [row(2, 99, 9)], [row(2, 3, 9), row(3, 3, 9)], [row(3, 3, 9), row(2, 4, 9)]]) rejected(response({ ...value(), other_memberships }));
  const v = { ...value(), other_memberships: [row(2, 3, 9)] }; assert.deepEqual(parseMembershipContext(response(v), selected), v);
});

test('membership decoder requires exact Issue PR endpoint coverage stable identities and complete content digests', () => {
  for (const issues of [[], [issue(3)], [issue(3), issue(4), issue(5)], [issue(4), issue(3)], [issue(3), issue(3)], [{ ...issue(3), content_sha256: 'bad' }, issue(4)], [{ ...issue(3), issue: { ...issue(3).issue, repository_id: 9 } }, issue(4)], [issue(3), { ...issue(4), issue: { ...issue(4).issue, number: 3 } }]]) rejected(response({ ...value(), issues }));
  for (const change of [{ kind: 'hidden' }, { state: 'missing' }, { title: 'PRIVATE\nTITLE' }, { title: '\ud800' }, { owner: 'other' }, { repository: 'other' }, { id: 0 }]) rejected(response({ ...value(), issues: [{ ...issue(3), issue: { ...issue(3).issue, ...change } }, issue(4)] }));
});

test('membership decoder accepts authorized missing and closed archive observations but does not infer causal deletion', () => {
  const v = { ...value(), exists: false, project: null, columns: [], members: [], issues: [issue(4)], other_memberships: [row(2, 4, 9)] };
  assert.deepEqual(parseMembershipContext(response(v), selected), v);
  for (const change of [{ project: value().project }, { columns: [column()] }, { members: [row()] }]) rejected(response({ ...v, ...change }));
  const empty = { ...v, target_id: 0, issues: [], other_memberships: [] }; assert.deepEqual(parseMembershipContext(response(empty), { ...selected, targetId: 0 }), empty);
  const historical = { ...value(), repository_archived: true, project: { ...value().project, is_closed: true } }; assert.deepEqual(parseMembershipContext(response(historical), selected), historical);
});

test('membership decoder enforces complete 1000 members 10000 total rows 100 projects and 127 columns without truncation', () => {
  const v = value(); v.members = Array.from({ length: 1000 }, (_, i) => row(i + 1, i + 100)); v.issues = [issue(4), ...v.members.map(r => issue(r.issue_id))];
  assert.equal(parseMembershipContext(response(v), selected).members.length, 1000);
  rejected(response({ ...v, members: [...v.members, row(1001, 1100)], issues: [...v.issues, issue(1100)] }));
  v.other_memberships = Array.from({ length: 9000 }, (_, i) => row(1001 + i, 100 + i % 1000, 3 + Math.floor(i / 1000)));
  assert.equal(parseMembershipContext(response(v), selected).other_memberships.length, 9000);
  rejected(response({ ...v, other_memberships: [...v.other_memberships, row(10001, 100, 99)] }));
  const projects = { ...value(), other_memberships: Array.from({ length: 99 }, (_, i) => row(2 + i, 3, 3 + i)) }; assert.equal(parseMembershipContext(response(projects), selected).other_memberships.length, 99);
  rejected(response({ ...projects, other_memberships: [...projects.other_memberships, row(101, 3, 102)] }));
  const columns = { ...value(), columns: Array.from({ length: 127 }, (_, i) => ({ ...column(5 + i), sorting: i, default: i === 0 })) }; assert.equal(parseMembershipContext(response(columns), selected).columns.length, 127);
  rejected(response({ ...columns, columns: [...columns.columns, { ...column(132), default: false, sorting: 127 }] }));
});

test('membership decoder rejects duplicate escaped keys trailing documents invalid UTF8 oversized and predecoded data', () => {
  const good = JSON.stringify(value());
  for (const raw of [good.slice(0, -1) + ',"complete":true}', good.slice(0, -1) + ',"comple\\u0074e":true}', good + '{}']) rejected({ ...response(), data: Buffer.from(raw) });
  rejected({ ...response(), data: Buffer.concat([Buffer.from(good.slice(0, -1)), Buffer.from([0xff]), Buffer.from('}')]) });
  rejected({ ...response(), data: Buffer.from(' '.repeat(8 * 1024 * 1024) + good) });
  for (const data of [good, value(), undefined]) rejected({ ...response(), data });
});

test('membership decoder requires explicit Projects unit proof rather than inferring write permission from legacy read capability', () => {
  const legacy: any = value(); delete legacy.projects_write;
  const old = response(legacy); old.headers.delete('X-Gitea-Project-Membership-Access');
  rejected(old, selected, 'PROJECT_MEMBERSHIP_UNSUPPORTED');
  const readOnly = { ...value(), projects_write: false }; assert.equal(parseMembershipContext(response(readOnly), selected).projects_write, false);
  const missing = { ...value() } as any; delete missing.projects_write; rejected(response(missing));
});
