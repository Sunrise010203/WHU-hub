import type { IssueForm, IssueFormField, IssueFormPreview, IssueForms } from '../shared/issue-forms';
import type { MarkdownIssuePreview, MarkdownIssueTemplates, TemplateIssueSubmission } from '../shared/issue-templates';
import type { TemplateIssueMetadata, TemplateMetadataPreview, TemplateMetadataSubmission } from '../shared/template-metadata';
import { API, ApiFailure, post, request } from './api';

export type TemplateAnswers = Record<string, string | number[]>;
type TemplateInput = { fileName: string; expectedRevision: string; title: string };
export type TemplateIssueInput =
  | { kind: 'markdown'; data: TemplateInput & { body: string } }
  | { kind: 'form'; data: TemplateInput & { answers: TemplateAnswers } };
export type TemplatePreview = (IssueFormPreview | MarkdownIssuePreview);
export type TemplateIssueCreation = { input: TemplateIssueInput; preview: TemplatePreview; metadataPreview?: TemplateMetadataPreview };
export type IssueCreationTemplate =
  | { kind: 'form'; value: IssueForm; revision: string }
  | { kind: 'markdown'; value: MarkdownIssueTemplates['templates'][number]; revision: string };

const bytes = (value: string) => new TextEncoder().encode(value).length;
const revision = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const string = (value: unknown, max = 32768): value is string => typeof value === 'string' && bytes(value) <= max;
const positive = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const bool = (value: unknown) => typeof value === 'boolean';
const unique = (values: unknown[]) => new Set(values).size === values.length;

export function validIssueFormField(f: IssueFormField) {
  if (!f || !string(f.id, 64) || !/^[\w-]+$/.test(f.id) || ['__proto__', 'constructor', 'prototype'].includes(f.id) || !bool(f.includeInBody) || (f.formVisible !== undefined && f.formVisible !== false)) return false;
  if (f.type === 'markdown') return string(f.value, 16384);
  if (!string(f.label, 256) || !f.label.trim() || !string(f.description, 2048) || !bool(f.required) || (f.required && f.formVisible === false)) return false;
  switch (f.type) {
    case 'input':
    case 'textarea': return string(f.value, 16384) && string(f.placeholder, 2048);
    case 'dropdown': return Array.isArray(f.options) && f.options.length >= 1 && f.options.length <= 20 && unique(f.options) &&
      f.options.every(option => string(option, 256) && !!option.trim()) && bool(f.multiple) &&
      (f.defaultIndex === undefined || (Number.isSafeInteger(f.defaultIndex) && f.defaultIndex >= 0 && f.defaultIndex < f.options.length));
    case 'checkboxes': return Array.isArray(f.options) && f.options.length >= 1 && f.options.length <= 20 &&
      f.options.every(option => option && string(option.label, 256) && !!option.label.trim() && bool(option.required) && (!option.required || option.formVisible !== false)) &&
      unique(f.options.map(option => option.label));
    default: return false;
  }
}

function validTemplate(value: { fileName: string; name: string; about: string; title: string }) {
  return value && string(value.fileName, 1024) && !!value.fileName && string(value.name, 256) && !!value.name.trim() && string(value.title, 1024) && string(value.about, 2048);
}

function confirm(condition: unknown): asserts condition {
  if (!condition) throw Error('代码服务返回的模板数据不完整，请重新读取。');
}

function path(repoId: number, kind: TemplateIssueInput['kind']) {
  return API + '/repos/' + repoId + (kind === 'form' ? '/issue-forms' : '/issue-markdown-templates');
}

const metadataPath = (repoId: number) => API + '/repos/' + repoId + '/issue-template-metadata';

function metadataInput({ kind, data }: TemplateIssueInput) {
  const { expectedRevision, ...contents } = data;
  return { ...contents, format: kind, templateRevision: expectedRevision };
}

function validMetadataRows<T extends { id: number }>(rows: T[], limit: number, name: (row: T) => string) {
  return Array.isArray(rows) && rows.length <= limit &&
    rows.every(row => row && positive(row.id) && string(name(row), 1024) && !!name(row).trim()) && unique(rows.map(row => row.id));
}

function validMetadata(metadata: TemplateIssueMetadata) {
  return metadata && validMetadataRows(metadata.labels, 100, item => item.name) && validMetadataRows(metadata.assignees, 50, item => item.login) &&
    (metadata.ref === null || (string(metadata.ref?.name, 1024) && /^refs\/heads\/.+/.test(metadata.ref.name) &&
      typeof metadata.ref.commitSha === 'string' && /^[a-f0-9]{40}$/.test(metadata.ref.commitSha) && !/^0+$/.test(metadata.ref.commitSha)));
}

