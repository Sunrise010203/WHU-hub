import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import type { Identity } from './domain';
import { editWikiPage } from './wiki';

const flags = { WEB_WIKI_ENABLED: 'true', WEB_WIKI_WRITE_ENABLED: 'true', WEB_WIKI_UNICODE_READ_ENABLED: 'true', WEB_WIKI_UNICODE_WRITE_ENABLED: 'true', WEB_WIKI_HISTORY_ENABLED: 'true' }, root = '/wiki/pages';
const row = (name: string, body = '# Synthetic body\r\n'): any => ({ title: name.replaceAll('-', ' '), sub_url: encodeURIComponent(name), last_commit: { sha: 'a'.repeat(40), author: { email: 'PRIVATE-EMAIL' } }, content_base64: Buffer.from(body).toString('base64'), commit_count: 1, sidebar: 'PRIVATE-SIDEBAR' });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env); f.repo.has_wiki = true;
  const wiki = { pages: { Home: row('Home'), 中文指南: row('中文指南'), '日本語-ガイド': row('日本語-ガイド'), Café: row('Café') } as Record<string, any>, available: true, hook: undefined as undefined | ((p: string, m: string, q: string) => Response | void | Promise<Response | void>), after: undefined as undefined | (() => void | Promise<void>), count: 0 };
  f.state.hook = async (p, m, q) => {
    const override = await wiki.hook?.(p, m, q); if (override) return override; if (f.state.denied) return;
    if (p.endsWith('/wiki/pages')) { const page = Number(new URLSearchParams(q).get('page')), rows = Object.values(wiki.pages); return wiki.available ? Response.json(rows.slice((page - 1) * 20, page * 20), { headers: { 'x-total-count': String(rows.length) } }) : new Response(null, { status: 404 }); }
    if (p.endsWith('/wiki/new') && m === 'POST') { const v = f.calls.at(-1)!.body; const r = row(v.title, Buffer.from(v.content_base64, 'base64').toString()); r.last_commit.sha = (++wiki.count).toString(16).padStart(40, '0'); wiki.pages[v.title] = r; wiki.available = true; const result = structuredClone(r); await wiki.after?.(); return Response.json(result, { status: 201 }); }
    if (p.includes('/wiki/page/')) { const name = decodeURIComponent(p.split('/').at(-1)!), r = wiki.pages[name]; if (!r) return new Response(null, { status: 404 });
      if (m === 'PATCH') { r.content_base64 = f.calls.at(-1)!.body.content_base64; r.last_commit.sha = (++wiki.count).toString(16).padStart(40, '0'); r.commit_count++; const result = structuredClone(r); await wiki.after?.(); return Response.json(result); }
      if (m === 'DELETE') { delete wiki.pages[name]; await wiki.after?.(); return new Response(null, { status: 204 }); } return Response.json(r);
    }
    if (p.includes('/wiki/revisions/')) { const r = wiki.pages[decodeURIComponent(p.split('/').at(-1)!)], page = Number(new URLSearchParams(q).get('page')); return Response.json({ count: 1, commits: page === 1 ? [{ sha: r.last_commit.sha, message: 'Synthetic history' }] : [] }); }
  };
  const path = (name = '', remove = false) => root + (name ? '/' + encodeURIComponent(name) : '') + (remove ? '/delete' : '');
  const snap = async (name = '') => { const r = await f.send('GET', path(name)); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const send = (name: string, v: any, remove = false) => f.send('POST', path(name, remove), v);
  return { ...f, wiki, snap, post: send, path };
}
const confirm = (s: any, v = {}) => ({ expectedRevision: s.revision, confirm: true, nonAtomic: true, ...v });

