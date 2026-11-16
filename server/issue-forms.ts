import type { IssueForm, IssueFormField, IssueForms, IssueFormPreview } from '../shared/issue-forms';
import { PortalError, missing } from './domain';
import { MetadataContext, metadataInput, metadataInvalid } from './issue-metadata';
import { issueTemplates, type IssueTemplatesProof } from './issue-templates';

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
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id) || ['constructor', 'prototype', '__proto__'].includes(id)) throw bad();
  if (!Array.isArray(f.visible) || f.visible.some((v: unknown) => typeof v !== 'string')) throw bad();
  if (!f.visible.includes('form') || f.visible.some((v: string) => !['form', 'content'].includes(v)) || new Set(f.visible).size !== f.visible.length) throw unsupported();
  const base = { id, includeInBody: f.visible.includes('content') }, validations = f.validations === null ? {} : object(f.validations, ['required']), required = bool(validations.required);
  if (f.type === 'markdown') { const a = object(f.attributes, ['value']); if (required) throw unsupported(); return { ...base, type: 'markdown', value: text(a.value, 16384, true) }; }
  const allowed = f.type === 'input' || f.type === 'textarea' ? ['label', 'description', 'placeholder', 'value', ...(presentation && f.type === 'textarea' ? ['render'] : [])] : f.type === 'dropdown' ? ['label', 'description', 'options', 'multiple', ...(presentation ? ['default'] : [])] : f.type === 'checkboxes' ? ['label', 'description', 'options'] : undefined;
  if (!allowed) throw unsupported(); const a = object(f.attributes, allowed), common = { ...base, label: label(a.label), description: text(a.description === undefined ? '' : a.description, 2048, true), required };
  if (f.type === 'input' || f.type === 'textarea') {
    let render: string | undefined;
    if (Object.hasOwn(a, 'render')) { render = text(a.render, 64); if (!/^[A-Za-z0-9][A-Za-z0-9_+.#-]*$/.test(render)) throw unsupported(); }
    return { ...common, type: f.type, placeholder: text(a.placeholder === undefined ? '' : a.placeholder, 2048, true), value: text(a.value === undefined ? '' : a.value, f.type === 'input' ? 8192 : 16384, f.type === 'textarea'), ...(render === undefined ? {} : { render }) };
  }
  if (!Array.isArray(a.options) || !a.options.length) throw bad(); if (a.options.length > 20) throw limit();
  if (f.type === 'dropdown') {
    const options = a.options.map(label); if (new Set(options).size !== options.length) throw bad();
    if (Object.hasOwn(a, 'default') && (!Number.isSafeInteger(a.default) || a.default < 0 || a.default >= options.length)) throw bad();
    return { ...common, type: 'dropdown', options, multiple: bool(a.multiple), ...(Object.hasOwn(a, 'default') ? { defaultIndex: a.default } : {}) };
  }
  const options = a.options.map(v => { const o = object(v, ['label', 'required']); return { label: label(o.label), required: bool(o.required) }; });
  if (new Set(options.map(o => o.label)).size !== options.length) throw bad(); return { ...common, type: 'checkboxes', options };
}
export async function issueForms(c: MetadataContext, presentation = false): Promise<IssueForms> {
  let proof!: IssueTemplatesProof; const catalog = await issueTemplates(c, value => { proof = value; });
  const forms: IssueForm[] = catalog.templates.flatMap((t, i) => {
    if (t.format === 'markdown') return [];
    const body = proof.rows[i].body; if (body.length > 30) throw limit(); if (!body.length) throw bad();
    const fields = body.map((raw: unknown) => projectIssueFormField(raw, presentation)); if (new Set(fields.map((f: IssueFormField) => f.id)).size !== fields.length) throw bad();
    const { format: _format, content: _content, ...metadata } = t; return [{ ...metadata, fields }];
  });
  const result: IssueForms = { forms, revision: proof.revision, complete: true, nonAtomic: true };
  if (Buffer.byteLength(JSON.stringify(result)) > 262144) throw limit(); return result;
}
// This is the portal's explicit Markdown format, not native renderer byte parity.
const escape = (v: string) => v.replace(/[\\`*_{}\[\]()<>#+.!|~&-]/g, '\\$&');
function render(form: IssueForm, answers: Record<string, unknown>) {
  const ids = new Set(form.fields.filter(f => f.type !== 'markdown').map(f => f.id));
  if (Object.keys(answers).some(k => !ids.has(k))) throw metadataInvalid();
  const sections: string[] = [];
  for (const f of form.fields) {
    if (f.type === 'markdown') { if (f.includeInBody && f.value.trim()) sections.push(f.value); continue; }
    const value = Object.hasOwn(answers, f.id) ? answers[f.id] : undefined; let content: string;
    if (f.type === 'input' || f.type === 'textarea') {
      const answer = value === undefined ? '' : text(value, f.type === 'input' ? 8192 : 16384, f.type === 'textarea', metadataInvalid);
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
        if (!f.multiple && indices.length > 1) throw metadataInvalid(); content = f.options.filter((_, i) => indices.includes(i)).map(escape).join(', ');
      } else {
        if (f.options.some((o, i) => o.required && !indices.includes(i))) throw metadataInvalid();
        content = f.options.map((o, i) => `- [${indices.includes(i) ? 'x' : ' '}] ${escape(o.label)}`).join('\n');
      }
    }
    if (f.includeInBody && content) sections.push(`### ${escape(f.label)}\n\n${content}`);
  }
  const body = sections.join('\n\n'); if (Buffer.byteLength(body) > 32768) throw limit(); return body;
}
export async function previewIssueForm(c: MetadataContext, raw: unknown, presentation = false): Promise<IssueFormPreview> {
  const input = metadataInput(raw, ['fileName', 'expectedRevision', 'title', 'answers']);
  if (typeof input.fileName !== 'string' || typeof input.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRevision)) throw metadataInvalid();
  const title = text(input.title, 256, false, metadataInvalid).trim(); if (!title) throw metadataInvalid();
  if (!input.answers || typeof input.answers !== 'object' || Array.isArray(input.answers)) throw metadataInvalid();
  const answers = input.answers as Record<string, unknown>;
  const first = await issueForms(c, presentation); if (first.revision !== input.expectedRevision) throw changed();
  const form = first.forms.find(f => f.fileName === input.fileName); if (!form) throw missing();
  const body = render(form, answers), last = await issueForms(c, presentation); if (last.revision !== first.revision) throw changed();
  return { fileName: form.fileName, title, body, revision: last.revision, nonAtomic: true };
}
