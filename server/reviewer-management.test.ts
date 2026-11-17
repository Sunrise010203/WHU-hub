import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { readReviewerManagement, changeReviewerManagement } from './reviewer-management';
import type { Identity } from './domain';

const base = 'a'.repeat(40), head = 'b'.repeat(40), flags = { WEB_PR_REVIEWER_MANAGEMENT_ENABLED: 'true', WEB_PR_REVIEWER_MANAGEMENT_WRITE_ENABLED: 'true' };
const path = '/pulls/1/reviewer-management', query = '?headRepoId=10&base=' + base + '&head=' + head;
const person = (id: number, login: string) => ({ id, login, full_name: login, email: 'PRIVATE-EMAIL' });
const team = (id = 7, name = 'reviewers', scoped = true): any => ({ id, name, organization: scoped ? null : { id: 50, name: 'org' }, permission: 'none', units: ['repo.code', 'repo.pulls'], units_map: { 'repo.code': 'read', 'repo.pulls': 'read' }, visibility: 'private', includes_all_repositories: false, description: 'PRIVATE-TEAM' });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env); Object.assign(f.repo, { created_at: '2026-11-17T00:00:00Z', default_branch: 'main', owner: { id: 50, login: 'org', type: 'Organization' }, fork: false, empty: false });
  const pull: any = { id: 8, number: 1, title: 'Private PR', body: 'PRIVATE-BODY', state: 'open', user: person(1, 'owner'), merged: false, created_at: '', updated_at: '', base: { ref: 'main', sha: base, repo: { id: 10 } }, head: { ref: 'topic', sha: head, repo: { id: 10 } }, requested_reviewers: [person(3, 'reader')], requested_reviewers_teams: [] };
  const state = { pull, cross: false, sourceRead: true, teams: [team()], candidates: [person(1, 'owner'), person(2, 'member'), person(3, 'reader'), person(4, 'other')], before: undefined as undefined | ((p: string, m: string, q: string) => Response | void | Promise<Response | void>), after: undefined as undefined | (() => void | Promise<void>), replies: undefined as undefined | Response };
  const source = { ...structuredClone(f.repo), id: 20, owner: { id: 3, login: 'reader', type: 'User' }, name: 'source', fork: true, parent: { id: 10 }, permissions: { pull: true, push: false, admin: false } };
  f.state.hook = async (p, m, q) => {
    const override = await state.before?.(p, m, q); if (override) return override;
    if (p === '/api/v1/repositories/10') return f.state.denied ? new Response(null, { status: 404 }) : Response.json(f.repo);
    if (p === '/api/v1/repositories/20') return state.sourceRead ? Response.json(source) : new Response(null, { status: 404 });
    if (p === '/api/v1/repos/org/target/pulls/1') return Response.json(state.pull);
    if (p === '/api/v1/repos/org/target/teams') return Response.json(state.teams);
    if (p === '/api/v1/repos/org/target/reviewers') { const params = new URLSearchParams(q), page = Number(params.get('page')); return Response.json(state.candidates.slice((page - 1) * 50, page * 50)); }
    if (p.startsWith('/api/v1/users/')) { const u = state.candidates.find(u => u.login === p.split('/').at(-1)); return u ? Response.json(u) : new Response(null, { status: 404 }); }
    if (/^\/api\/v1\/repos\/(org\/target|reader\/source)\/branches\//.test(p)) { const name = p.split('/').at(-1); return Response.json({ name, commit: { id: name === 'main' ? base : head } }); }
    if (/^\/api\/v1\/repos\/(org\/target|reader\/source)\/git\/commits\//.test(p)) return Response.json({ sha: p.split('/').at(-1) });
    if (p.endsWith('/requested_reviewers') && ['POST', 'DELETE'].includes(m)) {
      const body = f.calls.at(-1)!.body, isTeam = Object.hasOwn(body, 'team_reviewers'), name = body[isTeam ? 'team_reviewers' : 'reviewers'][0], key = isTeam ? 'requested_reviewers_teams' : 'requested_reviewers', selected = isTeam ? { ...state.teams.find(v => v.name === name), organization: { id: 50, name: 'org' } } : state.candidates.find(v => v.login === name);
      if (m === 'POST') state.pull[key].push(selected); else state.pull[key] = state.pull[key].filter((v: any) => isTeam ? v.name !== name : v.login !== name);
      await state.after?.(); return state.replies ?? (m === 'POST' ? Response.json([{ user: isTeam ? null : selected, team: isTeam ? selected : null, state: 'REQUEST_REVIEW' }], { status: 201 }) : new Response(null, { status: 204 }));
    }
  };
  const read = (candidates = false) => f.send('GET', path + (candidates ? '/candidates' : '') + query.replace('headRepoId=10', 'headRepoId=' + (state.cross ? 20 : 10)));
  const change = async (extra: Record<string, unknown> = {}, revision?: string) => { const snapshot = revision ?? (await read()).json().revision; return f.send('POST', path, { headRepoId: state.cross ? 20 : 10, base, head, kind: 'team', action: 'add', targetId: 7, targetName: 'reviewers', expectedRevision: snapshot, confirm: true, nonAtomic: true, ...extra }); };
  return { ...f, management: state, source, read, change, cross() { state.cross = true; pull.head.repo.id = 20; pull.user = person(3, 'reader'); pull.requested_reviewers = [person(4, 'other')]; } };
}
test('reviewer management flags default off strict and write depends on read without enabling old routes', async t => {
  const f = await fixture(t, {}); assert.equal((await f.read()).statusCode, 503); assert.equal(f.writes().length, 0);
  for (const env of [{ WEB_PR_REVIEWER_MANAGEMENT_ENABLED: 'yes' }, { WEB_PR_REVIEWER_MANAGEMENT_WRITE_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_PR_REVIEWER_MANAGEMENT/);
  const read = await fixture(t, { WEB_PR_REVIEWER_MANAGEMENT_ENABLED: 'true' }); assert.equal((await read.read()).statusCode, 200); assert.equal((await read.change()).statusCode, 503); assert.equal((await read.send('GET', '/pulls/1/reviewer-requests' + query)).statusCode, 503);
});
test('minimal mixed snapshot and complete repository-scoped team and personal candidates expose no free native fields', async t => {
  const f = await fixture(t); f.management.pull.requested_reviewers_teams = [team(7, 'reviewers', false)]; const r = await f.read(); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().users, [{ id: 3, login: 'reader', name: 'reader' }]); assert.deepEqual(r.json().teams, [{ id: 7, name: 'reviewers', organization: { id: 50, login: 'org' } }]); assert.equal(r.json().nonAtomic, true); assert.match(r.json().revision, /^[a-f0-9]{64}$/); assert.doesNotMatch(r.body, /PRIVATE|email|units|permission|html_url|https?:/); assert.equal(r.headers['cache-control'], 'no-store, private');
  const c = await f.read(true); assert.equal(c.statusCode, 200, c.body); assert.equal(c.json().users.length, 3); assert.equal(c.json().teams.length, 1); assert.equal(c.json().complete, true); assert.ok(f.calls.every(c => c.path === '/login/oauth/access_token' || c.method === 'GET'));
});
test('team add remove and coexisting personal add remove each dispatch exactly one correctly named native field', async t => {
  const f = await fixture(t); const r = await f.change(); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().teams.length, 1); assert.equal(r.json().users[0].id, 3); const u = await f.change({ kind: 'user', targetId: 4, targetName: 'other' }); assert.equal(u.statusCode, 200, u.body); assert.equal(u.json().teams.length, 1); assert.deepEqual(u.json().users.map((v: any) => v.id).sort(), [3, 4]);
  assert.equal((await f.change({ kind: 'user', action: 'remove', targetId: 4, targetName: 'other' })).statusCode, 200); assert.equal((await f.change({ action: 'remove' })).statusCode, 200); assert.deepEqual(f.writes().map(c => [c.method, c.body]), [['POST', { team_reviewers: ['reviewers'] }], ['POST', { reviewers: ['other'] }], ['DELETE', { reviewers: ['other'] }], ['DELETE', { team_reviewers: ['reviewers'] }]]);
});
test('read-only authorization is sufficient to observe but never to mutate, and org owner is not required', async t => {
  const f = await fixture(t); f.repo.permissions.push = false; assert.equal((await f.read()).statusCode, 200); assert.equal((await f.change()).statusCode, 403); assert.equal(f.writes().length, 0); f.repo.permissions.push = true; assert.equal((await f.change()).statusCode, 200); assert.equal(f.repo.permissions.admin, false);
});
test('HTTP body query URL identities full SHAs and exact mutation fields fail before dispatch', async t => {
  const f = await fixture(t);
  for (const q of ['', query + '&page=1', query + '&headRepoId=10', query.replace('headRepoId=10', 'headRepoId=01'), query.replace(base, 'a'.repeat(7))]) assert.equal((await f.send('GET', path + q)).statusCode, 400, q);
  for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.send(method, path + query, {})).statusCode, 400);
  assert.equal((await f.send('HEAD', path + query)).body, ''); assert.equal((await f.app.inject('/api/portal/v1/repos/10' + path + query)).statusCode, 401);
  for (const extra of [{ kind: 'org' }, { kind: ['team'] }, { action: ['add'] }, { targetId: '7' }, { targetName: '' }, { targetName: ' reviewers' }, { targetName: 'bad\0' }, { confirm: false }, { nonAtomic: false }, { expectedRevision: 'a' }, { reviewers: ['other'] }, { url: 'http://private.invalid' }]) assert.equal((await f.change(extra)).statusCode, 400, JSON.stringify(extra)); assert.equal(f.writes().length, 0);
});
test('wrong identities unit archive closed merged personal target and branch changes refuse before writing', async t => {
  for (const kind of ['personal', 'ownerType', 'orgId', 'archived', 'unit', 'closed', 'merged', 'sha', 'prId']) { const f = await fixture(t); if (kind === 'personal') f.repo.owner.type = 'User'; if (kind === 'ownerType') delete f.repo.owner.type; if (kind === 'orgId') f.repo.owner.id = 0; if (kind === 'archived') f.repo.archived = true; if (kind === 'unit') f.repo.has_pull_requests = false; if (kind === 'closed') f.management.pull.state = 'closed'; if (kind === 'merged') f.management.pull.merged = true; if (kind === 'sha') f.management.pull.head.sha = 'c'.repeat(40); if (kind === 'prId') f.management.pull.id = 0; const r = await f.change({}, 'f'.repeat(64)); assert.ok([404, 409, 422, 502].includes(r.statusCode), kind + r.body); assert.equal(f.writes().length, 0); }
});
test('malformed duplicate foreign or oversized team and person proofs fail whole snapshot', async t => {
  for (const kind of ['missingTeams', 'duplicate', 'foreign', 'missingOrg', 'teamName', 'teamId', 'catalogOrg', 'units', 'duplicateUnits', 'permission', 'tooMany', 'userDuplicate', 'userBad']) { const f = await fixture(t); f.management.pull.requested_reviewers_teams = [team(7, 'reviewers', false)]; const raw = f.management.pull.requested_reviewers_teams[0]; if (kind === 'missingTeams') delete f.management.pull.requested_reviewers_teams; if (kind === 'duplicate') f.management.pull.requested_reviewers_teams.push(structuredClone(raw)); if (kind === 'foreign') raw.organization.id = 99; if (kind === 'missingOrg') raw.organization = null; if (kind === 'teamName') raw.name = '\ud800'; if (kind === 'teamId') raw.id = 0; if (kind === 'catalogOrg') f.management.teams[0].organization = { id: 99, name: 'org' }; if (kind === 'units') delete f.management.teams[0].units_map; if (kind === 'duplicateUnits') f.management.teams[0].units.push('repo.code'); if (kind === 'permission') f.management.teams[0].units_map['repo.code'] = 'root'; if (kind === 'tooMany') f.management.teams = Array.from({ length: 101 }, (_, i) => team(i + 1, 'team' + i)); if (kind === 'userDuplicate') f.management.pull.requested_reviewers.push(person(3, 'reader')); if (kind === 'userBad') f.management.pull.requested_reviewers[0].login = '../reader'; const r = await f.read(); assert.equal(r.statusCode, kind === 'tooMany' ? 413 : 502, kind + r.body); assert.doesNotMatch(r.body, /PRIVATE/); }
});
test('eligibility uses exact bound team ID name and code/pull units, not org membership or caller-supplied path', async t => {
  for (const kind of ['id', 'name', 'unbound', 'code', 'pulls', 'author']) { const f = await fixture(t); if (kind === 'id') f.management.teams[0].id = 99; if (kind === 'name') f.management.teams[0].name = 'renamed'; if (kind === 'unbound') f.management.teams = []; if (kind === 'code') f.management.teams[0].units_map['repo.code'] = 'none'; if (kind === 'pulls') f.management.teams[0].units_map['repo.pulls'] = 'none'; const r = await f.change(kind === 'author' ? { kind: 'user', targetId: 1, targetName: 'owner' } : {}); assert.equal(r.statusCode, 422, kind + r.body); assert.equal(f.writes().length, 0); }
});
test('stale duplicate add nonexistent remove and candidate changes are refused without native write', async t => {
  const f = await fixture(t); assert.equal((await f.change({}, 'f'.repeat(64))).statusCode, 409); assert.equal((await f.change({ action: 'remove' })).statusCode, 409); assert.equal((await f.change()).statusCode, 200); const n = f.writes().length; assert.equal((await f.change()).statusCode, 409); assert.equal(f.writes().length, n);
  const g = await fixture(t), s = (await g.read()).json(); g.management.teams[0].name = 'renamed'; assert.equal((await g.change({}, s.revision)).statusCode, 409); assert.equal(g.writes().length, 0);
});
test('team cleanup permits no-longer-bound requests and personal cleanup permits no-longer-candidate accounts', async t => {
  const f = await fixture(t); f.management.pull.requested_reviewers_teams = [team(7, 'reviewers', false)]; f.management.teams = []; assert.equal((await f.change({ action: 'remove' })).statusCode, 200);
  // Still resolves the same native ID/login; absence from the paged candidate catalog is not a new account proof.
  const g = await fixture(t); const users = g.management.candidates; g.management.before = p => p.endsWith('/reviewers') ? Response.json([]) : p === '/api/v1/users/reader' ? Response.json(users.find(u => u.id === 3)) : undefined; assert.equal((await g.change({ kind: 'user', action: 'remove', targetId: 3, targetName: 'reader' })).statusCode, 200);
});
test('all dispatch-after failures are unknown, preserve the actual edit, never retry or compensate', async t => {
  for (const kind of ['revoked', 'actor', 'metadata', 'extraUser', 'reply', 'badBytes']) { const f = await fixture(t); f.management.after = () => { if (kind === 'revoked') f.state.denied = true; if (kind === 'actor') f.state.actor = 9; if (kind === 'metadata') f.management.teams[0].name = 'changed'; if (kind === 'extraUser') f.management.pull.requested_reviewers.push(person(4, 'other')); }; if (kind === 'reply') f.management.replies = new Response('[]', { status: 200 }); if (kind === 'badBytes') f.management.replies = new Response(new Uint8Array([255]), { status: 201 }); const r = await f.change(); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(r.json().error.code, 'WRITE_OUTCOME_UNKNOWN'); assert.equal(f.management.pull.requested_reviewers_teams.length, 1); assert.equal(f.writes().length, 1); }
});
test('strict native UTF8 parsing and late logout invalidate the complete mixed result', async t => {
  for (const kind of ['pull', 'catalog', 'logout']) { const f = await fixture(t); let count = 0; f.management.before = async p => { if (kind === 'logout' && p.endsWith('/teams') && ++count === 2) await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); if (p === '/api/v1/repos/org/target/' + (kind === 'pull' ? 'pulls/1' : 'teams') && kind !== 'logout') return new Response(new Uint8Array([255])); }; const r = await f.read(); assert.equal(r.statusCode, kind === 'logout' ? 401 : 502, kind + r.body); assert.doesNotMatch(r.body, /PRIVATE/); }
});
test('a request collection change in the final PR read is not ignored as mere authorization refresh', async t => {
  const f = await fixture(t); let n = 0; f.management.before = p => { if (p.endsWith('/pulls/1') && ++n === 5) f.management.pull.requested_reviewers.push(person(4, 'other')); }; assert.equal((await f.read()).statusCode, 409);
});
test('direct personal Fork needs both current repositories and matching author-parent-visibility versions', async t => {
  const f = await fixture(t); f.cross(); assert.equal((await f.change()).statusCode, 200);
  for (const kind of ['revoked', 'parent', 'visibility', 'owner', 'archive']) { const g = await fixture(t); g.cross(); if (kind === 'revoked') g.management.sourceRead = false; if (kind === 'parent') g.source.parent.id = 99; if (kind === 'visibility') g.source.private = false; if (kind === 'owner') g.source.owner.id = 9; if (kind === 'archive') g.source.archived = true; const r = await g.change({}, 'f'.repeat(64)); assert.ok([404, 422].includes(r.statusCode), kind + r.body); assert.equal(g.writes().length, 0); }
  const h = await fixture(t); h.cross(); h.management.after = () => { h.management.sourceRead = false; }; assert.equal((await h.change()).statusCode, 503); assert.equal(h.writes().length, 1);
});
test('strict fixed and independently refreshed actor token and exact supported grant are all bound', async t => {
  for (const kind of ['fixed-token', 'fixed-grant', 'refresh-token', 'refresh-grant', 'duplicate', 'order']) {
    const f = await fixture(t), identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixed', oauthScopes: [...OAUTH_SCOPES] }, refreshed = structuredClone(identity), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher); let a = 0, n = 0;
    const access = async (id: number) => ({ identity: ++a === 1 ? identity : refreshed, repo: await adapter.repo(identity, id) });
    f.management.before = p => { if (p.endsWith('/teams') && ++n === 1) { const obj = kind.startsWith('fixed') ? identity : refreshed; if (kind.endsWith('token')) obj.accessToken = 'changed'; if (kind.endsWith('grant')) obj.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; if (kind === 'duplicate') obj.oauthScopes = [...OAUTH_SCOPES, 'write:user']; if (kind === 'order') obj.oauthScopes = [...obj.oauthScopes!].reverse(); } };
    const run = () => readReviewerManagement(adapter, 10, 1, { headRepoId: '10', base, head }, access); if (kind === 'order') assert.equal((await run()).teams.length, 0); else await assert.rejects(run(), (e: any) => e.status === (kind === 'duplicate' ? 403 : 401));
  }
});
test('audit failure before dispatch writes nothing, completion failure retains one applied team and unknown result', async t => {
  for (const phase of ['started', 'completed']) { const f = await fixture(t), identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixed', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) }); const r = await readReviewerManagement(adapter, 10, 1, { headRepoId: '10', base, head }, access);
    await assert.rejects(changeReviewerManagement(adapter, 10, 1, { headRepoId: 10, base, head, kind: 'team', action: 'add', targetId: 7, targetName: 'reviewers', expectedRevision: r.revision, nonAtomic: true, confirm: true }, access, event => { if (event.endsWith('.' + phase)) throw Error('PRIVATE-AUDIT'); }), phase === 'started' ? /PRIVATE-AUDIT/ : (e: any) => e.code === 'WRITE_OUTCOME_UNKNOWN'); assert.equal(f.writes().length, phase === 'started' ? 0 : 1);
  }
});

