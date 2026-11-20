import type { IssueForm, IssueFormField, IssueForms, IssueFormPreview } from '../shared/issue-forms';
import { PortalError, missing } from './domain';
import { MetadataContext, metadataInput, metadataInvalid } from './issue-metadata';
import { issueTemplates, type IssueTemplatesProof } from './issue-templates';
import { evaluateIssueFormPatterns } from './issue-form-patterns';

const bad = () => new PortalError(502, 'INVALID_ISSUE_FORM', '代码服务未返回完整有效的Issue表单。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_ISSUE_FORM', 'Issue表单含门户尚不支持的字段、属性或规则。');
const limit = () => new PortalError(413, 'ISSUE_FORMS_LIMIT', '表单或答案超过门户容量限制，不会返回截断内容。');
const changed = () => new PortalError(409, 'ISSUE_FORMS_CHANGED', '表单、授权或项目已变化，请重新读取后填写。');
function object(v: any, keys?: string[]): Record<string, any> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad();
  if (keys && Object.keys(v).some(k => !keys.includes(k))) throw unsupported(); return v;
}
function text(v: unknown, max: number, multiline = false, invalid = bad) {
  if (typeof v !== 'string') throw invalid(); if (Buffer.byteLength(v) > max) throw limit();
  if (Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw invalid(); return v;
}
function bool(v: unknown) { if (v === undefined) return false; if (typeof v !== 'boolean') throw bad(); return v; }
function label(v: unknown) { const s = text(v, 256); if (!s.trim()) throw bad(); return s; }
export function projectIssueFormField(raw: unknown, presentation: boolean): IssueFormField {
  const f = object(raw, ['type', 'id', 'attributes', 'validations', 'visible']), id = text(f.id, 64);
  if (!(presentation ? /^[A-Za-z0-9_-]+$/ : /^[A-Za-z0-9][A-Za-z0-9_-]*$/).test(id) || ['constructor', 'prototype', '__proto__'].includes(id)) throw bad();
  const visible = f.visible === undefined && presentation ? f.type === 'markdown' ? ['form'] : ['form', 'content'] : f.visible;
  if (!Array.isArray(visible) || visible.some((v: unknown) => typeof v !== 'string')) throw bad();
  if (!presentation && !visible.includes('form') || visible.some((v: string) => !['form', 'content'].includes(v)) || new Set(visible).size !== visible.length) throw unsupported();
  const onForm = !visible.length || visible.includes('form');
  const base = { id, includeInBody: visible.length ? visible.includes('content') : f.type !== 'markdown', ...(!onForm ? { formVisible: false as const } : {}) }, validations = f.validations === null ? {} : object(f.validations, ['required', ...(presentation && f.type === 'input' ? ['is_number', 'regex'] : [])]), required = bool(validations.required);
  if (required && !onForm) throw unsupported();
  if (f.type === 'markdown') { const a = object(f.attributes, ['value']); if (required) throw unsupported(); return { ...base, type: 'markdown', value: text(a.value, 16384, true) }; }
  const allowed = f.type === 'input' || f.type === 'textarea' ? ['label', 'description', 'placeholder', 'value', ...(presentation && f.type === 'textarea' ? ['render'] : [])] : f.type === 'dropdown' ? ['label', 'description', 'options', 'multiple', ...(presentation ? ['default', 'list'] : [])] : f.type === 'checkboxes' ? ['label', 'description', 'options'] : undefined;
  if (!allowed) throw unsupported(); const a = object(f.attributes, [...allowed, ...(presentation ? ['hide_label'] : [])]), common = { ...base, label: label(a.label), description: text(a.description === undefined ? '' : a.description, 2048, true), required, ...(Object.hasOwn(a, 'hide_label') ? { hideLabel: bool(a.hide_label) } : {}) };
  if (f.type === 'input' || f.type === 'textarea') {
    let render: string | undefined;
    if (Object.hasOwn(a, 'render')) { render = text(a.render, 64); if (!/^[A-Za-z0-9][A-Za-z0-9_+.#-]*$/.test(render)) throw unsupported(); }
    const hints = { placeholder: text(a.placeholder === undefined ? '' : a.placeholder, 2048, true), value: text(a.value === undefined ? '' : a.value, f.type === 'input' ? 8192 : 16384, f.type === 'textarea') };
    if (f.type === 'input') return { ...common, ...hints, type: 'input', ...(Object.hasOwn(validations, 'is_number') ? { isNumber: bool(validations.is_number) } : {}), ...(Object.hasOwn(validations, 'regex') ? { regex: text(validations.regex, 2048) } : {}) };
    return { ...common, ...hints, type: 'textarea', ...(render === undefined ? {} : { render }) };
  }
  if (!Array.isArray(a.options) || !a.options.length) throw bad(); if (a.options.length > 20) throw limit();
  if (f.type === 'dropdown') {
    const options = a.options.map(label); if (new Set(options).size !== options.length) throw bad();
    if (Object.hasOwn(a, 'default') && (!Number.isSafeInteger(a.default) || a.default < 0 || a.default >= options.length)) throw bad();
    return { ...common, type: 'dropdown', options, multiple: bool(a.multiple), ...(Object.hasOwn(a, 'default') ? { defaultIndex: a.default } : {}), ...(Object.hasOwn(a, 'list') ? { list: bool(a.list) } : {}) };
  }
  const options = a.options.map(v => {
    const o = object(v, ['label', 'required', ...(presentation ? ['visible'] : [])]); let visibility = {};
    if (Object.hasOwn(o, 'visible')) {
      if (!Array.isArray(o.visible) || o.visible.some((v: unknown) => typeof v !== 'string')) throw bad();
      if (o.visible.some((v: string) => !['form', 'content'].includes(v)) || new Set(o.visible).size !== o.visible.length) throw unsupported();
      const onForm = !o.visible.length || o.visible.includes('form'); if (!o.visible.includes('form') && Object.hasOwn(o, 'required')) throw unsupported();
      visibility = { includeInBody: o.visible.includes('content'), ...(!onForm ? { formVisible: false as const } : {}) };
    }
    return { label: label(o.label), required: bool(o.required), ...visibility };
  });
  if (new Set(options.map(o => o.label)).size !== options.length) throw bad(); return { ...common, type: 'checkboxes', options };
}
export async function validateIssueFormRules(fields: IssueFormField[]) {
  const checks = fields.flatMap(f => f.type === 'input' && f.regex ? [{ pattern: f.regex }] : []);
  if (checks.length) await evaluateIssueFormPatterns(checks);
}
export async function issueForms(c: MetadataContext, presentation = false): Promise<IssueForms> {
  let proof!: IssueTemplatesProof; const catalog = await issueTemplates(c, value => { proof = value; });
  const forms: IssueForm[] = catalog.templates.flatMap((t, i) => {
    if (t.format === 'markdown') return [];
    const body = proof.rows[i].body; if (body.length > 30) throw limit(); if (!body.length) throw bad();
    const fields = body.map((raw: unknown) => projectIssueFormField(raw, presentation)); if (new Set(fields.map((f: IssueFormField) => f.id)).size !== fields.length) throw bad();
    const { format: _format, content: _content, ...metadata } = t; return [{ ...metadata, fields }];
  });
  if (forms.some(form => form.fields.some(f => f.type === 'input' && f.regex))) {
    for (const form of forms) await validateIssueFormRules(form.fields);
    await issueTemplates(c, last => { if (last.revision !== proof.revision) throw changed(); });
  }
  const result: IssueForms = { forms, revision: proof.revision, complete: true, nonAtomic: true };
  if (Buffer.byteLength(JSON.stringify(result)) > 262144) throw limit(); return result;
}
// This is the portal's explicit Markdown format, not native renderer byte parity.
const escape = (v: string) => v.replace(/[\\`*_{}\[\]()<>#+.!|~&-]/g, '\\$&');
async function render(form: IssueForm, answers: Record<string, unknown>) {
  const ids = new Set(form.fields.filter(f => f.type !== 'markdown').map(f => f.id));
  if (Object.keys(answers).some(k => !ids.has(k))) throw metadataInvalid();
  const sections: string[] = [], patterns: Array<{ pattern: string; value: string }> = [];
  for (const f of form.fields) {
    if (f.type === 'markdown') { if (f.includeInBody && f.value.trim()) sections.push(f.value); continue; }
    const value = Object.hasOwn(answers, f.id) ? answers[f.id] : undefined; let content: string;
    if (f.type === 'input' || f.type === 'textarea') {
      const answer = value === undefined ? '' : text(value, f.type === 'input' ? 8192 : 16384, f.type === 'textarea', metadataInvalid);
      if (f.type === 'input' && answer !== '') {
        if (f.isNumber && (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(answer) || !Number.isFinite(Number(answer)))) throw metadataInvalid();
        if (f.regex) patterns.push({ pattern: f.regex, value: answer });
      }
      if (f.required && !answer.trim()) throw metadataInvalid(); content = answer.trim() ? (f.type === 'input' ? escape(answer) : answer) : '';
      if (content && f.type === 'textarea' && f.render !== undefined) {
        let length = 3; for (const run of answer.matchAll(/`+/g)) length = Math.max(length, run[0].length + 1);
        const fence = '`'.repeat(length); content = `${fence}${f.render}\n${answer}${answer.endsWith('\n') ? '' : '\n'}${fence}`;
      }
    } else {
      const indices = value === undefined ? [] : value;
      if (!Array.isArray(indices) || indices.some(v => typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= f.options.length) || new Set(indices).size !== indices.length) throw metadataInvalid();
      if (f.required && !indices.length) throw metadataInvalid();
      if (f.type === 'dropdown') {
        if (!f.multiple && indices.length > 1) throw metadataInvalid(); const values = f.options.filter((_, i) => indices.includes(i)).map(escape); content = f.list ? values.map(value => '- ' + value).join('\n') : values.join(', ');
      } else {
        if (f.options.some((o, i) => o.required && !indices.includes(i))) throw metadataInvalid();
        content = f.options.flatMap((o, i) => o.includeInBody === false ? [] : [`- [${indices.includes(i) ? 'x' : ' '}] ${escape(o.label)}`]).join('\n');
      }
    }
    if (f.includeInBody && content) sections.push(f.hideLabel ? content : `### ${escape(f.label)}\n\n${content}`);
  }
  const body = sections.join('\n\n'); if (Buffer.byteLength(body) > 32768) throw limit();
  if ((await evaluateIssueFormPatterns(patterns)).some(valid => !valid)) throw metadataInvalid(); return body;
}
export async function previewIssueForm(c: MetadataContext, raw: unknown, presentation = false): Promise<IssueFormPreview> {
  const input = metadataInput(raw, ['fileName', 'expectedRevision', 'title', 'answers']);
  if (typeof input.fileName !== 'string' || typeof input.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRevision)) throw metadataInvalid();
  const title = text(input.title, 256, false, metadataInvalid).trim(); if (!title) throw metadataInvalid();
  if (!input.answers || typeof input.answers !== 'object' || Array.isArray(input.answers)) throw metadataInvalid();
  const answers = input.answers as Record<string, unknown>;
  const first = await issueForms(c, presentation); if (first.revision !== input.expectedRevision) throw changed();
  const form = first.forms.find(f => f.fileName === input.fileName); if (!form) throw missing();
  const body = await render(form, answers), last = await issueForms(c, presentation); if (last.revision !== first.revision) throw changed();
  return { fileName: form.fileName, title, body, revision: last.revision, nonAtomic: true };
}