test('Unicode lifecycle independently defaults off and strictly depends on Unicode read and old write without enabling either', async t => {
  const f = await fixture(t, { ...flags, WEB_WIKI_UNICODE_WRITE_ENABLED: 'false' }), index = await f.snap(); assert.equal((await f.post('', confirm(index, { name: '中文新页', body: 'New' }))).statusCode, 400); assert.equal((await f.post('中文指南', {})).statusCode, 400); assert.equal((await f.post('中文指南', {}, true)).statusCode, 400);
  for (const env of [{ WEB_WIKI_UNICODE_WRITE_ENABLED: 'true' }, { ...flags, WEB_WIKI_WRITE_ENABLED: 'false' }, { ...flags, WEB_WIKI_UNICODE_READ_ENABLED: 'false' }, { ...flags, WEB_WIKI_UNICODE_WRITE_ENABLED: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_WIKI_UNICODE_WRITE_ENABLED/);
});

test('ordinary writer creates edits and deletes logical Unicode page in mixed catalog with exact bytes and untouched other pages', async t => {
  const f = await fixture(t), before = structuredClone(f.wiki.pages), s = await f.snap(), name = '新版ガイド';
  const c = await f.post('', confirm(s, { name, body: '# New 中文\r\n' })); assert.equal(c.statusCode, 201, c.body); assert.equal(c.json().page.name, name); assert.equal(c.json().page.body, '# New 中文\r\n');
  const e = await f.post(name, confirm(c.json(), { body: '# Edited\r\n' })); assert.equal(e.statusCode, 200, e.body); assert.equal(e.json().page.title, name);
  const d = await f.post(name, confirm(e.json(), { confirmHistoryRetained: true }), true); assert.equal(d.statusCode, 200, d.body); assert.deepEqual(d.json(), { name, deleted: true, historyRetained: true, nonAtomic: true }); assert.deepEqual(f.wiki.pages, before);
  assert.deepEqual(f.writes().map(c => c.method), ['POST', 'PATCH', 'DELETE']); assert.equal(f.writes()[1].path.split('/').at(-1), encodeURIComponent(name)); assert.doesNotMatch(JSON.stringify([c.json(), e.json(), d.json()]), /PRIVATE|author|sidebar|content_base64/);
});

test('Unicode existing spaced title is forwarded unchanged without accepting rename fields or changing the canonical name', async t => {
  const f = await fixture(t), s = await f.snap('日本語-ガイド'), r = await f.post('日本語-ガイド', confirm(s, { body: 'Edited' })); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().page.name, '日本語-ガイド'); assert.equal(r.json().page.title, '日本語 ガイド'); assert.equal(f.writes()[0].body.title, '日本語 ガイド');
  assert.equal((await f.post('日本語-ガイド', confirm(r.json(), { body: 'Denied', title: 'Renamed' }))).statusCode, 400); assert.equal(f.writes().length, 1);
});

test('NFC Unicode create accepts combining marks and exactly200UTF8bytes but rejects normalization punctuation and unsupported aliases before any write', async t => {
  const f = await fixture(t);
  for (const name of ['CaféGuide', 'किताब', '文'.repeat(66) + 'Aa']) { const r = await f.post('', confirm(await f.snap(), { name, body: 'New' })); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().page.name, name); }
  const before = f.writes().length;
  for (const name of ['文'.repeat(67), 'Cafe\u0301', '文档 标题', '文档-标题', '文档_标题', '文档.md', '1文档', '_Sidebar', '文/档', '文%20档', '文\\档', '文\u202e档', '😀', '\ud800']) assert.equal((await f.post('', confirm(await f.snap(), { name, body: 'Denied' }))).statusCode, 400, name);
  assert.equal(f.writes().length, before);
});

test('Unicode edit rejects unsupported existing title mappings while delete still uses supported logical-name policy', async t => {
  for (const title of ['中文_标题', '中文.标题', '中文  标题', 'Other', '1文档']) { const f = await fixture(t); f.wiki.pages['中文指南'].title = title; const s = await f.snap('中文指南'); const r = await f.post('中文指南', confirm(s, { body: 'New' })); assert.equal(r.statusCode, 422, title + r.body); assert.equal(f.writes().length, 0); const d = await f.post('中文指南', confirm(s, { confirmHistoryRetained: true }), true); assert.equal(d.statusCode, 200, d.body); }
});