test('native Owners team limited visibility is valid in the complete repository catalog', async t => {
  const f = await fixture(t); f.management.teams[0].visibility = 'limited';
  assert.equal((await f.read(true)).statusCode, 200);
});

test('direct Fork rejects an organizational source even when its owner identity matches the author', async t => {
  const f = await fixture(t); f.cross(); f.source.owner.type = 'Organization';
  assert.equal((await f.read()).statusCode, 422); assert.equal(f.writes().length, 0);
});

test('malformed write confirmation or a late PR identity and branch change never reports success', async t => {
  for (const kind of ['wrongId', 'wrongState', 'extra', 'empty', 'prId', 'branch']) {
    const f = await fixture(t);
    if (kind === 'prId' || kind === 'branch') f.management.after = () => { if (kind === 'prId') f.management.pull.id++; else f.management.pull.head.ref = 'different'; };
    else f.management.replies = Response.json(kind === 'empty' ? [] : [{ state: kind === 'wrongState' ? 'APPROVED' : 'REQUEST_REVIEW', team: { id: kind === 'wrongId' ? 99 : 7 } }, ...(kind === 'extra' ? [{}] : [])], { status: 201 });
    assert.equal((await f.change()).statusCode, 503, kind); assert.equal(f.writes().length, 1);
  }
});

