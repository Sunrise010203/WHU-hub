import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { createApp } from './app';

const enabled = { WEB_WIKI_ENABLED: 'true', WEB_WIKI_HISTORY_ENABLED: 'true' }, url = '/wiki/pages/Home/history';
const sha = (n: number) => n.toString(16).padStart(40, 'a');
const commit = (n: number): any => ({ sha: sha(n), message: 'Change ' + n + ' 中文\n', author: { email: 'PRIVATE-AUTHOR' }, commiter: { email: 'PRIVATE-COMMITTER' }, html_url: 'https://secret.invalid' });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = enabled) {
  const f = await issueEditingFixture(t, env); f.repo.has_wiki = true;
  const state = { commits: [commit(1), commit(2)], current: sha(1), count: undefined as number | undefined, before: undefined as undefined | ((p: string, search: string) => Response | void | Promise<Response | void>), page: undefined as undefined | ((n: number) => any[]) };
  f.state.hook = async (p, m, search) => {
    const override = await state.before?.(p, search); if (override) return override; if (f.state.denied) return;
    if (p.endsWith('/wiki/page/Home')) return Response.json({ sub_url: 'Home', title: 'Home', last_commit: { sha: state.current }, commit_count: state.count ?? state.commits.length });
    if (p.endsWith('/wiki/revisions/Home')) { const n = Number(new URLSearchParams(search).get('page')); return Response.json({ commits: state.page ? state.page(n) : state.commits.slice((n - 1) * 30, n * 30), count: state.count ?? state.commits.length }); }
  };
  return { ...f, history: state };
}

test('Wiki history is independently default-off, validates flags/dependency and does not enable writes', async t => {
  const off = await fixture(t, { WEB_WIKI_ENABLED: 'true' }); assert.equal((await off.send('GET', url)).statusCode, 503);
  for (const env of [{ WEB_WIKI_HISTORY_ENABLED: 'yes' }, { WEB_WIKI_HISTORY_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_WIKI/);
  const on = await fixture(t); assert.equal((await on.send('GET', url)).statusCode, 200); assert.equal((await on.send('POST', '/wiki/pages', {})).statusCode, 503); assert.equal(on.writes().length, 0);
});

test('Wiki history projects only page/complete/SHA/message, reads to empty page twice and never leaks identities', async t => {
  const f = await fixture(t), r = await f.send('GET', url); assert.equal(r.statusCode, 200, r.body); const data = r.json();
  assert.deepEqual(data, { name: 'Home', currentCommitSha: sha(1), complete: true, commits: [{ sha: sha(1), message: 'Change 1 中文\n' }, { sha: sha(2), message: 'Change 2 中文\n' }], nonAtomic: true });
  assert.equal(r.headers['cache-control'], 'no-store, private'); assert.doesNotMatch(r.body, /PRIVATE|author|commiter|email|html_url|https?:/); assert.equal(f.calls.filter(c => c.path.includes('/wiki/revisions/')).length, 4); assert.equal(f.writes().length, 0);
});

test('Wiki history supports read members and archive, but denies disabled/external/unknown Wiki without history reads', async t => {
  const f = await fixture(t); f.repo.permissions.push = false; assert.equal((await f.send('GET', url)).statusCode, 200); f.repo.archived = true; assert.equal((await f.send('GET', url)).statusCode, 200);
  for (const kind of ['disabled', 'external', 'unknown']) { const x = await fixture(t); if (kind === 'disabled') x.repo.has_wiki = false; if (kind === 'external') x.repo.external_wiki = { external_wiki_url: 'https://secret.invalid' }; if (kind === 'unknown') delete x.repo.has_wiki; assert.equal((await x.send('GET', url)).statusCode, kind === 'unknown' ? 502 : 422); assert.equal(x.calls.filter(c => c.path.includes('/wiki/revisions/')).length, 0); }
});

test('Wiki history GET/HEAD reject body/query/path traversal; anonymous and demo fail closed', async t => {
  const f = await fixture(t); for (const method of ['GET', 'HEAD'] as const) { assert.equal((await f.send(method, url, {})).statusCode, 400); assert.equal((await f.send(method, url + '?page=1')).statusCode, 400); }
  assert.equal((await f.send('GET', '/wiki/pages/bad%2Fname/history')).statusCode, 400); assert.equal((await f.app.inject('/api/portal/v1/repos/10' + url)).statusCode, 401); assert.equal(f.calls.filter(c => c.path.includes('/wiki/revisions/')).length, 0);
  const app = await createApp({ env: { MODE: 'demo', ...enabled }, staticRoot: false }); t.after(() => app.close()); const initial = await app.inject('/api/portal/v1/me'), cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0];
  const login = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookieOf(initial), origin: 'http://127.0.0.1:4180', 'x-csrf-token': initial.json().csrfToken }, payload: { login: 'lin' } }); assert.equal(login.statusCode, 200);
  const demo = await app.inject({ url: '/api/portal/v1/repos/1' + url, headers: { cookie: cookieOf(login) } }); assert.equal(demo.statusCode, 422);
});

test('Wiki history is complete for exactly100, rejects101 and never treats short native pages as EOF', async t => {
  const f = await fixture(t); f.history.commits = Array.from({ length: 100 }, (_, i) => commit(i + 1)); assert.equal((await f.send('GET', url)).json().commits.length, 100);
  f.history.commits.push(commit(101)); assert.equal((await f.send('GET', url)).statusCode, 413);
  f.history.commits = [commit(1), commit(2), commit(3)]; f.history.page = n => f.history.commits.slice(n - 1, n); assert.equal((await f.send('GET', url)).json().commits.length, 3);
  f.history.page = n => n <= 6 ? [commit(n)] : []; f.history.count = 6; assert.equal((await f.send('GET', url)).statusCode, 413);
});

