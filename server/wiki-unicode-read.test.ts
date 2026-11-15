import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import { wikiIndex, wikiPage, wikiHistory, createWikiPage } from './wiki';
import type { Identity } from './domain';

const enabled = { WEB_WIKI_ENABLED: 'true', WEB_WIKI_UNICODE_READ_ENABLED: 'true', WEB_WIKI_HISTORY_ENABLED: 'true' }, root = '/wiki/pages';
const row = (name: string, body = '# Synthetic 中文\r\n'): any => ({ sub_url: encodeURIComponent(name), title: name.replaceAll('-', ' '), content_base64: Buffer.from(body).toString('base64'), last_commit: { sha: 'a'.repeat(40), author: { email: 'PRIVATE-EMAIL' } }, commit_count: 1, html_url: 'https://private.invalid', sidebar: 'PRIVATE-SIDEBAR' });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = enabled) {
  const f = await issueEditingFixture(t, env); f.repo.has_wiki = true; f.repo.permissions.push = false;
  const state = { rows: [row('Home'), row('中文指南'), row('日本語-ガイド'), row('Café'), row('Σημειώσεις')], available: true, total: undefined as undefined | number, list: undefined as undefined | ((n: number) => any[]), history: [{ sha: 'a'.repeat(40), message: 'Initial 中文\r\n', author: { email: 'PRIVATE-EMAIL' } }], hook: undefined as undefined | ((p: string, m: string, search: string) => Response | void | Promise<Response | void>) };
  f.state.hook = async (p, m, search) => {
    const result = await state.hook?.(p, m, search); if (result) return result; if (f.state.denied) return;
    const page = Number(new URLSearchParams(search).get('page'));
    if (p.endsWith('/wiki/new') && m === 'POST') { const body = f.calls.at(-1)!.body, r = row(body.title, Buffer.from(body.content_base64, 'base64').toString('utf8')); r.last_commit.sha = 'b'.repeat(40); state.rows.push(r); return Response.json(r, { status: 201 }); }
    if (p.endsWith('/wiki/pages')) return state.available ? Response.json(state.list ? state.list(page) : state.rows.slice((page - 1) * 30, page * 30), { headers: { 'x-total-count': String(state.total ?? state.rows.length) } }) : new Response(null, { status: 404 });
    if (p.includes('/wiki/page/')) { const name = decodeURIComponent(p.split('/').at(-1)!); const r = state.rows.find(r => decodeURIComponent(r.sub_url) === name); return r ? Response.json(r) : new Response(null, { status: 404 }); }
    if (p.includes('/wiki/revisions/')) return Response.json({ count: state.history.length, commits: state.history.slice((page - 1) * 30, page * 30) });
  };
  const read = (name?: string, history = false) => f.send('GET', root + (name ? '/' + encodeURIComponent(name) : '') + (history ? '/history' : ''));
  return { ...f, wiki: state, read, requests: () => f.calls.filter(c => c.path.includes('/wiki/')) };
}

