import test from 'node:test';
import assert from 'node:assert/strict';
import { projectIssueFormField } from './issue-forms';
import { evaluateIssueFormPatterns } from './issue-form-patterns';
import { issueEditingFixture } from './issue-editing.test-fixture';

const field = (type = 'input'): any => ({ type, id: 'answer', attributes: { label: 'Answer' }, validations: null, visible: ['form', 'content'] });

test('extended rules retain declared numeric and regex constraints without compiling untrusted expressions in the projector', () => {
  const raw = field(); raw.validations = { required: true, is_number: true, regex: '[0-9]+' };
  const value: any = projectIssueFormField(raw, true); assert.equal(value.isNumber, true); assert.equal(value.regex, '[0-9]+'); assert.equal(value.required, true);
});
test('extended dropdown list and hidden headings are explicit projection attributes', () => {
  const raw = field('dropdown'); raw.attributes = { label: 'Choices', options: ['One', 'Two'], multiple: true, list: true, hide_label: true };
  const value: any = projectIssueFormField(raw, true); assert.equal(value.list, true); assert.equal(value.hideLabel, true);
});
test('extended fields preserve content-only visibility and native empty-list defaults', () => {
  const raw = field(); raw.visible = ['content']; const value: any = projectIssueFormField(raw, true); assert.equal(value.formVisible, false); assert.equal(value.includeInBody, true);
  raw.visible = []; const defaults: any = projectIssueFormField(raw, true); assert.equal(defaults.includeInBody, true); assert.notEqual(defaults.formVisible, false);
});
test('extended checkbox option visibility preserves actual option indices rather than deleting hidden options', () => {
  const raw = field('checkboxes'); raw.attributes.options = [{ label: 'Form only', visible: ['form'] }, { label: 'Content only', visible: ['content'] }];
  const value: any = projectIssueFormField(raw, true); assert.equal(value.options.length, 2); assert.equal(value.options[0].includeInBody, false); assert.equal(value.options[1].formVisible, false);
});
test('extended behavior stays unavailable when presentation is disabled', () => {
  const raw = field(); raw.validations = { regex: '[A-Z]+' }; assert.throws(() => projectIssueFormField(raw, false), (error: any) => error.status === 422);
});

