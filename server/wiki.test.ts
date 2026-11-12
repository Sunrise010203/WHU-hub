import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import { createWikiPage, wikiIndex } from './wiki';

const flags = { WEB_WIKI_ENABLED: 'true', WEB_WIKI_WRITE_ENABLED: 'true' }, root = '/wiki/pages';
const row = (name: string, body = '# PRIVATE-WIKI-TEXT'): any => ({ title: name.replaceAll('-', ' '), sub_url: name, last_commit: { sha: 'a'.repeat(40), author: { email: 'SECRET-WIKI-EMAIL' } }, content_base64: Buffer.from(body).toString('base64'), commit_count: 1, sidebar: 'SECRET-SIDEBAR', html_url: 'https://secret.invalid' });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env); f.repo.has_wiki = true;
  const wiki = { available: true, pages: { Home: row('Home'), Guide: row('Guide', 'Other page') } as Record<string, any>, total: undefined as undefined | number, before: undefined as undefined | ((p: string, m: string, search: string) => Response | void | Promise<Response | void>), after: undefined as undefined | (() => void), list: undefined as undefined | ((page: number) => any[]) };
  f.state.hook = async (p, m, search) => {
    const override = await wiki.before?.(p, m, search); if (override) return override; if (f.state.denied) return;
    if (p.endsWith('/wiki/pages')) { if (!wiki.available) return new Response(null, { status: 404 }); const page = Number(new URLSearchParams(search).get('page')), all = Object.values(wiki.pages).sort((a, b) => a.sub_url.localeCompare(b.sub_url)); return Response.json(wiki.list ? wiki.list(page) : all.slice((page - 1) * 30, page * 30), { headers: { 'x-total-count': String(wiki.total ?? all.length) } }); }
    const name = p.split('/').at(-1)!;
    if (p.endsWith('/wiki/new') && m === 'POST') { const body = f.calls.at(-1)!.body; if (wiki.pages[body.title]) return Response.json({}, { status: 400 }); const result = row(body.title, Buffer.from(body.content_base64, 'base64').toString()); result.last_commit.sha = 'b'.repeat(40); wiki.pages[body.title] = result; wiki.available = true; wiki.after?.(); return Response.json(result, { status: 201 }); }
    if (p.includes('/wiki/page/')) {
      const current = wiki.pages[name]; if (!current) return new Response(null, { status: 404 });
      if (m === 'GET') return Response.json(current);
      if (m === 'PATCH') { const body = f.calls.at(-1)!.body; if (!body.title) return Response.json({ message: '[Title]: Required' }, { status: 422 }); current.content_base64 = body.content_base64; current.last_commit.sha = 'c'.repeat(40); current.commit_count++; wiki.after?.(); return Response.json(current); }
      if (m === 'DELETE') { delete wiki.pages[name]; wiki.after?.(); return new Response(null, { status: 204 }); }
    }
  };
  return { ...f, wiki, writes: () => f.calls.filter(c => c.path.includes('/wiki/') && c.method !== 'GET') };
}
const confirm = (s: any, extra = {}) => ({ expectedRevision: s.revision, confirm: true, nonAtomic: true, ...extra });
const snapshot = async (f: Awaited<ReturnType<typeof fixture>>, p = root) => { const r = await f.send('GET', p); assert.equal(r.statusCode, 200, r.body); return r.json(); };