test('Unicode mode still initializes unavailable only through explicitly confirmed Home and can delete final page without erasing history', async t => {
  const f = await fixture(t); f.wiki.pages = {}; f.wiki.available = false; const s = await f.snap(); assert.equal(s.available, false);
  assert.equal((await f.post('', confirm(s, { name: '中文新页', body: 'Denied', confirmUnavailable: true }))).statusCode, 400); assert.equal((await f.post('', confirm(s, { name: 'Home', body: 'Denied' }))).statusCode, 400);
  const r = await f.post('', confirm(s, { name: 'Home', body: 'Home', confirmUnavailable: true })); assert.equal(r.statusCode, 201, r.body); assert.equal((await f.post('Home', confirm(r.json(), { confirmHistoryRetained: true }), true)).statusCode, 200); assert.deepEqual((await f.snap()).pages, []);
});

test('Unicode create collision stale content and no-op proofs deny before dispatch', async t => {
  const f = await fixture(t), index = await f.snap(), s = await f.snap('中文指南');
  assert.equal((await f.post('', confirm(index, { name: 'Café', body: 'Denied' }))).statusCode, 409); assert.equal((await f.post('中文指南', confirm(s, { body: s.page.body }))).statusCode, 409);
  f.wiki.pages.Café.last_commit.sha = 'b'.repeat(40); assert.equal((await f.post('', confirm(index, { name: '新页', body: 'Denied' }))).statusCode, 409); assert.equal((await f.post('中文指南', confirm(s, { body: 'Denied' }))).statusCode, 409); assert.equal((await f.post('中文指南', confirm(s, { confirmHistoryRetained: true }), true)).statusCode, 409); assert.equal(f.writes().length, 0);
});

test('Unicode raw404 helper is opt-in fixed encoded GET only and rejects unsupported or oversized paths before native calls', async t => {
  const f = await fixture(t), i: Identity = { user: { id: 2, login: 'member', name: '' }, accessToken: 'fixture-editing-token', oauthScopes: [...OAUTH_SCOPES] }, a = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost' }, f.fetcher), repo = { owner: 'owner', name: 'target' };
  for (const name of ['中文指南', '../Home', '文/档', '文%20档', 'Cafe\u0301', '文'.repeat(67)]) { const count = f.calls.length; await assert.rejects(a.readRepositoryWikiPage(i, repo, name, name !== '中文指南'), /Invalid Wiki name/); assert.equal(f.calls.length, count); }
  const r = await a.readRepositoryWikiPage(i, repo, '中文指南', true); assert.equal(r.status, 200); assert.ok(r.data instanceof Uint8Array); assert.ok(f.calls.at(-1)!.path.endsWith(encodeURIComponent('中文指南'))); assert.equal(f.writes().length, 0);
});

test('hidden403 is never Unicode absence proof before create or after deletion', async t => {
  for (const op of ['create', 'delete']) { const f = await fixture(t), s = await f.snap(op === 'create' ? '' : '中文指南'); const hide = () => { f.wiki.hook = p => p.includes('/wiki/page/') ? new Response(null, { status: 403 }) : undefined; }; if (op === 'create') hide(); else f.wiki.after = hide;
    const r = await f.post(op === 'create' ? '' : '中文指南', confirm(s, op === 'create' ? { name: '新页', body: 'Denied' } : { confirmHistoryRetained: true }), op === 'delete'); assert.equal(r.statusCode, op === 'create' ? 404 : 503, r.body); assert.equal(f.writes().length, op === 'create' ? 0 : 1);
  }
});

