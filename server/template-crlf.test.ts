import test from 'node:test';
import assert from 'node:assert/strict';
import { crlfMarkdownTemplate } from './template-crlf';

const body = '## Report\r\nKeep 测试.\r\n---\r\nBody separator\r\n';
const header = 'name: Bug report\r\nabout: |-\r\n  First line\r\n  Second line\r\ntitle: "[Bug] "\r\nlabels: bug, triage\r\nassignees: alice, bob\r\nref: main';
const raw = (value = header) => ({ file_name: '.gitea/ISSUE_TEMPLATE/report.md', body: null, content: '---\r\n' + value + '\r\n---\r\n' + body, name: 'native fallback', about: 'fallback', title: '', labels: null, assignees: null, ref: 'refs/heads/' });

test('CRLF metadata scalar hints and literal description become LF-native semantics without changing body or source', () => {
  const r = raw(), before = structuredClone(r), got = crlfMarkdownTemplate(r);
  assert.deepEqual(got, { ...r, name: 'Bug report', about: 'First line\nSecond line', title: '[Bug] ', labels: ['bug', 'triage'], assignees: ['alice', 'bob'], ref: 'refs/heads/main', content: body });
  assert.deepEqual(r, before);
});
test('CRLF sequence hints quotes commas Unicode and unknown header keys are data not actions', () => {
  const got = crlfMarkdownTemplate(raw('name: "测试: report"\r\nabout: "Plain # description"\r\nlabels: ["bug, literal", triage]\r\nassignees: [alice]\r\nref: "feature/test"\r\nurl: http://127.0.0.1/not-fetched\r\nadmin: true'));
  assert.equal(got.name, '测试: report'); assert.equal(got.about, 'Plain # description'); assert.deepEqual(got.labels, ['bug, literal', 'triage']); assert.deepEqual(got.assignees, ['alice']); assert.equal(got.ref, 'refs/heads/feature/test'); assert.equal(got.title, ''); assert.ok(!Object.hasOwn(got, 'admin')); assert.equal(got.content, body);
});
test('LF native templates forms and ordinary Markdown without a leading CRLF opener are untouched', () => {
  for (const r of [{ ...raw(), content: raw().content.replaceAll('\r\n', '\n') }, { ...raw(), file_name: 'form.yaml', body: [] }, { ...raw(), content: body }, { ...raw(), content: ' \r\n' + raw().content }]) assert.equal(crlfMarkdownTemplate(r), r);
});
test('omitted optional hints keep native null defaults and mixed closing newline preserves the exact body', () => {
  const got = crlfMarkdownTemplate(raw('name: Report\r\nabout: Plain'));
  assert.deepEqual([got.name, got.about, got.title, got.labels, got.assignees, got.ref, got.content], ['Report', 'Plain', '', null, null, 'refs/heads/', body]);
  assert.equal(crlfMarkdownTemplate({ ...raw(), content: raw().content.replace('\r\n---\r\n', '\r\n---\n') }).content, body);
});
for (const [name, value] of Object.entries({ duplicate: 'name: A\r\nname: B', alias: 'name: &value Report\r\nabout: *value', tag: 'name: !!js/function "evil"', multiple: 'name: A\r\n...\r\nname: B', sequence: '- name: A', numeric: 'name: 123', null: 'name: A\r\nlabels: null', object: 'name: A\r\nassignees: { alice: true }', numericLabel: 'name: A\r\nlabels: [1]', syntax: 'name: [unclosed' })) {
  test('malformed or unsupported CRLF header ' + name + ' never becomes guessed metadata', () => assert.throws(() => crlfMarkdownTemplate(raw(value + (value.includes('about:') ? '' : '\r\nabout: Plain'))), (e: any) => e.status === 422));
}
test('unclosed CRLF header fails instead of silently applying empty hints or stripping the body', () => assert.throws(() => crlfMarkdownTemplate({ ...raw(), content: '---\r\nname: Report\r\nbody without closure' }), (e: any) => e.status === 422));
test('whole original source is bounded before parsing even when header and body separately fit', () => {
  const r = raw('name: Report\r\nabout: plain\r\nignored: ' + 'x'.repeat(32768));
  assert.throws(() => crlfMarkdownTemplate(r), (e: any) => e.status === 413);
});
test('original source cannot hide invalid UTF8 or forbidden controls in ignored header fields', () => {
  for (const bad of ['\u0000', '\ud800', '\u0085']) assert.throws(() => crlfMarkdownTemplate(raw('name: Report\r\nignored: "' + bad + '"')), (e: any) => e.status === 502);
});
