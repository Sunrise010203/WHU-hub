import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTemplateCandidate, templateManagementPath } from './issue-template-candidate';

const md = '---\nname: Bug\nabout: Report a bug\ntitle: "[Bug] "\nlabels: bug, triage\nassignees: [alice]\nref: main\n---\n## Details\n';
const form = 'name: Form\ndescription: Report with fields\nbody:\n  - type: input\n    id: summary\n    attributes:\n      label: Summary\n    validations:\n      required: true\n';
test('candidate paths cover exact native directories but cannot become arbitrary file or workflow writes', () => {
  for (const p of ['ISSUE_TEMPLATE/a.md', 'issue_template/a.yml', '.gitea/ISSUE_TEMPLATE/bug.md', '.gitea/issue_template/config.yaml', '.github/ISSUE_TEMPLATE/form.yaml', '.github/issue_template/x.md', '.gitlab/ISSUE_TEMPLATE/x.yml', '.gitlab/issue_template/x.md']) assert.ok(templateManagementPath(p));
  for (const p of ['README.md', '.gitea/workflows/a.yaml', '../ISSUE_TEMPLATE/x.md', '.gitea/ISSUE_TEMPLATE/nested/x.md', '.gitea/ISSUE_TEMPLATE/.git.md', '.gitea/ISSUE_TEMPLATE/x.MD', 'ISSUE_TEMPLATE/CON.md', 'ISSUE_TEMPLATE/a.md ', 'ISSUE_TEMPLATE/a%2f.md', 'ISSUE_TEMPLATE/a\\b.md']) assert.throws(() => templateManagementPath(p), (e: any) => e.status === 400);
});
test('Markdown LF and CRLF metadata and body are projected without changing input bytes', () => {
  for (const text of [md, md.replaceAll('\n', '\r\n')]) { const v = parseTemplateCandidate('ISSUE_TEMPLATE/bug.md', text); assert.equal(v.kind, 'template'); if (v.kind !== 'template') return; assert.equal(v.template.name, 'Bug'); assert.deepEqual(v.template.labels, ['bug', 'triage']); assert.deepEqual(v.template.assignees, ['alice']); assert.equal(v.template.ref, 'refs/heads/main'); assert.equal(v.template.content, text.slice(text.lastIndexOf('---') + (text.includes('\r\n') ? 5 : 4))); }
});
test('supported form rules project using actual existing field semantics', () => {
  const v = parseTemplateCandidate('ISSUE_TEMPLATE/form.yaml', form); assert.equal(v.kind, 'template'); if (v.kind !== 'template') return; assert.equal(v.template.format, 'form'); assert.equal(v.template.fields![0].type, 'input'); assert.equal((v.template.fields![0] as any).required, true);
});
test('native markdown form fields default to form-only visibility rather than Issue content', () => {
  const source = 'name: Form\ndescription: Fields\nbody:\n  - type: markdown\n    id: intro\n    attributes:\n      value: Instructions\n';
  const v = parseTemplateCandidate('ISSUE_TEMPLATE/form.yaml', source); if (v.kind !== 'template') throw Error('Wrong kind'); assert.equal(v.template.fields![0].includeInBody, false);
});
test('malformed unknown duplicate anchored aliased tagged multi-document and unsupported form constructs reject before writing', () => {
  for (const text of ['name: [\n', 'name: A\nname: B\ndescription: x\nbody: []', form + 'unknown: silently ignored\n', form.replace('label: Summary', 'label: &label Summary'), form + 'other: *unknown\n', form.replace('name: Form', 'name: !!str Form'), form + '---\nname: Second\n', form.replace('type: input', 'type: upload'), form.replace('id: summary', 'id: constructor'), form.replace('required: true', 'required: "true"'), form.replace('label: Summary', 'label: 42')]) assert.throws(() => parseTemplateCandidate('ISSUE_TEMPLATE/form.yaml', text), (e: any) => e.status === 422);
});
test('config requires complete explicit known fields and safe authored URLs with native-required descriptions', () => {
  const valid = JSON.stringify({ blank_issues_enabled: false, contact_links: [{ name: 'Help', about: 'Contact support', url: 'https://example.invalid/help' }] });
  const v = parseTemplateCandidate('.gitea/ISSUE_TEMPLATE/config.yaml', valid); assert.equal(v.kind, 'config');
  for (const text of ['{}', '{"blank_issues_enabled":"false","contact_links":[]}', '{"blank_issues_enabled":true,"contact_links":[],"extra":1}', valid.replace('https://example.invalid/help', 'javascript:alert(1)'), valid.replace('Contact support', '')]) assert.throws(() => parseTemplateCandidate('.gitea/ISSUE_TEMPLATE/config.yaml', text), (e: any) => e.status === 422);
});
test('control bytes source budget header and explicit required metadata fail closed', () => {
  for (const text of ['plain body', md.replace('about: Report a bug\n', ''), md + '\0', '\ufeff' + md]) assert.throws(() => parseTemplateCandidate('ISSUE_TEMPLATE/bug.md', text), (e: any) => e.status === 422);
  assert.throws(() => parseTemplateCandidate('ISSUE_TEMPLATE/bug.md', md + 'x'.repeat(32768)), (e: any) => e.status === 413);
});
test('field uniqueness unsupported attributes and exact array limits are validated before publication', () => {
  const field = { type: 'input', id: 'summary', attributes: { label: 'Summary' } };
  const build = (body: any[]) => JSON.stringify({ name: 'Form', description: 'Fields', body });
  for (const body of [[field, field], [{ ...field, attributes: { label: 'Summary', unknown: true } }], [{ type: 'markdown', id: 'intro', attributes: { value: 'Text' }, validations: { required: true } }], [{ type: 'dropdown', id: 'choice', attributes: { label: 'Choose', options: ['a', 'a'] } }]]) assert.throws(() => parseTemplateCandidate('ISSUE_TEMPLATE/f.yaml', build(body)), (e: any) => e.status === 422);
  assert.throws(() => parseTemplateCandidate('ISSUE_TEMPLATE/f.yaml', build(Array.from({ length: 31 }, (_, n) => ({ ...field, id: 'f' + n })))), (e: any) => e.status === 413);
  assert.equal(parseTemplateCandidate('ISSUE_TEMPLATE/f.yaml', build(Array.from({ length: 30 }, (_, n) => ({ ...field, id: 'f' + n })))).kind, 'template');
});
test('decoded YAML scalars cannot hide controls or unsafe contact schemes from source validation', () => {
  for (const value of ['name: "Hidden\\u0000"\nabout: About\n', 'name: 42\nabout: About\n', 'name: Valid\nabout: About\nref: refs/replace/other\n']) assert.throws(() => parseTemplateCandidate('ISSUE_TEMPLATE/f.md', '---\n' + value + '---\nBody\n'), (e: any) => e.status === 422);
  for (const url of ['//example.invalid/', 'https://user:secret@example.invalid/', 'https://example.invalid/%0a', 'data:text/plain,hello']) assert.throws(() => parseTemplateCandidate('.github/ISSUE_TEMPLATE/config.yml', JSON.stringify({ blank_issues_enabled: true, contact_links: [{ name: 'Help', about: 'Help', url }] })), (e: any) => e.status === 422);
});