export async function readIssueCreationTemplates(repoId: number, kind: TemplateIssueInput['kind'], signal: AbortSignal): Promise<IssueCreationTemplate[]> {
  if (kind === 'form') {
    const page = await request<IssueForms>(path(repoId, kind), signal, { cache: 'no-store' });
    confirm(page?.complete === true && revision(page.revision) && Array.isArray(page.forms));
    confirm(page.forms.every(value => validTemplate(value) && Array.isArray(value.fields) && value.fields.length >= 1 && value.fields.length <= 30 &&
      value.fields.every(validIssueFormField) && unique(value.fields.map(field => field.id))) && unique(page.forms.map(value => value.fileName)));
    return page.forms.map(value => ({ kind, value, revision: page.revision }));
  }
  const page = await request<MarkdownIssueTemplates>(path(repoId, kind), signal, { cache: 'no-store' });
  confirm(page?.complete === true && revision(page.revision) && Array.isArray(page.templates));
  confirm(page.templates.every(value => validTemplate(value) && value.format === 'markdown' && string(value.content)) && unique(page.templates.map(value => value.fileName)));
  return page.templates.map(value => ({ kind, value, revision: page.revision }));
}

export async function previewIssueCreation(repoId: number, csrf: string, input: TemplateIssueInput): Promise<TemplatePreview> {
  const preview = await post<TemplatePreview>(path(repoId, input.kind) + '/preview', csrf, input.data);
  confirm(preview?.nonAtomic === true && preview.fileName === input.data.fileName && preview.revision === input.data.expectedRevision &&
    preview.title === input.data.title.trim() && string(preview.body) && (input.kind === 'form' || preview.body === input.data.body));
  return preview;
}

export async function previewIssueCreationWithMetadata(repoId: number, csrf: string, input: TemplateIssueInput): Promise<TemplateIssueCreation> {
  const result = await post<TemplateMetadataPreview>(metadataPath(repoId) + '/preview', csrf, metadataInput(input));
  confirm(result?.nonAtomic === true && result.format === input.kind && result.fileName === input.data.fileName &&
    result.templateRevision === input.data.expectedRevision && revision(result.revision) && result.title === input.data.title.trim() &&
    string(result.body) && (input.kind === 'form' || result.body === input.data.body) && validMetadata(result.metadata));
  return { input, preview: result, metadataPreview: result };
}

function metadataMatches(issue: TemplateMetadataSubmission['issue'], expected: TemplateIssueMetadata) {
  return !!issue && validMetadataRows(issue.labels, 100, item => item.name) && validMetadataRows(issue.assignees, 50, item => item.login) &&
    issue.ref === (expected.ref?.name ?? '') && issue.labels.length === expected.labels.length && issue.assignees.length === expected.assignees.length &&
    expected.labels.every(label => issue.labels.some(item => item.id === label.id && item.name === label.name)) &&
    expected.assignees.every(account => issue.assignees.some(item => item.id === account.id && item.login === account.login));
}

export async function submitTemplatedIssue(repoId: number, csrf: string, { input, preview, metadataPreview }: TemplateIssueCreation) {
  const confirmation = { confirm: true, nonAtomic: true };
  let result: TemplateIssueSubmission;
  if (metadataPreview) {
    const submitted = await post<TemplateMetadataSubmission>(metadataPath(repoId) + '/submit', csrf,
      { ...metadataInput(input), expectedRevision: metadataPreview.revision, ...confirmation });
    if (!metadataMatches(submitted?.issue, metadataPreview.metadata)) throw Error('标签、负责人或分支的创建回执与预览不一致，请核对问题。');
    result = submitted;
  } else result = await post<TemplateIssueSubmission>(path(repoId, input.kind) + '/submit', csrf, { ...input.data, ...confirmation });
  const issue = result?.issue;
  if (result?.nonAtomic !== true || !positive(issue?.id) || !positive(issue?.number) || issue.state !== 'open' || issue.title !== preview.title || issue.body !== preview.body) {
    throw Error('创建回执与预览不一致，请核对问题列表。');
  }
  return issue.number;
}

export function templateFeatureOff(error: unknown) {
  return error instanceof ApiFailure && /^(ISSUE_(FORMS|FORM_SUBMIT|MARKDOWN_APPLY|TEMPLATE_METADATA|TEMPLATE_CONFIG)_DISABLED|UNSUPPORTED_(ISSUE_(FORMS|MARKDOWN_APPLY|TEMPLATE_CONFIG)|TEMPLATE_METADATA))$/.test(error.code ?? '');
}