test('Unicode read is independently default off, strict and depends on Wiki read, never enabling history or writes', async t => {
  const off = await fixture(t, { WEB_WIKI_ENABLED: 'true' }); assert.equal((await off.read('中文指南')).statusCode, 400); assert.equal((await off.read()).statusCode, 422);
  for (const env of [{ WEB_WIKI_UNICODE_READ_ENABLED: 'true' }, { ...enabled, WEB_WIKI_ENABLED: 'false' }, { ...enabled, WEB_WIKI_UNICODE_READ_ENABLED: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_WIKI_UNICODE_READ_ENABLED/);
  const on = await fixture(t, { WEB_WIKI_ENABLED: 'true', WEB_WIKI_UNICODE_READ_ENABLED: 'true' }); assert.equal((await on.read()).statusCode, 200); assert.equal((await on.read('中文指南', true)).statusCode, 503); assert.equal((await on.send('POST', root, {})).statusCode, 503); assert.equal(on.writes().length, 0);
});

test('mixed complete catalog decodes native canonical names once, exposes logical Unicode with exact minimal unchanged shape', async t => {
  const f = await fixture(t), r = await f.read(); assert.equal(r.statusCode, 200, r.body); const s = r.json(); assert.equal(s.complete, true); assert.equal(s.available, true); assert.equal(s.pages.length, 5); assert.match(s.revision, /^[a-f0-9]{64}$/); assert.deepEqual(Object.keys(s).sort(), ['available', 'complete', 'nonAtomic', 'pages', 'revision']);
  assert.ok(s.pages.some((p: any) => p.name === '中文指南')); assert.ok(s.pages.some((p: any) => p.name === '日本語-ガイド')); assert.ok(s.pages.every((p: any) => Object.keys(p).sort().join(',') === 'commitSha,name,title')); assert.doesNotMatch(r.body, /PRIVATE|author|email|sidebar|html_url|%E4/); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.equal(f.writes().length, 0);
});

test('Unicode page body and bounded history resolve one encoded fixed path and preserve CRLF without identity metadata', async t => {
  const f = await fixture(t);
  for (const name of ['中文指南', '日本語-ガイド', 'Café', 'Σημειώσεις']) { const r = await f.read(name); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().page.name, name); assert.equal(r.json().page.body, '# Synthetic 中文\r\n'); assert.equal(r.json().historyRetainedOnDelete, true); const h = await f.read(name, true); assert.equal(h.statusCode, 200, h.body); assert.deepEqual(h.json(), { name, currentCommitSha: 'a'.repeat(40), complete: true, commits: [{ sha: 'a'.repeat(40), message: 'Initial 中文\r\n' }], nonAtomic: true }); assert.doesNotMatch(h.body, /PRIVATE|author|email|url/); }
  assert.ok(f.requests().some(c => c.path.endsWith('/wiki/page/' + encodeURIComponent('中文指南')))); assert.ok(!f.requests().some(c => c.path.includes('%25'))); assert.equal(f.writes().length, 0);
});

test('Unicode mode leaves ASCII response shapes intact and all old write name restrictions remain when both flags enabled', async t => {
  const f = await fixture(t, { ...enabled, WEB_WIKI_WRITE_ENABLED: 'true' }); const p = await f.read('Home'); assert.equal(p.statusCode, 200, p.body);
  for (const suffix of ['', '/' + encodeURIComponent('中文指南'), '/' + encodeURIComponent('中文指南') + '/delete']) { const v = { expectedRevision: p.json().revision, confirm: true, nonAtomic: true, ...(suffix ? suffix.endsWith('/delete') ? { confirmHistoryRetained: true } : { body: 'New' } : { name: '中文指南', body: 'New' }) }; assert.equal((await f.send('POST', root + suffix, v)).statusCode, 400); }
  assert.equal(f.writes().length, 0);
});

test('only NFC letter-number-mark logical names fit200 UTF8 bytes; traversal percent double encoding bidi emoji and reserved names reject', async t => {
  const f = await fixture(t);
  for (const name of ['../中文', '中文/页', '中文\\页', '%E4%B8%AD', 'Cafe\u0301', '中文\u202e页', '中文\0页', '_Sidebar', '.中文', '📝笔记', '\u0301中文', '测'.repeat(67)]) { const r = await f.read(name); assert.equal(r.statusCode, 400, JSON.stringify(name) + r.body); }
  const name = '测'.repeat(66) + 'ab'; f.wiki.rows = [row(name)]; assert.equal((await f.read(name)).statusCode, 200); assert.equal(f.writes().length, 0);
});

test('unsupported noncanonical native encoded aliases or invalid decoded names discard the complete catalog rather than filtering', async t => {
  for (const name of ['%e4%b8%ad', '%25E4%25B8%25AD', '%2Fsecret', '%ZZ', '中文指南', 'Cafe%CC%81', '%F0%9F%93%9D', '_Sidebar', '%00', encodeURIComponent('测'.repeat(67))]) { const f = await fixture(t); assert.equal((await f.read()).statusCode, 200); f.wiki.rows[1].sub_url = name; const r = await f.read(); assert.equal(r.statusCode, 422, name + r.body); assert.doesNotMatch(r.body, /Synthetic|PRIVATE/); }
});

test('decoded case-folded duplicate canonical names and mismatched selected page identity fail closed', async t => {
  const f = await fixture(t); f.wiki.rows.push(row('CAFÉ')); assert.equal((await f.read()).statusCode, 502);
  const g = await fixture(t); g.wiki.hook = p => p.endsWith('/wiki/page/' + encodeURIComponent('中文指南')) ? Response.json(row('日本語-ガイド')) : undefined; assert.equal((await g.read('中文指南')).statusCode, 502); assert.equal(g.writes().length, 0);
});

test('Unicode index reads to real empty pages, enforces total100 and never truncates short or unstable windows', async t => {
  const f = await fixture(t); f.wiki.rows = Array.from({ length: 100 }, (_, n) => row('中文' + n)); f.wiki.list = n => f.wiki.rows.slice((n - 1) * 23, n * 23); assert.equal((await f.read()).json().pages.length, 100);
  f.wiki.rows.push(row('中文100')); assert.equal((await f.read()).statusCode, 413); f.wiki.rows = [row('Home')]; f.wiki.list = () => [row('Home')]; assert.equal((await f.read()).statusCode, 502);
});

test('Unicode availability distinguishes actual native404 from403 and unchanged empty complete catalogs', async t => {
  const f = await fixture(t); assert.equal((await f.read('中文指南')).statusCode, 200); f.wiki.available = false; const r = await f.read(); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().available, false); assert.equal(r.json().pages, null); f.wiki.available = true; f.wiki.rows = []; assert.deepEqual((await f.read()).json().pages, []);
  f.wiki.hook = p => p.endsWith('/wiki/pages') ? new Response(null, { status: 403 }) : undefined; assert.equal((await f.read()).statusCode, 404);
});