test('Wiki history rejects duplicate/missing/extra commits, inconsistent counts, malformed SHA/messages without private partial data', async t => {
  for (const kind of ['duplicate', 'missing', 'extra', 'count', 'zero', 'sha', 'message', 'utf8', 'oversize', 'envelope']) {
    const f = await fixture(t); if (kind === 'duplicate') f.history.commits[1] = commit(1); if (kind === 'missing') f.history.count = 3; if (kind === 'extra') f.history.count = 1; if (kind === 'zero') f.history.count = 0;
    if (kind === 'sha') f.history.commits[1].sha = '0'.repeat(40); if (kind === 'message') f.history.commits[1].message = '\0PRIVATE'; if (kind === 'utf8') f.history.commits[1].message = '\ud800'; if (kind === 'oversize') f.history.commits[1].message = 'x'.repeat(4097);
    if (kind === 'count') f.history.before = (p, s) => p.includes('/wiki/revisions/') && s.includes('page=2') ? Response.json({ count: 3, commits: [] }) : undefined;
    if (kind === 'envelope') f.history.before = p => p.includes('/wiki/revisions/') ? Response.json([]) : undefined;
    const r = await f.send('GET', url); assert.ok([409, 413, 502].includes(r.statusCode), kind + r.body); assert.doesNotMatch(r.body, /PRIVATE|Change [12]/); assert.equal(f.writes().length, 0);
  }
});

test('Wiki history discards data on between-pass changes, last-commit mismatch or current page mutation', async t => {
  for (const kind of ['history', 'firstSha', 'page', 'count']) {
    const f = await fixture(t); let reads = 0, pages = 0;
    if (kind === 'firstSha') f.history.commits[0] = commit(99);
    f.history.before = (p, s) => { if (kind === 'history' && p.includes('/wiki/revisions/') && s.includes('page=1') && ++reads === 2) f.history.commits[1].message = 'Changed'; if (p.endsWith('/wiki/page/Home') && ++pages === 2) { if (kind === 'page') f.history.current = sha(99); if (kind === 'count') f.history.count = 3; } };
    const r = await f.send('GET', url); assert.equal(r.statusCode, 409, kind + r.body); assert.doesNotMatch(r.body, /Change [12]|Changed/);
  }
});

test('Wiki history rechecks identity/repo/visibility/unit and revocation after private data reads', async t => {
  for (const kind of ['actor', 'revoke', 'repo', 'visibility', 'unit']) {
    const f = await fixture(t); let n = 0; f.history.before = p => { if (p.includes('/wiki/revisions/') && ++n === 4) { if (kind === 'actor') f.state.actor = 3; if (kind === 'revoke') f.state.denied = true; if (kind === 'repo') f.repo.owner.id = 99; if (kind === 'visibility') f.repo.private = false; if (kind === 'unit') f.repo.has_wiki = false; } };
    const r = await f.send('GET', url); assert.equal(r.statusCode, kind === 'actor' ? 401 : kind === 'revoke' ? 404 : kind === 'unit' ? 422 : 409); assert.doesNotMatch(r.body, /Change [12]|PRIVATE/);
  }
});

test('Wiki history native404/403/redirect/429/network failures cannot produce empty success', async t => {
  for (const status of [403, 404, 302, 429, 500]) { const f = await fixture(t); f.history.before = p => p.includes('/wiki/revisions/') ? new Response(null, { status, headers: status === 302 ? { location: 'https://secret.invalid' } : {} }) : undefined; const r = await f.send('GET', url); assert.equal(r.statusCode, [403, 404].includes(status) ? 404 : status === 429 ? 503 : 502); }
  const f = await fixture(t); f.history.before = p => { if (p.includes('/wiki/revisions/')) throw Error('PRIVATE failure'); }; const r = await f.send('GET', url); assert.equal(r.statusCode, 502); assert.doesNotMatch(r.body, /PRIVATE/);
});

test('Wiki history requires valid numeric totals and a current ordinary supported page, never deleted-page recovery', async t => {
  for (const value of [undefined, null, -1, 1.5, '2', Number.MAX_SAFE_INTEGER + 1]) {
    const f = await fixture(t); f.history.before = p => p.includes('/wiki/revisions/') ? Response.json({ count: value, commits: f.history.commits }) : undefined; assert.equal((await f.send('GET', url)).statusCode, 502);
  }
  for (const kind of ['missing', 'sha', 'name', 'count']) {
    const f = await fixture(t); f.history.before = p => !p.endsWith('/wiki/page/Home') ? undefined : kind === 'missing' ? new Response(null, { status: 404 }) : Response.json({ sub_url: kind === 'name' ? 'Other' : 'Home', title: 'Home', last_commit: { sha: kind === 'sha' ? '0'.repeat(40) : sha(1) }, ...(kind === 'count' ? {} : { commit_count: 2 }) });
    const r = await f.send('GET', url); assert.equal(r.statusCode, kind === 'missing' ? 404 : 502); assert.equal(f.calls.filter(c => c.path.includes('/wiki/revisions/')).length, 0);
  }
});

test('Wiki history success HEAD is bodyless and unusual upstream success status is not accepted', async t => {
  const f = await fixture(t), head = await f.send('HEAD', url); assert.equal(head.statusCode, 200); assert.equal(head.body, ''); assert.equal(head.headers['cache-control'], 'no-store, private');
  f.history.before = p => p.includes('/wiki/revisions/') ? Response.json({ count: 2, commits: f.history.commits }, { status: 202 }) : undefined; assert.equal((await f.send('GET', url)).statusCode, 502); assert.equal(f.writes().length, 0);
});
