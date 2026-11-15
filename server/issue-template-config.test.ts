import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flag = 'WEB_ISSUE_TEMPLATE_CONFIG_ENABLED', flags = { WEB_ISSUE_TEMPLATES_ENABLED: 'true', [flag]: 'true' }, route = '/issue-template-config';
const configuration = (): any => ({ blank_issues_enabled: false, contact_links: [{ name: 'Support', about: 'Untrusted authored link', url: 'https://example.invalid/help?q=1#contact' }] });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env); f.repo.default_branch = 'main'; f.repo.permissions.push = false;
  const state = { config: configuration(), validation: { valid: true, message: '' } as any, reads: 0, mutate: undefined as undefined | ((n: number, p: string) => void), response: undefined as undefined | (() => Response) };
  f.state.hook = p => {
    if (!p.includes('/issue_config')) return;
    state.reads++; state.mutate?.(state.reads, p);
    return state.response?.() || Response.json(p.endsWith('/validate') ? state.validation : state.config);
  };
  return { ...f, config: state, read: () => f.send('GET', route) };
}

test('config flag is strict independently default off depends on templates and enables no writes/forms', async t => {
  for (const env of [{}, { ...flags, [flag]: 'false' }]) { const f = await fixture(t, env); assert.equal((await f.read()).statusCode, 503); assert.equal(f.config.reads, 0); }
  for (const env of [{ [flag]: 'true' }, { ...flags, [flag]: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_ISSUE_TEMPLATE_CONFIG_ENABLED/);
  const f = await fixture(t); assert.equal((await f.send('GET', '/issue-forms')).statusCode, 503); assert.equal((await f.send('POST', '/issue-forms/submit', {})).statusCode, 503); assert.equal(f.writes().length, 0);
});

test('read member receives complete ordered effective config after exactly six native GETs; default native config and stable revision', async t => {
  const f = await fixture(t), a = await f.read(); assert.equal(a.statusCode, 200, a.body); const v = a.json();
  assert.deepEqual(v.contactLinks, [{ name: 'Support', about: 'Untrusted authored link', url: 'https://example.invalid/help?q=1#contact' }]); assert.equal(v.blankIssuesEnabled, false); assert.equal(v.nonAtomic, true); assert.equal(v.complete, true); assert.match(v.revision, /^[a-f0-9]{64}$/); assert.equal(f.config.reads, 6);
  assert.deepEqual(f.calls.filter(c => c.path.includes('/issue_config')).map(c => c.path.split('/issue_config')[1]), ['/validate', '', '/validate', '/validate', '', '/validate']);
  assert.equal((await f.read()).json().revision, v.revision); f.config.config = { blank_issues_enabled: true, contact_links: [] }; const b = (await f.read()).json(); assert.equal(b.blankIssuesEnabled, true); assert.deepEqual(b.contactLinks, []); assert.notEqual(v.revision, b.revision); assert.equal(f.writes().length, 0);
});

test('ordered duplicates and explicit HTTP intranet links remain data without fetching or normalization', async t => {
  const f = await fixture(t); f.config.config.contact_links = [{ name: 'Local', about: '', url: 'HTTP://localhost:1234/help' }, ...f.config.config.contact_links, ...f.config.config.contact_links];
  const r = await f.read(); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().contactLinks, f.config.config.contact_links); assert.ok(f.calls.every(c => c.path.startsWith('/api/') || c.path.startsWith('/login/'))); assert.equal(f.writes().length, 0);
});

test('unsafe or ambiguous links reject entire config without partial output or requests', async t => {
  for (const url of ['javascript:alert(1)', 'data:text/plain,hi', '//host/path', '/relative', 'https:host/path', 'https://user:pass@host/', ' https://host/', 'https://host/ ', 'https://host/\\path', 'https://host/\n', 'https://host/%0aheader', 'https://host/%5cpath', 'ftp://host/', 'https://']) {
    const f = await fixture(t); f.config.config.contact_links.push({ name: 'Unsafe', about: '', url }); const r = await f.read(); assert.equal(r.statusCode, 422, url + r.body); assert.doesNotMatch(r.body, /Untrusted|contactLinks/); assert.equal(f.writes().length, 0);
  }
});

test('strict shapes missing fields booleans nulls and unknown response fields never become defaults', async t => {
  for (const config of [null, [], {}, { ...configuration(), blank_issues_enabled: 'false' }, { ...configuration(), contact_links: null }, { ...configuration(), extra: true }, { ...configuration(), contact_links: [{ name: 'X', url: 'https://x/' }] }, { ...configuration(), contact_links: [{ name: 'X', about: '', url: 'https://x/', extra: true }] }]) {
    const f = await fixture(t); f.config.config = config; assert.equal((await f.read()).statusCode, 502, JSON.stringify(config)); assert.equal(f.writes().length, 0);
  }
});

test('invalid native validation is never fallback success and diagnostic source is not disclosed', async t => {
  const f = await fixture(t); f.config.config = { blank_issues_enabled: true, contact_links: [] }; f.config.validation = { valid: false, message: 'PRIVATE source yaml credentials\nline 2: diagnostic only' }; const r = await f.read(); assert.equal(r.statusCode, 422); assert.doesNotMatch(r.body, /PRIVATE|credentials/); assert.equal(f.config.reads, 1);
});

test('validation response shape is strict and true with unexpected diagnostic is not accepted', async t => {
  for (const validation of [null, {}, { valid: 'true', message: '' }, { valid: true }, { valid: true, message: 'PRIVATE warning' }, { valid: true, message: '', extra: true }]) { const f = await fixture(t); f.config.validation = validation; assert.equal((await f.read()).statusCode, 502); }
});

test('native bytes require valid UTF8 and JSON and non200 is not an empty default', async t => {
  for (const response of [() => new Response('{'), () => new Response(new Uint8Array([0xff])), () => new Response(null, { status: 204 }), () => new Response('{}', { status: 500 })]) { const f = await fixture(t); f.config.response = response; assert.equal((await f.read()).statusCode, 502); }
});

test('capacity limits reject whole list field or response without truncation', async t => {
  for (const mutate of [(v: any) => { v.contact_links = Array(21).fill(v.contact_links[0]); }, (v: any) => { v.contact_links[0].name = '中'.repeat(86); }, (v: any) => { v.contact_links[0].about = 'x'.repeat(2049); }, (v: any) => { v.contact_links[0].url = 'https://x/' + 'a'.repeat(2048); }]) { const f = await fixture(t); mutate(f.config.config); assert.equal((await f.read()).statusCode, 413); }
  const f = await fixture(t); f.config.response = () => new Response(' '.repeat(131073)); assert.equal((await f.read()).statusCode, 413);
});

test('invalid text controls malformed Unicode and empty names fail closed', async t => {
  for (const value of ['', '  ', '\u0000', '\ud800', 'line\nname']) { const f = await fixture(t); f.config.config.contact_links[0].name = value; assert.equal((await f.read()).statusCode, 502); }
});

for (const at of [1, 2, 3, 4, 5, 6]) test('native observation window' + at + ' revocation discards all private config immediately', async t => {
  const f = await fixture(t); f.config.mutate = n => { if (n === at) f.state.denied = true; }; const r = await f.read(); assert.equal(r.statusCode, 404, r.body); assert.doesNotMatch(r.body, /Untrusted|contactLinks/); assert.equal(f.config.reads, at); assert.equal(f.writes().length, 0);
});

test('second effective config change or validation failure at any window never returns mixed data', async t => {
  for (const at of [3, 4, 6]) { const f = await fixture(t); f.config.mutate = n => { if (n === at) f.config.validation = { valid: false, message: 'PRIVATE' }; }; const r = await f.read(); assert.equal(r.statusCode, 422); assert.doesNotMatch(r.body, /PRIVATE|contactLinks/); }
  const f = await fixture(t); f.config.mutate = n => { if (n === 5) f.config.config.blank_issues_enabled = true; }; assert.equal((await f.read()).statusCode, 409);
});

test('current default branch Issue unit actor repo visibility and archive changes fail closed including final native response', async t => {
  for (const [mutate, status] of [[(f: any) => { f.repo.default_branch = 'other'; }, 409], [(f: any) => { f.repo.has_issues = false; }, 422], [(f: any) => { f.state.actor = 3; }, 401], [(f: any) => { f.repo.private = false; }, 409], [(f: any) => { f.repo.archived = true; }, 409]] as const) {
    const f = await fixture(t); f.config.mutate = n => { if (n === 6) mutate(f); }; const r = await f.read(); assert.equal(r.statusCode, status, r.body); assert.doesNotMatch(r.body, /contactLinks/);
  }
  const f = await fixture(t); f.repo.archived = true; assert.equal((await f.read()).statusCode, 200); f.repo.has_issues = false; assert.equal((await f.read()).statusCode, 422);
});

test('strict HTTP HEAD no-store query body identifier logout and Demo behavior', async t => {
  const f = await fixture(t); const h = await f.send('HEAD', route); assert.equal(h.statusCode, 200); assert.equal(h.body, ''); assert.equal(h.headers['cache-control'], 'no-store, private');
  for (const method of ['GET', 'HEAD'] as const) { assert.equal((await f.send(method, route + '?ref=main')).statusCode, 400); assert.equal((await f.send(method, route, '{}', { ...f.headers, 'content-type': 'application/json' } as any)).statusCode, 400); }
  assert.equal((await f.app.inject({ url: '/api/portal/v1/repos/01' + route, headers: f.headers })).statusCode, 400); await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.read()).statusCode, 401); assert.equal(f.writes().length, 0);
  const app = await createApp({ env: { MODE: 'demo', ...flags }, staticRoot: false }); t.after(() => app.close()); const anon = await app.inject('/api/portal/v1/me'); const login = await app.inject({ method: 'POST', url: '/auth/demo', payload: { login: 'lin' }, headers: { origin: 'http://127.0.0.1:4180', cookie: String(anon.headers['set-cookie']).split(';')[0], 'x-csrf-token': anon.json().csrfToken } }); assert.equal(login.statusCode, 200); assert.equal((await app.inject({ url: '/api/portal/v1/repos/1' + route, headers: { cookie: String(login.headers['set-cookie']).split(';')[0] } })).statusCode, 422);
});