test('native Unicode JSON encoding malformed body commit and HTTP failures never expose partial page results', async t => {
  for (const kind of ['utf8Index', 'utf8Page', 'utf8History', 'base64', 'sha', '404', '429', '500']) { const f = await fixture(t); if (kind === 'base64') f.wiki.rows[1].content_base64 = '%%%'; if (kind === 'sha') f.wiki.rows[1].last_commit.sha = 'bad'; f.wiki.hook = p => { const match = kind === 'utf8Index' ? p.endsWith('/wiki/pages') : kind === 'utf8Page' ? p.includes('/wiki/page/') : kind === 'utf8History' ? p.includes('/wiki/revisions/') : /^\d/.test(kind) ? p.includes('/wiki/page/') : false; if (!match) return; if (kind.startsWith('utf8')) { const raw = Buffer.from(JSON.stringify(kind === 'utf8Index' ? f.wiki.rows : kind === 'utf8Page' ? f.wiki.rows[1] : { count: 1, commits: f.wiki.history })); const pos = kind === 'utf8History' ? raw.indexOf(Buffer.from('Initial')) : raw.indexOf(Buffer.from('"title":"')) + Buffer.byteLength('"title":"'); raw[pos] = 255; return new Response(raw); } return new Response(null, { status: Number(kind) }); }; const r = kind === 'utf8Index' ? await f.read() : await f.read('中文指南', kind === 'utf8History'); assert.equal(r.statusCode, kind === '404' ? 404 : kind === '429' ? 503 : 502, kind + r.body); assert.doesNotMatch(r.body, /PRIVATE|Synthetic/); }
});

test('read permission archive and explicit enabled internal Wiki govern all Unicode paths', async t => {
  const f = await fixture(t); f.repo.archived = true; for (const path of [undefined, '中文指南']) assert.equal((await f.read(path)).statusCode, 200); assert.equal((await f.read('中文指南', true)).statusCode, 200);
  for (const kind of ['disabled', 'unknown', 'external', 'revoked']) { const g = await fixture(t); if (kind === 'disabled') g.repo.has_wiki = false; if (kind === 'unknown') delete g.repo.has_wiki; if (kind === 'external') g.repo.external_wiki = { external_wiki_url: 'https://private.invalid/wiki' }; if (kind === 'revoked') g.state.denied = true; for (const r of [await g.read(), await g.read('中文指南'), await g.read('中文指南', true)]) assert.equal(r.statusCode, kind === 'unknown' ? 502 : kind === 'revoked' ? 404 : 422); assert.equal(g.requests().length, 0); }
});

test('complete observations detect Unicode catalog or selected page changes and discard all content', async t => {
  for (const kind of ['title', 'membership', 'body', 'commit']) { const f = await fixture(t); let n = 0; f.wiki.hook = p => { if (p.endsWith('/wiki/pages') && ++n === 4) { if (kind === 'title') f.wiki.rows[1].title = 'PRIVATE-CHANGED'; if (kind === 'membership') f.wiki.rows.pop(); if (kind === 'body') { f.wiki.rows[1].content_base64 = Buffer.from('PRIVATE-CHANGED').toString('base64'); f.wiki.rows[1].last_commit.sha = 'b'.repeat(40); } if (kind === 'commit') f.wiki.rows[1].last_commit.sha = 'b'.repeat(40); } }; const r = await f.read('中文指南'); assert.equal(r.statusCode, 409, kind + r.body); assert.doesNotMatch(r.body, /Synthetic|PRIVATE/); }
});