test('Wiki default/read-only flags, strict flags and write dependency', async t => {
  const f = await fixture(t, {}); for (const p of [root, root + '/Home']) assert.equal((await f.send('GET', p)).statusCode, 503);
  const r = await fixture(t, { WEB_WIKI_ENABLED: 'true' }), s = await snapshot(r); assert.equal((await r.send('POST', root, confirm(s, { name: 'New', body: 'new' }))).statusCode, 503);
  for (const env of [{ WEB_WIKI_ENABLED: '1' }, { WEB_WIKI_WRITE_ENABLED: 'yes' }, { WEB_WIKI_WRITE_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_WIKI/);
});
test('Wiki index and page project exact safe fields, never author/email/URL/sidebar', async t => {
  const f = await fixture(t), s = await snapshot(f), p = await snapshot(f, root + '/Home'); assert.equal(s.available, true); assert.equal(s.complete, true); assert.deepEqual(s.pages.map((p: any) => p.name), ['Guide', 'Home']); assert.deepEqual(Object.keys(s.pages[0]).sort(), ['commitSha', 'name', 'title']); assert.equal(p.page.body, '# PRIVATE-WIKI-TEXT'); assert.equal(p.historyRetainedOnDelete, true); assert.match(p.revision, /^[a-f0-9]{64}$/); assert.doesNotMatch(JSON.stringify([s, p]), /SECRET|secret.invalid|author|sidebar|content_base64/);
});
test('actual first-page404 is explicitly unavailable, not an empty complete list;403 never becomes unavailable', async t => {
  const f = await fixture(t); f.wiki.available = false; f.wiki.pages = {}; const s = await snapshot(f); assert.equal(s.available, false); assert.equal(s.complete, false); assert.equal(s.pages, null);
  f.wiki.before = p => p.endsWith('/wiki/pages') ? new Response(null, { status: 403 }) : undefined; assert.equal((await f.send('GET', root)).statusCode, 404);
});
test('unavailable creation requires explicit confirmation and Home, initializes without pretending known empty', async t => {
  const f = await fixture(t); f.wiki.available = false; f.wiki.pages = {}; const s = await snapshot(f);
  for (const extra of [{ name: 'Home', body: 'new' }, { name: 'Other', body: 'new', confirmUnavailable: true }]) assert.equal((await f.send('POST', root, confirm(s, extra))).statusCode, 400);
  const r = await f.send('POST', root, confirm(s, { name: 'Home', body: '# 中文 Home', confirmUnavailable: true })); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().page.body, '# 中文 Home'); assert.equal(f.writes().length, 1);
});
test('writer creates, edits without rename, and deletes one page while other pages are preserved', async t => {
  const f = await fixture(t), other = structuredClone(f.wiki.pages.Guide), s = await snapshot(f);
  const created = await f.send('POST', root, confirm(s, { name: 'NewPage', body: 'New body' })); assert.equal(created.statusCode, 201, created.body);
  const edited = await f.send('POST', root + '/NewPage', confirm(created.json(), { body: 'Edited 中文 body' })); assert.equal(edited.statusCode, 200, edited.body);
  const deleted = await f.send('POST', root + '/NewPage/delete', confirm(edited.json(), { confirmHistoryRetained: true })); assert.equal(deleted.statusCode, 200, deleted.body); assert.equal(deleted.json().deleted, true); assert.equal(deleted.json().historyRetained, true); assert.deepEqual(f.wiki.pages.Guide, other);
  assert.deepEqual(f.writes().map(c => [c.method, c.path.split('/').slice(-2).join('/')]), [['POST', 'wiki/new'], ['PATCH', 'page/NewPage'], ['DELETE', 'page/NewPage']]); assert.equal(f.writes()[1].body.title, 'NewPage');
});
test('read can read but cannot create/edit/delete; archived can read but not write', async t => {
  const f = await fixture(t), s = await snapshot(f), p = await snapshot(f, root + '/Home');
  for (const kind of ['read', 'archive']) { f.repo.permissions.push = kind !== 'read'; f.repo.archived = kind === 'archive'; assert.equal((await f.send('GET', root)).statusCode, 200); for (const [url, v] of [[root, confirm(s, { name: 'New', body: 'new' })], [root + '/Home', confirm(p, { body: 'new' })], [root + '/Home/delete', confirm(p, { confirmHistoryRetained: true })]] as const) assert.equal((await f.send('POST', url, v)).statusCode, kind === 'read' ? 403 : 409); } assert.equal(f.writes().length, 0);
});
test('disabled/external/unknown Wiki units fail closed without reading Wiki content', async t => {
  for (const kind of ['disabled', 'unknown', 'external']) { const f = await fixture(t); if (kind === 'disabled') f.repo.has_wiki = false; if (kind === 'unknown') delete f.repo.has_wiki; if (kind === 'external') f.repo.external_wiki = { external_wiki_url: 'https://secret.invalid' }; assert.equal((await f.send('GET', root)).statusCode, kind === 'unknown' ? 502 : 422); assert.equal(f.calls.filter(c => c.path.includes('/wiki/')).length, 0); }
});
test('Wiki list reads to empty native page, not requested page length; bounds and duplicate pages never truncate', async t => {
  const f = await fixture(t), all = Array.from({ length: 100 }, (_, n) => row('P' + n)); f.wiki.total = 100; f.wiki.list = page => all.slice((page - 1) * 30, page * 30); assert.equal((await snapshot(f)).pages.length, 100);
  f.wiki.list = () => all.slice(0, 30); assert.equal((await f.send('GET', root)).statusCode, 502);
  f.wiki.total = 150; f.wiki.list = page => Array.from({ length: 30 }, (_, n) => row('P' + (page * 30 + n))); assert.equal((await f.send('GET', root)).statusCode, 413);
  f.wiki.total = 2; f.wiki.list = page => page === 1 ? all : []; assert.equal((await f.send('GET', root)).statusCode, 502);
});
test('strict input confirmations, name/path/query/HEAD/size and CSRF boundaries never write', async t => {
  const f = await fixture(t), s = await snapshot(f), p = await snapshot(f, root + '/Home'), v = confirm(s, { name: 'New', body: 'new' });
  for (const key of Object.keys(v)) { const bad: any = { ...v }; delete bad[key]; assert.equal((await f.send('POST', root, bad)).statusCode, 400); }
  for (const extra of [{ expectedRevision: 'x' }, { confirm: false }, { nonAtomic: false }, { name: '../bad' }, { name: 'Space Title' }, { name: '_Sidebar' }, { body: '' }, { body: '\0' }, { body: 'x'.repeat(32769) }, { title: 'rename' }, { actor: 9 }]) assert.equal((await f.send('POST', root, { ...v, ...extra })).statusCode, 400);
  assert.equal((await f.send('POST', root + '/Home/delete', confirm(p))).statusCode, 400); assert.equal((await f.send('POST', root + '/Home', confirm(p, { body: 'new', name: 'Rename' }))).statusCode, 400);
  for (const url of [root, root + '/Home']) { assert.equal((await f.send('GET', url + '?page=1')).statusCode, 400); for (const m of ['GET', 'HEAD'] as const) assert.equal((await f.send(m, url, {})).statusCode, 400); }
  assert.equal((await f.send('GET', root + '/bad%2Fname')).statusCode, 400); assert.equal((await f.send('POST', root, v, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal((await f.send('POST', root, { ...v, body: 'x'.repeat(70000) })).statusCode, 413); assert.equal(f.writes().length, 0);
});
test('duplicate, stale list/content revision and no-op editing are rejected before dispatch', async t => {
  const f = await fixture(t), s = await snapshot(f), p = await snapshot(f, root + '/Home'); assert.equal((await f.send('POST', root, confirm(s, { name: 'Home', body: 'replace' }))).statusCode, 409); assert.equal((await f.send('POST', root + '/Home', confirm(p, { body: '# PRIVATE-WIKI-TEXT' }))).statusCode, 409);
  f.wiki.pages.Guide.last_commit.sha = 'd'.repeat(40); assert.equal((await f.send('POST', root, confirm(s, { name: 'New', body: 'new' }))).statusCode, 409); assert.equal((await f.send('POST', root + '/Home/delete', confirm(p, { confirmHistoryRetained: true }))).statusCode, 409); assert.equal(f.writes().length, 0);
});
test('malformed base64/UTF8/name/commit/page consistency cannot become successful Wiki data', async t => {
  for (const kind of ['base64', 'utf8', 'title', 'name', 'sha', 'missing', 'oversize']) { const f = await fixture(t); const r = f.wiki.pages.Home; if (kind === 'base64') r.content_base64 = '!'; if (kind === 'utf8') r.content_base64 = '/w=='; if (kind === 'title') r.title = '\0'; if (kind === 'name') r.sub_url = '../Other'; if (kind === 'sha') r.last_commit.sha = 'short'; if (kind === 'missing') delete r.content_base64; if (kind === 'oversize') r.content_base64 = Buffer.from('x'.repeat(32769)).toString('base64'); const response = await f.send('GET', root + '/Home'); assert.ok([413, 422, 502].includes(response.statusCode), kind + response.body); assert.doesNotMatch(response.body, /PRIVATE-WIKI-TEXT|SECRET/); }
});
test('final authorization, identity or Wiki unit changes discard private read results', async t => {
  for (const kind of ['actor', 'revoke', 'unit', 'repo']) { const f = await fixture(t); let n = 0; f.wiki.before = (p, m) => { if (p.endsWith('/wiki/pages') && m === 'GET' && ++n === 3) { if (kind === 'actor') f.state.actor = 3; if (kind === 'revoke') f.state.denied = true; if (kind === 'unit') f.repo.has_wiki = false; if (kind === 'repo') f.repo.owner.id = 9; } }; const r = await f.send('GET', root); assert.equal(r.statusCode, kind === 'actor' ? 401 : kind === 'revoke' ? 404 : kind === 'unit' ? 422 : 409); assert.doesNotMatch(r.body, /PRIVATE-WIKI-TEXT|SECRET/); }
});
test('native hidden403 after delete never proves absence; every dispatched error is single uncertain write', async t => {
  for (const op of ['create', 'edit', 'delete']) for (const kind of ['network', '403', '404', '500', 'state', 'actor', 'revoke', 'other', 'hidden403']) {
    const f = await fixture(t), s = await snapshot(f, op === 'create' ? root : root + '/Home');
    if (/^\d+$/.test(kind)) f.wiki.before = (p, m) => p.includes('/wiki/') && m !== 'GET' ? new Response(null, { status: Number(kind) }) : undefined;
    else f.wiki.after = () => { if (kind === 'network') throw Error('reply lost'); if (kind === 'actor') f.state.actor = 3; if (kind === 'revoke') f.state.denied = true; if (kind === 'state') { if (op === 'create') delete f.wiki.pages.New; if (op === 'edit') f.wiki.pages.Home.content_base64 = Buffer.from('wrong').toString('base64'); if (op === 'delete') f.wiki.pages.Home = row('Home'); } if (kind === 'other') f.wiki.pages.Guide.last_commit.sha = 'd'.repeat(40); if (kind === 'hidden403') f.wiki.before = (p, m) => p.includes('/wiki/page/') && m === 'GET' ? new Response(null, { status: 403 }) : undefined; };
    const extra = op === 'create' ? { name: 'New', body: 'new' } : op === 'edit' ? { body: 'new' } : { confirmHistoryRetained: true }, url = op === 'create' ? root : root + '/Home' + (op === 'delete' ? '/delete' : ''); const r = await f.send('POST', url, confirm(s, extra)); assert.equal(r.statusCode, 503, op + kind + r.body); assert.equal(r.json().error.code, 'WIKI_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1);
  }
});
test('Wiki maintenance and anonymous requests cannot dispatch', async t => {
  const f = await fixture(t, { ...flags, MAINTENANCE_MODE: 'true' }), s = await snapshot(f); assert.equal((await f.send('POST', root, confirm(s, { name: 'New', body: 'new' }))).statusCode, 503); assert.equal((await f.app.inject('/api/portal/v1/repos/10' + root)).statusCode, 401); assert.equal(f.writes().length, 0);
});
test('Wiki revision binds repository owner identity and visibility across requests', async t => {
  for (const kind of ['owner', 'visibility']) { const f = await fixture(t), s = await snapshot(f); if (kind === 'owner') f.repo.owner.id = 9; else f.repo.private = false; const r = await f.send('POST', root, confirm(s, { name: 'New', body: 'new' })); assert.equal(r.statusCode, 409); assert.equal(f.writes().length, 0); }
});
test('Wiki requires exact consistent totals and valid index rows, not partial/truncated success', async t => {
  for (const kind of ['missing', 'negative', 'wrong', 'object', 'status', 'late404']) { const f = await fixture(t); f.wiki.before = (p, m, search) => { if (p.endsWith('/wiki/pages') && m === 'GET') { const page = Number(new URLSearchParams(search).get('page')); if (kind === 'late404' && page === 2) return new Response(null, { status: 404 }); if (kind === 'late404') return; return Response.json(kind === 'object' ? {} : Object.values(f.wiki.pages), { status: kind === 'status' ? 202 : 200, headers: kind === 'missing' ? {} : { 'x-total-count': kind === 'negative' ? '-1' : '9' } }); } }; assert.equal((await f.send('GET', root)).statusCode, 502, kind); }
});
test('Wiki rejects late pre-dispatch changes in list, current actor, write role or unit', async t => {
  for (const kind of ['page', 'actor', 'role', 'unit']) { const f = await fixture(t), s = await snapshot(f); let n = 0; f.wiki.before = (p, m) => { if (p.endsWith('/wiki/pages') && m === 'GET' && ++n === 3) { if (kind === 'page') f.wiki.pages.Guide.last_commit.sha = 'e'.repeat(40); if (kind === 'actor') f.state.actor = 3; if (kind === 'role') f.repo.permissions.push = false; if (kind === 'unit') f.repo.has_wiki = false; } }; assert.equal((await f.send('POST', root, confirm(s, { name: 'New', body: 'new' }))).statusCode, kind === 'actor' ? 401 : kind === 'role' ? 403 : kind === 'unit' ? 422 : 409); assert.equal(f.writes().length, 0); }
});
test('create forbids native name normalization and edit forwards only the unchanged native title', async t => {
  const f = await fixture(t), s = await snapshot(f); for (const name of ['Guide_2', 'Guide-2', 'Guide.md', 'Wiki 中文']) assert.equal((await f.send('POST', root, confirm(s, { name, body: 'new' }))).statusCode, 400);
  f.wiki.pages['Space-Title'] = row('Space-Title', 'old'); const p = await snapshot(f, root + '/Space-Title'), r = await f.send('POST', root + '/Space-Title', confirm(p, { body: 'new' })); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().page.name, 'Space-Title'); assert.equal(r.json().page.title, 'Space Title'); assert.equal(f.writes().at(-1)!.body.title, 'Space Title');
});
test('deleting the last page returns a proven available empty Wiki, not history erasure', async t => {
  const f = await fixture(t); delete f.wiki.pages.Guide; const s = await snapshot(f, root + '/Home'), r = await f.send('POST', root + '/Home/delete', confirm(s, { confirmHistoryRetained: true })); assert.equal(r.statusCode, 200, r.body); const index = await snapshot(f); assert.equal(index.available, true); assert.deepEqual(index.pages, []);
});
test('Wiki rejects direct unsupported grants and detects logout during private reads', async t => {
  const f = await fixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher);
  for (const oauthScopes of [undefined, ['read:user'], [...OAUTH_SCOPES, 'write:admin']]) { const identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture', oauthScopes }; const c = await MetadataContext.open(adapter, 10, async () => ({ identity, repo: await adapter.repo(identity, 10) }), () => {}, false); await assert.rejects(async () => wikiIndex(c), (e: any) => e.status === 403); }
  f.wiki.before = async p => { if (p.endsWith('/wiki/pages')) { f.wiki.before = undefined; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } }; assert.equal((await f.send('GET', root)).statusCode, 401);
});
test('Wiki audit is ID/digest-only and failed audit becomes one uncertain write', async t => {
  for (const fail of [false, true]) { const f = await fixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-token', oauthScopes: OAUTH_SCOPES }, events: any[] = []; const c = await MetadataContext.open(adapter, 10, async () => ({ identity, repo: await adapter.repo(identity, 10) }), (...e) => { events.push(e); if (fail) throw Error('audit failed'); }, false), s = await wikiIndex(c), write = () => createWikiPage(c, confirm(s, { name: 'New', body: '# PRIVATE-WIKI-TEXT' })); if (fail) await assert.rejects(write(), (e: any) => e.code === 'WIKI_WRITE_UNCERTAIN'); else await write(); assert.equal(events.length, 1); assert.deepEqual(events[0].slice(0, 3), ['wiki.created', 10, 2]); assert.match(events[0][3], /^[a-f0-9]{64}:[a-f0-9]{40}:non-atomic$/); assert.doesNotMatch(JSON.stringify(events), /PRIVATE|New|fixture-token|SECRET/); assert.equal(f.writes().length, 1); }
});

test('complex native title codec is readable and deletable but editing is rejected before dispatch', async t => {
  for (const [name, title] of [['Guide-2_Test.-', 'Guide-2_Test'], ['Other', 'Different'], ['Number-2', 'Number  2']]) {
    const f = await fixture(t); f.wiki.pages[name] = { ...row(name), title }; const p = await snapshot(f, root + '/' + name);
    assert.equal((await f.send('POST', root + '/' + name, confirm(p, { body: 'new', title: 'Rename' }))).statusCode, 400);
    const r = await f.send('POST', root + '/' + name, confirm(p, { body: 'new' })); assert.equal(r.statusCode, 422, r.body); assert.equal(r.json().error.code, 'UNSUPPORTED_WIKI_EDIT_NAME'); assert.equal(f.writes().length, 0);
    assert.equal((await f.send('POST', root + '/' + name + '/delete', confirm(p, { confirmHistoryRetained: true }))).statusCode, 200);
  }
});