test('isolated patterns use full Unicode-v matches including sets lookbehind and backreferences, not executable input', async () => {
  const values = await evaluateIssueFormPatterns([{ pattern: '[A-Z]+', value: 'AB' }, { pattern: '[A-Z]+', value: 'ABx' }, { pattern: '[\\p{Letter}--\\p{ASCII}]+', value: '中文' }, { pattern: 'a(?<=a)b', value: 'ab' }, { pattern: '(?<same>a)\\k<same>', value: 'aa' }, { pattern: 'process.exit\\(12\\)', value: 'process.exit(12)' }, { pattern: '[a-z]+' }]);
  assert.deepEqual(values, [true, false, true, true, true, true, true]);
});
test('invalid patterns and byte/batch budgets are explicit failures without echoing private rules', async () => {
  await assert.rejects(evaluateIssueFormPatterns([{ pattern: 'PRIVATE-RULE[' }]), (error: any) => error.status === 422 && !error.message.includes('PRIVATE'));
  for (const checks of [[{ pattern: 'x'.repeat(2049) }], [{ pattern: '.', value: '中'.repeat(2731) }], Array.from({ length: 31 }, () => ({ pattern: 'a' }))]) await assert.rejects(evaluateIssueFormPatterns(checks), (error: any) => error.status === 413);
  assert.deepEqual(await evaluateIssueFormPatterns([]), []);
});
test('pattern subprocess never inherits parent NODE_OPTIONS or credential environment', async () => {
  const old = process.env.NODE_OPTIONS; process.env.NODE_OPTIONS = '--definitely-not-a-node-option';
  try { assert.deepEqual(await evaluateIssueFormPatterns([{ pattern: 'a', value: 'a' }]), [true]); }
  finally { if (old === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = old; }
});
test('catastrophic backtracking leaves the parent responsive and the timed-out child is terminal before capacity is released', async () => {
  let ticked = false; const timer = setTimeout(() => { ticked = true; }, 50), started = Date.now();
  try { await assert.rejects(evaluateIssueFormPatterns([{ pattern: '(a+)+$', value: 'a'.repeat(8191) + '!' }]), (error: any) => error.status === 503); }
  finally { clearTimeout(timer); }
  assert.equal(ticked, true); assert.ok(Date.now() - started < 5000); assert.deepEqual(await evaluateIssueFormPatterns([{ pattern: 'ok', value: 'ok' }]), [true]);
});
test('two live disposable pattern processes exhaust capacity without queuing a third and both slots recover after exit', async () => {
  const checks = [{ pattern: '(a+)+$', value: 'a'.repeat(8191) + '!' }];
  const live = [evaluateIssueFormPatterns(checks), evaluateIssueFormPatterns(checks)];
  await assert.rejects(evaluateIssueFormPatterns([{ pattern: 'ok', value: 'ok' }]), (error: any) => error.status === 503);
  const results = await Promise.allSettled(live); assert.ok(results.every(result => result.status === 'rejected' && result.reason.status === 503));
  assert.deepEqual(await evaluateIssueFormPatterns([{ pattern: 'ok', value: 'ok' }]), [true]);
});

const flags = { WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_PRESENTATION_ENABLED: 'true', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true' };
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const f = await issueEditingFixture(t, flags); f.repo.default_branch = 'main';
  const body: any[] = [
    { ...field(), id: 'numeric', validations: { required: true, is_number: true } },
    { ...field(), id: 'pattern', validations: { required: true, regex: '[A-Z]{2}' } },
    { ...field('dropdown'), id: 'choices', attributes: { label: 'Choices', hide_label: true, options: ['One', 'Two'], list: true, multiple: true, default: 1 } },
    { ...field('checkboxes'), id: 'checks', attributes: { label: 'Checks', options: [{ label: 'Visible', required: true }, { label: 'Hidden in content', visible: ['form'] }, { label: 'Content only', visible: ['content'] }] } },
    { ...field('textarea'), id: 'code', attributes: { label: 'Code heading', hide_label: true, render: 'shell' } },
    { ...field(), id: 'hidden', visible: ['content'], attributes: { label: 'Hidden', value: 'Source default only' } },
    { ...field('markdown'), id: 'instructions', visible: ['content'], attributes: { value: 'Instructions' } }
  ];
  const state = { rows: [{ file_name: '.gitea/ISSUE_TEMPLATE/rules.yaml', name: 'Rules', about: 'Rules fixture', title: '', labels: [], assignees: null, ref: 'refs/heads/', content: '', body }], created: [] as any[], hook: undefined as undefined | ((path: string, method: string) => void), after: undefined as undefined | (() => void) };
  f.state.hook = (p, method) => {
    state.hook?.(p, method);
    if (p.endsWith('/issue_templates')) return Response.json(state.rows);
    if (p.endsWith('/issues') && method === 'POST') {
      const input = f.calls.at(-1)!.body, issue = { id: 50 + state.created.length, number: 30 + state.created.length, ...input, labels: [], assignees: null, assignee: null, milestone: null, ref: '', assets: [], projects: null, pull_request: null, is_locked: false, state: 'open', user: { id: 2, login: 'member' }, repository: { id: 10, owner: 'owner', name: 'target' } };
      state.created.push(issue); const response = structuredClone(issue); state.after?.(); return Response.json(response, { status: 201 });
    }
    const number = p.match(/\/issues\/(\d+)$/); if (number) { const issue = state.created.find(value => value.number === Number(number[1])); if (issue) return Response.json(issue); }
  };
  const catalog = async () => { const r = await f.send('GET', '/issue-forms'); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const input = async () => ({ fileName: state.rows[0].file_name, expectedRevision: (await catalog()).revision, title: 'Explicit', answers: { numeric: '3.5', pattern: 'AB', choices: [1, 0], checks: [2, 1, 0], code: 'echo hi', hidden: 'Explicit hidden' } as any });
  return { ...f, rules: state, catalog, input, preview: (v: any) => f.send('POST', '/issue-forms/preview', v) };
}
test('full rule preview preserves list order option indices visibility code fences and hidden labels without silently using defaults', async t => {
  const f = await fixture(t), v = await f.input(), r = await f.preview(v); assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().body, '### Answer\n\n3\\.5\n\n### Answer\n\nAB\n\n- One\n- Two\n\n### Checks\n\n- [x] Visible\n- [x] Content only\n\n```shell\necho hi\n```\n\n### Hidden\n\nExplicit hidden\n\nInstructions');
  assert.equal((await f.catalog()).forms[0].fields[5].formVisible, false); assert.equal(f.writes().length, 0);
});
test('numeric and full-pattern answer failures stop preview and both submission paths before native dispatch', async t => {
  const f = await fixture(t), v = await f.input();
  for (const answers of [{ ...v.answers, numeric: 'not-number' }, { ...v.answers, numeric: '0x10' }, { ...v.answers, numeric: 'Infinity' }, { ...v.answers, numeric: '1e309' }, { ...v.answers, numeric: ' 1' }, { ...v.answers, pattern: 'prefixAB' }, { ...v.answers, pattern: 'ABC' }]) {
    const bad = { ...v, answers }; assert.equal((await f.preview(bad)).statusCode, 400);
    assert.equal((await f.send('POST', '/issue-forms/submit', { ...bad, confirm: true, nonAtomic: true })).statusCode, 400);
    const { expectedRevision, ...rest } = bad; assert.equal((await f.send('POST', '/issue-template-metadata/preview', { ...rest, format: 'form', templateRevision: expectedRevision })).statusCode, 400);
  }
  assert.equal(f.writes().length, 0);
});
test('ordinary and explicit metadata submissions share exactly the validated extended-rule body and retain their native field boundary', async t => {
  for (const metadata of [false, true]) {
    const f = await fixture(t), v = await f.input(), p = await f.preview(v); assert.equal(p.statusCode, 200, p.body);
    let r; if (!metadata) { f.repo.permissions.push = false; r = await f.send('POST', '/issue-forms/submit', { ...v, confirm: true, nonAtomic: true }); }
    else { const { expectedRevision, ...rest } = v, m = { ...rest, format: 'form', templateRevision: expectedRevision }, mp = await f.send('POST', '/issue-template-metadata/preview', m); assert.equal(mp.statusCode, 200, mp.body); r = await f.send('POST', '/issue-template-metadata/submit', { ...m, expectedRevision: mp.json().revision, confirm: true, nonAtomic: true }); }
    assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().issue.body, p.json().body); assert.equal(f.writes().length, 1);
    assert.deepEqual(Object.keys(f.writes()[0].body).sort(), metadata ? ['assignees', 'body', 'labels', 'ref', 'title'] : ['body', 'title']);
  }
});
test('invalid source rules and hidden required fields or options fail closed before exposing a usable catalog', async t => {
  for (const kind of ['pattern', 'number', 'label', 'hidden-field', 'hidden-option']) {
    const f = await fixture(t); if (kind === 'pattern') f.rules.rows[0].body[1].validations.regex = 'PRIVATE[';
    if (kind === 'number') f.rules.rows[0].body[0].validations.is_number = 'true'; if (kind === 'label') f.rules.rows[0].body[2].attributes.hide_label = 'true';
    if (kind === 'hidden-field') f.rules.rows[0].body[5].validations = { required: true }; if (kind === 'hidden-option') f.rules.rows[0].body[3].attributes.options[2].required = true;
    const r = await f.send('GET', '/issue-forms'); assert.ok([422, 502].includes(r.statusCode), kind + r.body); assert.doesNotMatch(r.body, /PRIVATE/); assert.equal(f.writes().length, 0);
  }
});
test('post-validation source or current authority changes discard rendered private answers without a write', async t => {
  for (const kind of ['source', 'revoke', 'actor']) {
    const f = await fixture(t), v = await f.input(); let reads = 0;
    f.rules.hook = p => { if (!p.endsWith('/issue_templates') || ++reads !== 5) return; if (kind === 'source') f.rules.rows[0].body[1].validations.regex = '[A-Z]{3}'; if (kind === 'revoke') f.state.denied = true; if (kind === 'actor') f.state.actor = 3; };
    const r = await f.preview(v); assert.equal(r.statusCode, kind === 'source' ? 409 : kind === 'revoke' ? 404 : 401, r.body); assert.doesNotMatch(r.body, /Explicit hidden|echo hi/); assert.equal(f.writes().length, 0);
  }
});
test('post-201 rule changes are unknown in both submission paths with one native POST and no retry or compensation', async t => {
  for (const metadata of [false, true]) {
    const f = await fixture(t), v = await f.input(); f.rules.after = () => { f.rules.rows[0].body[1].validations.regex = '[A-Z]{3}'; };
    let r; if (!metadata) r = await f.send('POST', '/issue-forms/submit', { ...v, confirm: true, nonAtomic: true });
    else { const { expectedRevision, ...rest } = v, m = { ...rest, format: 'form', templateRevision: expectedRevision }, p = await f.send('POST', '/issue-template-metadata/preview', m); assert.equal(p.statusCode, 200, p.body); r = await f.send('POST', '/issue-template-metadata/submit', { ...m, expectedRevision: p.json().revision, confirm: true, nonAtomic: true }); }
    assert.equal(r.statusCode, 503, r.body); assert.match(r.json().error.code, /UNCERTAIN$/); assert.equal(f.writes().length, 1); assert.equal(f.rules.created.length, 1);
  }
});
