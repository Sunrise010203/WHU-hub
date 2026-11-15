import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import type { Identity } from './domain';

const enabled = { WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true' }, route = '/issue-forms';
const field = (type = 'input', id = 'summary'): any => ({ type, id, attributes: { label: 'Summary', value: 'Suggested only' }, validations: { required: true }, visible: ['form', 'content'] });
const form = (): any => ({ file_name: '.gitea/ISSUE_TEMPLATE/report.yaml', name: 'Report', about: 'Report a problem', title: '[Report] ', labels: ['bug'], ref: 'refs/heads/', content: '', assignees: ['PRIVATE-ASSIGNEE'], body: [
  { type: 'markdown', id: '0', attributes: { value: 'PRIVATE-INSTRUCTIONS' }, validations: null, visible: ['form'] }, field(),
  { ...field('textarea', 'details'), attributes: { label: 'Details' } },
  { ...field('dropdown', 'severity'), attributes: { label: 'Severity', options: ['Low', 'High'], multiple: false } },
  { ...field('checkboxes', 'checks'), attributes: { label: 'Checks', options: [{ label: 'Reproduced', required: true }, { label: 'Other', required: false }] }, validations: null }
] });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = enabled) {
  const f = await issueEditingFixture(t, env), state = { rows: [form()] as any, hook: undefined as undefined | ((p: string) => Response | void | Promise<Response | void>) }; f.repo.default_branch = 'main';
  f.state.hook = async p => { const r = await state.hook?.(p); if (r) return r; if (p.endsWith('/issue_templates')) return Response.json(state.rows); };
  const catalog = async () => { const r = await f.send('GET', route); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const input = async () => ({ fileName: state.rows[0].file_name, expectedRevision: (await catalog()).revision, title: 'My report', answers: { summary: 'New summary', details: 'Line one\nLine two', severity: [1], checks: [0] } as any });
  return { ...f, forms: state, catalog, input, preview: async (body: any) => f.send('POST', route + '/preview', body) };
}

test('forms are independently default-off and strictly depend on templates, without enabling writes', async t => {
  const f = await fixture(t, { WEB_ISSUE_TEMPLATES_ENABLED: 'true' }); assert.equal((await f.send('GET', route)).statusCode, 503);
  for (const env of [{ WEB_ISSUE_FORMS_ENABLED: 'true' }, { ...enabled, WEB_ISSUE_FORMS_ENABLED: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_ISSUE/);
});
test('native five-field schema and deterministic explicit-answer preview omit instructions from body and never create Issues', async t => {
  const f = await fixture(t), c = await f.catalog(); assert.deepEqual(c.forms[0].fields.map((v: any) => v.type), ['markdown', 'input', 'textarea', 'dropdown', 'checkboxes']); assert.equal(c.complete, true); assert.equal(c.nonAtomic, true); assert.match(c.revision, /^[a-f0-9]{64}$/); assert.doesNotMatch(JSON.stringify(c), /assignees|PRIVATE-ASSIGNEE/);
  const r = await f.preview(await f.input()); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), { fileName: f.forms.rows[0].file_name, title: 'My report', body: '### Summary\n\nNew summary\n\n### Details\n\nLine one\nLine two\n\n### Severity\n\nHigh\n\n### Checks\n\n- [x] Reproduced\n- [ ] Other', revision: c.revision, nonAtomic: true }); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.equal(f.writes().length, 0);
  assert.equal((await f.send('GET', '/issue-templates')).json().templates[0].content, null);
});
test('required text dropdown and checkbox options reject missing whitespace invalid type duplicate or out-of-range answers', async t => {
  const f = await fixture(t), base = await f.input();
  for (const [id, value] of [['summary', undefined], ['summary', '  '], ['details', 4], ['severity', []], ['severity', [0, 1]], ['severity', [9]], ['severity', [1, 1]], ['severity', ['High']], ['checks', []], ['checks', [1]], ['checks', [-1]], ['0', 'no'], ['unknown', 'x']] as const) { const v = structuredClone(base); if (value === undefined) delete v.answers[id]; else v.answers[id] = value; assert.equal((await f.preview(v)).statusCode, 400, id); }
  assert.equal(f.writes().length, 0);
});
test('multi-select order is canonical, optional blanks are omitted and defaults are never silently submitted', async t => {
  const f = await fixture(t); f.forms.rows[0].body[1].validations = null; f.forms.rows[0].body[3].attributes.multiple = true;
  const v = await f.input(); delete v.answers.summary; v.answers.severity = [1, 0]; const r = await f.preview(v); assert.equal(r.statusCode, 200, r.body); assert.ok(r.json().body.includes('Low, High')); assert.doesNotMatch(r.json().body, /Suggested only|### Summary/);
});
test('unknown fields attributes validators or visibility rules are rejected rather than executed or ignored', async t => {
  for (const kind of ['type', 'render', 'regex', 'visibility', 'conditional', 'default']) { const f = await fixture(t), b = f.forms.rows[0].body[1]; if (kind === 'type') b.type = 'custom'; if (kind === 'render') b.attributes.render = 'sh'; if (kind === 'regex') b.validations.regex = '(a+)+'; if (kind === 'visibility') b.visible = ['content']; if (kind === 'conditional') b.if = 'execute'; if (kind === 'default') f.forms.rows[0].body[3].attributes.default = 1;
    const r = await f.send('GET', route); assert.equal(r.statusCode, 422, kind + r.body); assert.doesNotMatch(r.body, /PRIVATE|a\+|execute/);
  }
});
test('malformed IDs duplicate IDs options required booleans and structure fail whole catalog', async t => {
  for (const kind of ['id', 'reserved', 'duplicate', 'required', 'option', 'multiple', 'visibility', 'attributes']) { const f = await fixture(t), b = f.forms.rows[0].body[1]; if (kind === 'id') b.id = '../bad'; if (kind === 'reserved') b.id = 'constructor'; if (kind === 'duplicate') f.forms.rows[0].body[2].id = b.id; if (kind === 'required') b.validations.required = 'true'; if (kind === 'option') f.forms.rows[0].body[4].attributes.options[0].required = 'yes'; if (kind === 'multiple') f.forms.rows[0].body[3].attributes.multiple = 1; if (kind === 'visibility') b.visible = null; if (kind === 'attributes') b.attributes = [];
    assert.ok([422, 502].includes((await f.send('GET', route)).statusCode), kind);
  }
});
test('field option text catalog and generated-body limits never truncate results', async t => {
  for (const kind of ['fields', 'options', 'label', 'default', 'total']) { const f = await fixture(t); if (kind === 'fields') f.forms.rows[0].body = Array.from({ length: 31 }, (_, n) => field('input', 'f' + n)); if (kind === 'options') f.forms.rows[0].body[3].attributes.options = Array.from({ length: 21 }, (_, n) => 'Option' + n); if (kind === 'label') f.forms.rows[0].body[1].attributes.label = 'x'.repeat(257); if (kind === 'default') f.forms.rows[0].body[2].attributes.value = 'x'.repeat(16385); if (kind === 'total') f.forms.rows = Array.from({ length: 20 }, (_, n) => ({ ...form(), file_name: 'f' + n + '.yaml', body: [{ ...field('textarea'), attributes: { label: 'Details', value: 'x'.repeat(16000) } }] })); assert.equal((await f.send('GET', route)).statusCode, 413, kind); }
  const f = await fixture(t), v = await f.input(); v.answers.details = 'x'.repeat(16385); assert.equal((await f.preview(v)).statusCode, 413);
});
test('full native body changes between two observations invalidate schema even when old summary is unchanged', async t => {
  const f = await fixture(t); let n = 0; f.forms.hook = p => { if (p.endsWith('/issue_templates') && ++n === 2) f.forms.rows[0].body[1].attributes.label = 'CHANGED'; }; assert.equal((await f.send('GET', route)).statusCode, 409);
  f.forms.hook = undefined; const v = await f.input(); f.forms.rows[0].body[1].validations.required = false; assert.equal((await f.preview(v)).statusCode, 409);
});
test('preview rechecks template version after rendering and rejects late branch unit revocation actor or logout changes', async t => {
  for (const kind of ['template', 'branch', 'unit', 'revoked', 'actor', 'logout']) { const f = await fixture(t), v = await f.input(); let n = 0; f.forms.hook = async p => { if (p.endsWith('/issue_templates') && ++n === 4) { if (kind === 'template') f.forms.rows[0].body[1].attributes.label = 'LATE-PRIVATE'; if (kind === 'branch') f.repo.default_branch = 'other'; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'revoked') f.state.denied = true; if (kind === 'actor') f.state.actor = 3; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } };
    const r = await f.preview(v); assert.equal(r.statusCode, kind === 'unit' ? 422 : kind === 'revoked' ? 404 : ['actor', 'logout'].includes(kind) ? 401 : 409, kind + r.body); assert.doesNotMatch(r.body, /New summary|LATE-PRIVATE/); assert.equal(f.writes().length, 0);
  }
});
test('revision binds actor token exact grant and current repository, while archive stays read-only previewable', async t => {
  const f = await fixture(t); f.repo.archived = true; assert.equal((await f.preview(await f.input())).statusCode, 200);
  for (const kind of ['actor', 'token', 'grant']) { const x = await fixture(t), i: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, x.fetcher), c = await MetadataContext.open(adapter, 10, async id => ({ identity: i, repo: await adapter.repo(i, id) }), () => {}, false); let n = 0;
    x.forms.hook = p => { if (p.endsWith('/issue_templates') && ++n === 2) { if (kind === 'actor') i.user.id = 9; if (kind === 'token') i.accessToken = 'replaced'; if (kind === 'grant') i.oauthScopes = i.oauthScopes!.map(s => s === 'read:organization' ? 'write:organization' : s); } };
    await assert.rejects((await import('./issue-forms')).issueForms(c), (e: any) => e.status === 401);
  }
});
test('empty native catalog is authorized empty; malformed JSON 403404 or corrupt UTF8 are not empty forms', async t => {
  const f = await fixture(t); f.forms.rows = null; assert.deepEqual((await f.catalog()).forms, []);
  for (const kind of ['403', '404', 'empty', 'utf8']) { const x = await fixture(t); x.forms.hook = p => p.endsWith('/issue_templates') ? kind === 'empty' ? new Response(null) : kind === 'utf8' ? new Response(new Uint8Array([0xff])) : new Response(null, { status: Number(kind) }) : undefined; assert.equal((await x.send('GET', route)).statusCode, ['403', '404'].includes(kind) ? 404 : 502); }
});
test('strict HTTP GET HEAD POST body query CSRF input and logout boundaries preserve legacy template interface', async t => {
  const f = await fixture(t), v = await f.input(); assert.equal((await f.send('HEAD', route)).body, ''); for (const m of ['GET', 'HEAD'] as const) assert.equal((await f.send(m, route, {})).statusCode, 400); assert.equal((await f.send('GET', route + '?ref=main')).statusCode, 400);
  for (const change of [{ extra: true }, { expectedRevision: 'bad' }, { title: ' ' }, { answers: [] }, { title: '\0' }]) assert.equal((await f.preview({ ...v, ...change })).statusCode, 400);
  assert.equal((await f.send('POST', route + '/preview?x=1', v)).statusCode, 400); assert.equal((await f.send('POST', route + '/preview', v, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal((await f.preview({ ...v, fileName: '../../secret.yaml' })).statusCode, 404);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/repos/10' + route })).statusCode, 401); assert.equal((await f.send('GET', '/issue-templates')).statusCode, 200); assert.equal(f.writes().length, 0);
});

test('native map key order is irrelevant but field and option order remain revision significant', async t => {
  const f = await fixture(t), first = await f.catalog(); let n = 0;
  f.forms.hook = p => { if (p.endsWith('/issue_templates') && ++n === 2) { const a = f.forms.rows[0].body[1].attributes; f.forms.rows[0].body[1].attributes = Object.fromEntries(Object.entries(a).reverse()); } };
  assert.equal((await f.catalog()).revision, first.revision); f.forms.hook = undefined;
  f.forms.rows[0].body[3].attributes.options.reverse(); assert.notEqual((await f.catalog()).revision, first.revision);
});

test('portal escapes single-line Markdown, preserves authored textarea and respects explicit content visibility', async t => {
  const f = await fixture(t); f.forms.rows[0].body[1].attributes.label = '[Summary]'; f.forms.rows[0].body[0].visible.push('content');
  const v = await f.input(); v.answers.summary = '*literal* <tag>'; v.answers.details = '**authored**\n\n[link](https://example.test)';
  const r = await f.preview(v); assert.equal(r.statusCode, 200); assert.ok(r.json().body.startsWith('PRIVATE-INSTRUCTIONS\n\n### \\[Summary\\]\n\n\\*literal\\* \\<tag\\>')); assert.ok(r.json().body.includes(v.answers.details));
  f.forms.rows[0].body[1].visible = ['form']; const next = await f.input(); delete next.answers.summary; assert.equal((await f.preview(next)).statusCode, 400);
});

test('generated body, UTF8 byte limits, request cap and invalid control bytes fail without writes', async t => {
  const f = await fixture(t); f.forms.rows[0].body.push({ ...field('textarea', 'more'), attributes: { label: 'More' } });
  const v = await f.input(); v.answers.details = 'x'.repeat(16384); v.answers.more = 'x'.repeat(16384); assert.equal((await f.preview(v)).statusCode, 413);
  v.answers.details = '中'.repeat(5462); assert.equal((await f.preview(v)).statusCode, 413);
  v.answers.details = 'ok'; v.answers.summary = 'no\nnew line'; assert.equal((await f.preview(v)).statusCode, 400);
  assert.equal((await f.preview({ ...v, title: 'x'.repeat(140000) })).statusCode, 413); assert.equal(f.writes().length, 0);
});

test('malformed optional attributes, duplicated options and unsafe answer keys are never normalized into valid data', async t => {
  for (const key of ['description', 'placeholder', 'value']) { const f = await fixture(t); f.forms.rows[0].body[1].attributes[key] = null; assert.equal((await f.send('GET', route)).statusCode, 502); }
  const f = await fixture(t); f.forms.rows[0].body[3].attributes.options = ['Same', 'Same']; assert.equal((await f.send('GET', route)).statusCode, 502);
  f.forms.rows = [form()]; const v = await f.input(); v.answers = JSON.parse('{"constructor":"x","__proto__":"x"}'); assert.equal((await f.preview(v)).statusCode, 400);
});

test('forms-only catalog leaves legacy Markdown templates intact and validates complete form sets', async t => {
  const f = await fixture(t); f.forms.rows.unshift({ ...form(), file_name: 'plain.md', content: 'Native Markdown', body: null });
  assert.equal((await f.catalog()).forms.length, 1); assert.equal((await f.send('GET', '/issue-templates')).json().templates[0].content, 'Native Markdown');
  f.forms.rows.push({ ...form(), file_name: 'other.yaml', body: [{ ...field(), type: 'unknown' }] }); assert.equal((await f.send('GET', route)).statusCode, 422);
});


test('native multiline form description survives catalog and explicit-answer preview unchanged without writes', async t => {
  const f = await fixture(t), about = 'First form line\r\nSecond form line\tplain text'; f.forms.rows[0].about = about;
  const s = await f.catalog(); assert.equal(s.forms[0].about, about); const v = await f.input(), r = await f.send('POST', route + '/preview', v);
  assert.equal(r.statusCode, 200, r.body); assert.ok(r.json().body.includes('New summary')); assert.ok(!r.json().body.includes(about)); assert.equal(f.writes().length, 0);
});