test('complete personal candidate budget and duplicates never authorize a partial list', async t => {
  for (const kind of ['full', 'duplicate', 'short']) {
    const f = await fixture(t); f.management.candidates = Array.from({ length: kind === 'full' ? 1000 : 51 }, (_, i) => person(i + 10, 'candidate' + i));
    if (kind === 'duplicate') f.management.candidates[50] = f.management.candidates[0];
    const r = await f.read(true); assert.equal(r.statusCode, kind === 'full' ? 413 : kind === 'duplicate' ? 502 : 200);
    if (kind === 'short') assert.equal(r.json().users.length, 51); assert.equal(f.writes().length, 0);
  }
});

test('requested collections at capacity and a response exceeding the byte envelope are rejected whole', async t => {
  for (const kind of ['teams', 'users', 'envelope']) {
    const f = await fixture(t);
    if (kind === 'teams') f.management.pull.requested_reviewers_teams = Array.from({ length: 100 }, (_, i) => team(i + 20, 'requested' + i, false));
    if (kind === 'users') f.management.pull.requested_reviewers = Array.from({ length: 100 }, (_, i) => person(i + 20, 'requested' + i));
    if (kind === 'envelope') f.management.candidates = Array.from({ length: 300 }, (_, i) => ({ ...person(i + 10, 'candidate' + i), full_name: 'n'.repeat(1000) }));
    const r = kind === 'envelope' ? await f.read(true) : await f.change(kind === 'users' ? { kind: 'user', targetId: 4, targetName: 'other' } : {});
    assert.equal(r.statusCode, 413, kind); assert.equal(f.writes().length, 0);
  }
});

test('organization feedback proves organizational intermediate parents without mistaking them for the personal source', async t => {
  const f = await fixture(t); f.cross(); f.source.parent.id = 40;
  const middle = { ...structuredClone(f.repo), id: 40, name: 'middle', owner: { id: 60, login: 'middle-org', type: 'Organization' }, fork: true, parent: { id: 10 } };
  f.management.before = p => p === '/api/v1/repositories/40' ? Response.json(middle) : undefined;
  const first = await f.read(); assert.equal(first.statusCode, 200, first.body);
  middle.created_at = '2026-11-17T00:01:00Z';
  assert.equal((await f.change({}, first.json().revision)).statusCode, 409); assert.equal(f.writes().length, 0);
  assert.equal((await f.change()).statusCode, 200); assert.equal(f.writes().length, 1);
});
