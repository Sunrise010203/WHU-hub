import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flag = 'WEB_ISSUE_FORM_PRESENTATION_ENABLED';
const flags = { WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true', [flag]: 'true' };
const route = '/issue-forms', metadata = '/issue-template-metadata';
const form = (): any => ({ file_name: '.gitea/ISSUE_TEMPLATE/report.yaml', name: 'Report', about: 'Presentation fixture', title: '', labels: [], ref: 'refs/heads/', content: '', assignees: null, body: [
  { type: 'textarea', id: 'code', attributes: { label: 'Code', render: 'shell', value: 'Suggested only' }, validations: { required: true }, visible: ['form', 'content'] },
  { type: 'dropdown', id: 'system', attributes: { label: 'System', options: ['Linux', 'Windows'], multiple: false, default: 1 }, validations: { required: true }, visible: ['form', 'content'] }
] });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env), presentation = { rows: [form()] as any[], created: [] as any[], hook: undefined as undefined | ((p: string, m: string) => Response | void | Promise<Response | void>), after: undefined as undefined | (() => void | Promise<void>) }; f.repo.default_branch = 'main';
  f.state.hook = async (p, m) => {
    const override = await presentation.hook?.(p, m); if (override) return override;
    if (p.endsWith('/issue_templates')) return Response.json(presentation.rows);
    if (p.endsWith('/issues') && m === 'POST') {
      const body = f.calls.at(-1)!.body, issue = { id: 50 + presentation.created.length, number: 30 + presentation.created.length, ...body, labels: [], assignees: null, assignee: null, milestone: null, ref: '', assets: [], projects: null, pull_request: null, is_locked: false, state: 'open', user: { id: 2, login: 'member' }, repository: { id: 10, owner: 'owner', name: 'target' } };
      presentation.created.push(issue); const response = structuredClone(issue); await presentation.after?.(); return Response.json(response, { status: 201 });
    }
    const number = p.match(/\/issues\/(\d+)$/); if (number) { const issue = presentation.created.find(v => v.number === Number(number[1])); if (issue) return Response.json(issue); }
  };
  const catalog = async () => { const r = await f.send('GET', route); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const input = async () => ({ fileName: presentation.rows[0].file_name, expectedRevision: (await catalog()).revision, title: 'Explicit report', answers: { code: 'echo "hello"', system: [1] } as any });
  const metaInput = async () => { const { expectedRevision, ...v } = await input(); return { ...v, format: 'form', templateRevision: expectedRevision }; };
  const preview = (v: any) => f.send('POST', route + '/preview', v), submit = (v: any) => f.send('POST', route + '/submit', { ...v, confirm: true, nonAtomic: true });
  return { ...f, presentation, catalog, input, metaInput, preview, submit };
}