test('all Unicode operations require current write nonarchive internal enabled Wiki and preserve original errors before dispatch', async t => {
  for (const kind of ['read', 'archive', 'unit', 'unknown', 'external', 'revoked']) {
    const f = await fixture(t), i = await f.snap(), s = await f.snap('中文指南'); if (kind === 'read') f.repo.permissions.push = false; if (kind === 'archive') f.repo.archived = true; if (kind === 'unit') f.repo.has_wiki = false; if (kind === 'unknown') delete f.repo.has_wiki; if (kind === 'external') f.repo.external_wiki = { external_wiki_url: 'https://private.invalid' }; if (kind === 'revoked') f.state.denied = true;
    for (const [name, v, remove] of [['', confirm(i, { name: '新页', body: 'Denied' }), false], ['中文指南', confirm(s, { body: 'Denied' }), false], ['中文指南', confirm(s, { confirmHistoryRetained: true }), true]] as const) { const r = await f.post(name, v, remove); assert.equal(r.statusCode, kind === 'read' ? 403 : kind === 'archive' ? 409 : kind === 'unknown' ? 502 : kind === 'revoked' ? 404 : 422, kind + r.body); } assert.equal(f.writes().length, 0);
  }
});

test('strict query double encoding confirmation body budget CSRF and maintenance cannot create hidden Unicode writes', async t => {
  const f = await fixture(t), s = await f.snap('中文指南');
  for (const patch of [{ confirm: false }, { nonAtomic: false }, { expectedRevision: 'bad' }, { body: '' }, { body: '\ud800' }, { body: '\x00' }, { body: 'x'.repeat(32769) }, { name: '其他页' }]) assert.equal((await f.post('中文指南', { ...confirm(s, { body: 'New' }), ...patch })).statusCode, 400);
  assert.equal((await f.post('中文指南', confirm(s), true)).statusCode, 400); assert.equal((await f.send('POST', root + '/' + encodeURIComponent(encodeURIComponent('中文指南')), confirm(s, { body: 'New' }))).statusCode, 400); assert.equal((await f.send('POST', f.path('中文指南') + '?page=1', confirm(s, { body: 'New' }))).statusCode, 400); assert.equal((await f.send('POST', f.path('中文指南'), confirm(s, { body: 'New' }), { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal(f.writes().length, 0);
  const m = await fixture(t, { ...flags, MAINTENANCE_MODE: 'true' }); assert.equal((await m.post('', confirm(await m.snap(), { name: '新页', body: 'Denied' }))).statusCode, 503); assert.equal(m.writes().length, 0);
});

test('unsupported mixed index names bad UTF8 or incomplete totals discard predispatch Unicode write plans', async t => {
  for (const kind of ['badName', 'utf8', 'total', 'limit']) { const f = await fixture(t), s = await f.snap(); if (kind === 'badName') f.wiki.pages.Invalid = row('Invalid Page'); else f.wiki.hook = p => { if (!p.endsWith('/wiki/pages')) return; if (kind === 'utf8') { const b = Buffer.from(JSON.stringify(Object.values(f.wiki.pages))); b[b.indexOf('Home')] = 255; return new Response(b, { headers: { 'x-total-count': '4' } }); } return Response.json([], { headers: { 'x-total-count': kind === 'limit' ? '101' : '4' } }); }; const r = await f.post('', confirm(s, { name: '新页', body: 'Denied' })); assert.equal(r.statusCode, kind === 'badName' ? 422 : kind === 'limit' ? 413 : 502, kind + r.body); assert.equal(f.writes().length, 0); }
});

test('late changes in private Unicode plans or session are detected before native dispatch', async t => {
  for (const kind of ['page', 'read', 'unit', 'actor', 'logout']) { const f = await fixture(t), s = await f.snap('中文指南'); let n = 0; f.wiki.hook = async p => { if (p.endsWith('/wiki/pages') && ++n === 3) { if (kind === 'page') f.wiki.pages.Café.last_commit.sha = 'b'.repeat(40); if (kind === 'read') f.repo.permissions.push = false; if (kind === 'unit') f.repo.has_wiki = false; if (kind === 'actor') f.state.actor = 3; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } }; const r = await f.post('中文指南', confirm(s, { body: 'Denied' })); assert.equal(r.statusCode, kind === 'page' ? 409 : kind === 'read' ? 403 : kind === 'unit' ? 422 : 401, kind + r.body); assert.equal(f.writes().length, 0); }
});

test('postdispatch create edit delete failures retain applied Unicode state and return uncertain without retry compensation or private result', async t => {
  for (const op of ['create', 'edit', 'delete']) for (const kind of ['read', 'unit', 'revoked', 'logout', 'other', 'readback']) { const f = await fixture(t), s = await f.snap(op === 'create' ? '' : '中文指南'); f.wiki.after = async () => { if (kind === 'read') f.repo.permissions.push = false; if (kind === 'unit') f.repo.has_wiki = false; if (kind === 'revoked') f.state.denied = true; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); if (kind === 'other') f.wiki.pages.Café.last_commit.sha = 'c'.repeat(40); if (kind === 'readback') f.wiki.hook = p => p.includes('/wiki/page/') ? new Response(null, { status: 500 }) : undefined; };
    const r = await f.post(op === 'create' ? '' : '中文指南', confirm(s, op === 'create' ? { name: '新页', body: 'Applied' } : op === 'edit' ? { body: 'Applied' } : { confirmHistoryRetained: true }), op === 'delete'); assert.equal(r.statusCode, 503, op + kind + r.body); assert.equal(r.json().error.code, 'WIKI_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.equal(op === 'delete' ? f.wiki.pages['中文指南'] === undefined : Buffer.from(f.wiki.pages[op === 'create' ? '新页' : '中文指南'].content_base64, 'base64').toString() === 'Applied', true); assert.doesNotMatch(r.body, /PRIVATE|Applied/);
  }
});

test('bad UTF8 or renamed original native write response remains uncertain even with applied content', async t => {
  for (const kind of ['utf8', 'rename']) { const f = await fixture(t), s = await f.snap('中文指南'); f.wiki.hook = (p, m) => { if (m !== 'PATCH') return; f.wiki.pages['中文指南'].content_base64 = Buffer.from('Applied').toString('base64'); if (kind === 'rename') return Response.json({ ...f.wiki.pages['中文指南'], title: 'Changed', sub_url: 'Changed' }); const b = Buffer.from(JSON.stringify(f.wiki.pages['中文指南'])); b[b.indexOf('title') + 8] = 255; return new Response(b); }; const r = await f.post('中文指南', confirm(s, { body: 'Applied' })); assert.equal(r.statusCode, 503, r.body); assert.equal(f.writes().length, 1); }
});

test('direct Unicode helpers bind exact grant fixed identity token and audit failure to existing uncertain boundaries', async t => {
  for (const kind of ['token', 'grant', 'audit', 'detached']) { const f = await fixture(t), s = await f.snap('中文指南'), identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-editing-token', oauthScopes: [...OAUTH_SCOPES] }, fresh = structuredClone(identity), adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, f.fetcher), c = await MetadataContext.open(adapter, 10, async id => ({ identity: kind === 'detached' ? structuredClone(fresh) : identity, repo: await adapter.repo(identity, id) }), () => { if (kind === 'audit') throw Error('PRIVATE'); }, false);
    f.wiki.after = () => { if (kind === 'token') identity.accessToken = 'changed'; if (kind === 'detached') c.identity.accessToken = 'changed'; if (kind === 'grant') identity.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; };
    await assert.rejects(editWikiPage(c, '中文指南', confirm(s, { body: 'Applied' }), true), (e: any) => e.status === 503); assert.equal(f.writes().length, 1);
  }
});