test('history count SHA order late page changes and limit100 use the unchanged complete bounded rules', async t => {
  const f = await fixture(t); f.wiki.rows[1].commit_count = 2; f.wiki.history.push({ sha: 'b'.repeat(40), message: 'Older', author: { email: 'PRIVATE' } }); assert.equal((await f.read('中文指南', true)).statusCode, 200); f.wiki.history.reverse(); assert.equal((await f.read('中文指南', true)).statusCode, 409);
  f.wiki.rows[1].commit_count = 101; assert.equal((await f.read('中文指南', true)).statusCode, 413);
});

test('late actor revocation logout archive and external changes reject final Unicode data', async t => {
  for (const kind of ['actor', 'revoked', 'logout', 'archive', 'external']) { const f = await fixture(t); let n = 0; f.wiki.hook = async p => { if (p.includes('/wiki/revisions/') && ++n === 4) { if (kind === 'actor') f.state.actor = 3; if (kind === 'revoked') f.state.denied = true; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); if (kind === 'archive') f.repo.archived = true; if (kind === 'external') f.repo.external_wiki = { external_wiki_url: 'https://private.invalid' }; } }; const r = await f.read('中文指南', true); assert.equal(r.statusCode, ['actor', 'logout'].includes(kind) ? 401 : kind === 'revoked' ? 404 : kind === 'external' ? 422 : 409, kind + r.body); assert.doesNotMatch(r.body, /Synthetic|PRIVATE/); }
});

test('strict query GET HEAD body encoded path and anonymous checks never write', async t => {
  const f = await fixture(t);
  for (const path of [root, root + '/' + encodeURIComponent('中文指南'), root + '/' + encodeURIComponent('中文指南') + '/history']) { for (const m of ['GET', 'HEAD'] as const) { assert.equal((await f.send(m, path + '?page=1')).statusCode, 400); assert.equal((await f.send(m, path, {})).statusCode, 400); } const h = await f.send('HEAD', path); assert.equal(h.statusCode, 200, h.body); assert.equal(h.body, ''); assert.equal(h.headers['cache-control'], 'no-store, private'); }
  assert.equal((await f.app.inject('/api/portal/v1/repos/10' + root)).statusCode, 401); assert.equal((await f.read('%E4%B8%AD')).statusCode, 400); assert.equal(f.writes().length, 0);
});

test('Wiki exact supported grant switch during old ASCII index is rejected before returning data', async t => {
  const f = await fixture(t); f.wiki.rows = [row('Home')]; const i: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, f.fetcher), c = await MetadataContext.open(adapter, 10, async id => ({ identity: i, repo: await adapter.repo(i, id) }), () => {}, false);
  f.wiki.hook = p => { if (p.endsWith('/wiki/pages')) i.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; }; await assert.rejects(wikiIndex(c), (e: any) => e.status === 401);
});

test('Unicode index page and history bind exact grant token and actor across final authorization', async t => {
  for (const kind of ['index', 'page', 'history']) for (const change of ['grant', 'token']) { const f = await fixture(t), i: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, f.fetcher), c = await MetadataContext.open(adapter, 10, async id => ({ identity: i, repo: await adapter.repo(i, id) }), () => {}, false); let n = 0; f.wiki.hook = p => { if ((kind === 'history' ? p.includes('/wiki/revisions/') : p.endsWith('/wiki/pages')) && ++n === 4) { if (change === 'grant') i.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; else i.accessToken = 'replacement'; } }; await assert.rejects(kind === 'index' ? wikiIndex(c, true) : kind === 'page' ? wikiPage(c, '中文指南', true) : wikiHistory(c, '中文指南', true), (e: any) => e.status === 401); assert.equal(f.writes().length, 0); }
});


test('old ASCII create stops on supported-grant switch before dispatch or reports uncertain after one applied prefix', async t => {
  for (const stage of ['before', 'after']) { const f = await fixture(t); f.repo.permissions.push = true; f.wiki.rows = [row('Home')]; const i: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, f.fetcher), c = await MetadataContext.open(adapter, 10, async id => ({ identity: i, repo: await adapter.repo(i, id) }), () => {}, false), s = await wikiIndex(c);
    let n = 0; f.wiki.hook = (p, m) => { if (stage === 'before' && p.endsWith('/wiki/pages') && ++n === 1 || stage === 'after' && p.endsWith('/wiki/new') && m === 'POST') i.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; };
    await assert.rejects(createWikiPage(c, { name: 'New', body: 'Explicit', expectedRevision: s.revision, confirm: true, nonAtomic: true }), (e: any) => e.status === (stage === 'before' ? 401 : 503)); assert.equal(f.writes().length, stage === 'before' ? 0 : 1); assert.equal(f.wiki.rows.some(p => p.sub_url === 'New'), stage === 'after');
  }
});