test('presentation is independently default off strictly depends on forms and does not enable submission', async t => {
  const off = await fixture(t, { ...flags, [flag]: 'false' }); assert.equal((await off.send('GET', route)).statusCode, 422);
  for (const env of [{ [flag]: 'true' }, { WEB_ISSUE_TEMPLATES_ENABLED: 'true', [flag]: 'true' }, { ...flags, [flag]: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_ISSUE_FORM_PRESENTATION_ENABLED/);
  const read = await fixture(t, { WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', [flag]: 'true' }); await read.catalog(); assert.equal((await read.submit(await read.input())).statusCode, 503); assert.equal(read.writes().length, 0);
});

test('native render and scalar zero-based defaults are projected only when explicitly present for both dropdown modes', async t => {
  const f = await fixture(t), v = await f.catalog(); assert.equal(v.forms[0].fields[0].render, 'shell'); assert.equal(v.forms[0].fields[1].defaultIndex, 1);
  f.presentation.rows[0].body[1].attributes.multiple = true; f.presentation.rows[0].body[1].attributes.default = 0;
  assert.equal((await f.catalog()).forms[0].fields[1].defaultIndex, 0); assert.equal(f.writes().length, 0);
});

test('no new attributes means byte-equivalent legacy response and plain authored textarea preview', async t => {
  const values = [];
  for (const enabled of ['true', 'false']) { const f = await fixture(t, { ...flags, [flag]: enabled }); delete f.presentation.rows[0].body[0].attributes.render; delete f.presentation.rows[0].body[1].attributes.default; const c = await f.catalog(), r = await f.preview(await f.input()); assert.equal(r.statusCode, 200, r.body); values.push({ c, preview: r.json() }); assert.doesNotMatch(JSON.stringify(c), /render|defaultIndex/); }
  assert.deepEqual(values[0], values[1]); assert.equal(values[0].preview.body, '### Code\n\necho "hello"\n\n### System\n\nWindows');
});

test('defaults are suggestions only: required missing or empty explicit choices reject previews and both submit paths before dispatch', async t => {
  const f = await fixture(t);
  for (const absent of [true, false]) { const v = await f.input(); if (absent) delete v.answers.system; else v.answers.system = []; assert.equal((await f.preview(v)).statusCode, 400); assert.equal((await f.submit(v)).statusCode, 400); const { expectedRevision, ...rest } = v; for (const action of ['preview', 'submit']) assert.equal((await f.send('POST', metadata + '/' + action, { ...rest, format: 'form', templateRevision: expectedRevision, ...(action === 'submit' ? { expectedRevision, confirm: true, nonAtomic: true } : {}) })).statusCode, 400); }
  assert.equal(f.writes().length, 0);
});

test('code fences exceed every backtick run, preserve exact CRLF and authored code and never parse it as executable markup', async t => {
  const f = await fixture(t), v = await f.input(); v.answers.code = '  <script>fake()</script>\r\n```shell\r\n````\r\n~~~\n  ';
  const r = await f.preview(v); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().body, '### Code\n\n`````shell\n' + v.answers.code + '\n`````\n\n### System\n\nWindows'); assert.equal(f.writes().length, 0);
  v.answers.code = 'tail\r\n'; assert.ok((await f.preview(v)).json().body.includes('```shell\ntail\r\n```'));
});

test('render language types length empty unsafe info strings and use on other field types fail closed', async t => {
  for (const [value, status] of [[null, 502], [4, 502], ['', 422], ['x'.repeat(65), 413], ['sh\nhtml', 502], ['shell extra', 422], ['<html>', 422], ['sh`', 422]] as const) { const f = await fixture(t); f.presentation.rows[0].body[0].attributes.render = value; assert.equal((await f.send('GET', route)).statusCode, status, String(value)); }
  const f = await fixture(t); f.presentation.rows[0].body[0].type = 'input'; assert.equal((await f.send('GET', route)).statusCode, 422); assert.equal(f.writes().length, 0);
});

test('default null boolean string array noninteger unsafe and out-of-range indices are not converted or silently ignored', async t => {
  for (const value of [null, false, '0', [0], 1.5, -1, 2, Number.MAX_SAFE_INTEGER + 1]) { const f = await fixture(t); f.presentation.rows[0].body[1].attributes.default = value; assert.equal((await f.send('GET', route)).statusCode, 502, JSON.stringify(value)); assert.equal(f.writes().length, 0); }
});

test('optional blank answers never use source defaults and hidden required code still validates without being included', async t => {
  const f = await fixture(t); f.presentation.rows[0].body.forEach((b: any) => { b.validations.required = false; }); const v = await f.input(); v.answers = {}; const r = await f.preview(v); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().body, '');
  f.presentation.rows[0].body[0].validations.required = true; f.presentation.rows[0].body[0].visible = ['form']; const hidden = await f.input(); delete hidden.answers.code; assert.equal((await f.preview(hidden)).statusCode, 400); hidden.answers.code = 'echo hidden'; const p = await f.preview(hidden); assert.equal(p.statusCode, 200, p.body); assert.equal(p.json().body, '### System\n\nWindows');
});

test('render and default changes invalidate old full revision and late attribute changes discard rendered results', async t => {
  for (const kind of ['render', 'default', 'late']) { const f = await fixture(t), v = await f.input(); if (kind === 'render') f.presentation.rows[0].body[0].attributes.render = 'text'; if (kind === 'default') f.presentation.rows[0].body[1].attributes.default = 0; if (kind === 'late') { let n = 0; f.presentation.hook = p => { if (p.endsWith('/issue_templates') && ++n === 4) f.presentation.rows[0].body[1].attributes.default = 0; }; } const r = await f.preview(v); assert.equal(r.statusCode, 409, kind + r.body); assert.doesNotMatch(r.body, /echo|Windows/); assert.equal(f.writes().length, 0); }
});

test('presentation flag off rejects extended source in all paths while old summary remains readable', async t => {
  const f = await fixture(t, { ...flags, [flag]: 'false' }), v = { fileName: f.presentation.rows[0].file_name, expectedRevision: 'a'.repeat(64), title: 'Explicit', answers: { code: 'echo', system: [1] } };
  assert.equal((await f.send('GET', '/issue-templates')).statusCode, 200); assert.equal((await f.preview(v)).statusCode, 422); assert.equal((await f.submit(v)).statusCode, 422);
  for (const action of ['preview', 'submit']) { const { expectedRevision, ...rest } = v; assert.equal((await f.send('POST', metadata + '/' + action, { ...rest, format: 'form', templateRevision: expectedRevision, ...(action === 'submit' ? { expectedRevision, confirm: true, nonAtomic: true } : {}) })).statusCode, 422); } assert.equal(f.writes().length, 0);
});

test('read-member ordinary submission and write metadata submission each create one matching fenced body with unchanged native field sets', async t => {
  const f = await fixture(t); f.repo.permissions.push = false; const v = await f.input(), p = await f.preview(v); assert.equal(p.statusCode, 200, p.body); const r = await f.submit(v); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().issue.body, p.json().body); assert.deepEqual(Object.keys(f.writes()[0].body).sort(), ['body', 'title']);
  f.repo.permissions.push = true; const m = await f.metaInput(), mp = await f.send('POST', metadata + '/preview', m); assert.equal(mp.statusCode, 200, mp.body); const created = await f.send('POST', metadata + '/submit', { ...m, expectedRevision: mp.json().revision, confirm: true, nonAtomic: true }); assert.equal(created.statusCode, 201, created.body); assert.equal(created.json().issue.body, mp.json().body); assert.deepEqual(Object.keys(f.writes()[1].body).sort(), ['assignees', 'body', 'labels', 'ref', 'title']); assert.equal(f.writes().length, 2);
});

test('write-after-201 attribute change makes both submission chains uncertain without retries or compensating deletion', async t => {
  for (const kind of ['ordinary', 'metadata']) { const f = await fixture(t); f.presentation.after = () => { f.presentation.rows[0].body[0].attributes.render = 'text'; }; let r;
    if (kind === 'ordinary') r = await f.submit(await f.input()); else { const v = await f.metaInput(), p = await f.send('POST', metadata + '/preview', v); assert.equal(p.statusCode, 200, p.body); r = await f.send('POST', metadata + '/submit', { ...v, expectedRevision: p.json().revision, confirm: true, nonAtomic: true }); }
    assert.equal(r.statusCode, 503, r.body); assert.match(r.json().error.code, /UNCERTAIN$/); assert.equal(f.presentation.created.length, 1); assert.equal(f.writes().length, 1); assert.ok(f.presentation.created[0].body.includes('```shell')); }
});

test('fence expansion still obeys full generated body and individual UTF8 capacities without truncation', async t => {
  const f = await fixture(t), v = await f.input(); v.answers.code = '`'.repeat(16384); assert.equal((await f.preview(v)).statusCode, 413); v.answers.code = '中'.repeat(5462); assert.equal((await f.preview(v)).statusCode, 413); assert.equal(f.writes().length, 0);
});

test('new presentation keeps strict HTTP current unit archive membership session and CSRF guards on old paths', async t => {
  const f = await fixture(t), v = await f.input(); assert.equal((await f.send('HEAD', route)).body, ''); assert.equal((await f.send('GET', route + '?defaults=true')).statusCode, 400); assert.equal((await f.send('POST', route + '/preview', v, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403);
  f.repo.archived = true; const archived = await f.input(); assert.equal((await f.preview(archived)).statusCode, 200); assert.equal((await f.submit(archived)).statusCode, 409); f.repo.archived = false; f.repo.has_issues = false; assert.equal((await f.preview(v)).statusCode, 422); f.repo.has_issues = true; f.state.denied = true; assert.equal((await f.preview(v)).statusCode, 404); f.state.denied = false; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.send('GET', route)).statusCode, 401); assert.equal(f.writes().length, 0);
});
