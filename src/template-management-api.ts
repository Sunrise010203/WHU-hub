import type { TemplateChange, TemplateManagementPreview, TemplateManagementResult } from '../shared/issue-template-management';
import type { IssueTemplateSources } from '../shared/issue-template-sources';
import { API, post, request } from './api';
import { validIssueFormField } from './issue-template-ui-api';

const utf8 = new TextEncoder();
const sha = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value) && !/^0+$/.test(value);
const revision = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const text = (value: unknown, max: number): value is string => typeof value === 'string' && utf8.encode(value).length <= max;
const required = (value: unknown, max: number): value is string => text(value, max) && !!value.trim();
const unique = (items: string[]) => new Set(items).size === items.length;
const strings = (items: unknown, max: number, length: number): items is string[] => Array.isArray(items) && items.length <= max && items.every(item => required(item, length));
const root = (repoId: number) => '/repos/' + repoId;
export const managementPath = (repoId: number) => root(repoId) + '/issue-template-management';

const directories = ['ISSUE_TEMPLATE', 'issue_template', '.gitea/ISSUE_TEMPLATE', '.gitea/issue_template', '.github/ISSUE_TEMPLATE', '.github/issue_template', '.gitlab/ISSUE_TEMPLATE', '.gitlab/issue_template'];
const configPaths = directories.filter(directory => /^\.(gitea|github)\//.test(directory)).flatMap(directory => [directory + '/config.yaml', directory + '/config.yml']);
export function canManageTemplatePath(path: string) {
  const last = path.lastIndexOf('/'), name = path.slice(last + 1);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\.(md|yaml|yml)$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(name)) return false;
  return directories.includes(path.slice(0, last)) || /^(?:(?:\.gitea|\.github)\/)?(?:ISSUE_TEMPLATE|issue_template)\.(?:md|yml|yaml)$/.test(path);
}

function validPath(path: unknown): path is string {
  return required(path, 1024) && !/[\x00-\x1f\x7f-\x9f\\]/.test(path) && path.split('/').every(part => part && part !== '.' && part !== '..');
}

type SnapshotFile = IssueTemplateSources['files'][number];
export async function readTemplateSources(repoId: number, signal?: AbortSignal) {
  const data = await request<IssueTemplateSources>(API + root(repoId) + '/issue-template-sources', signal, { cache: 'no-store' });
  const validFile = (file: SnapshotFile) => file && validPath(file.path) && sha(file.sha) &&
    text(file.source, 32768) && utf8.encode(file.source).length === file.size && typeof file.nativeListed === 'boolean';
  if (data?.complete !== true || data.nonAtomic !== true || data.scope !== 'candidate-directories-and-legacy' ||
    !required(data.defaultBranch, 1024) || !sha(data.commitSha) || !sha(data.treeSha) || !revision(data.revision) ||
    !Array.isArray(data.files) || data.files.length > 50 || !data.files.every(validFile) ||
    data.files.reduce((total, file) => total + file.size, 0) > 262144 || !unique(data.files.map(file => file.path)) ||
    ![data.configCandidates, data.legacyCandidates].every(list => Array.isArray(list) && unique(list) && list.every(path => data.files.some(file => file.path === path)))) {
    throw Error('代码服务返回的模板源快照不完整，请重新读取。');
  }
  return data;
}

function validResult(result: TemplateManagementResult) {
  if (!result) return false;
  if (result.kind === 'config') {
    const config = result.config;
    return (result.selectedPath === null || validPath(result.selectedPath)) && typeof result.editedSourceSelected === 'boolean' &&
      config && typeof config.blankIssuesEnabled === 'boolean' && Array.isArray(config.contactLinks) && config.contactLinks.length <= 20 &&
      config.contactLinks.every(link => link && required(link.name, 256) && text(link.about, 2048) && required(link.url, 2048));
  }
  if (result.kind !== 'template') return false;
  const template = result.template;
  return template === null || (template && required(template.name, 256) && text(template.about, 2048) && text(template.title, 256) &&
    strings(template.labels, 100, 100) && strings(template.assignees, 50, 100) && text(template.ref, 512) &&
    (template.format === 'markdown' && text(template.content, 32768) || template.format === 'form' && template.content === null &&
      Array.isArray(template.fields) && template.fields.length >= 1 && template.fields.length <= 30 && template.fields.every(validIssueFormField)));
}

export async function previewTemplateChange(repoId: number, csrf: string, baseline: IssueTemplateSources, change: TemplateChange) {
  const data = await post<TemplateManagementPreview>(API + managementPath(repoId) + '/preview', csrf, { baseRevision: baseline.revision, change });
  if (data?.nonAtomic !== true || data.historyRetained !== true || data.branch !== baseline.defaultBranch || data.baseSha !== baseline.commitSha ||
    data.baseRevision !== baseline.revision || !revision(data.revision) || data.change?.operation !== change.operation ||
    data.change.path !== change.path || ('source' in data.change ? data.change.source : undefined) !== ('source' in change ? change.source : undefined) ||
    !validResult(data.result) || (data.result.kind === 'config') !== configPaths.includes(change.path) ||
    (data.result.kind === 'template' && (data.result.template === null) !== (change.operation === 'delete')) ||
    (data.selection && (typeof data.selection.editedSourceIsLegacyDefault !== 'boolean' ||
      data.selection.legacyDefaultFileName !== null && !validPath(data.selection.legacyDefaultFileName)))) {
    throw Error('服务返回的模板预览与候选修改或基线不一致。');
  }
  return data;
}

export type TemplateManagementReceipt = Omit<TemplateManagementPreview, 'revision' | 'baseRevision' | 'change' | 'selection'> & {
  commitSha: string;
  sourceRevision: string;
  change: { operation: TemplateChange['operation']; path: string };
};

export function matchesTemplateReceipt(value: TemplateManagementReceipt, preview: TemplateManagementPreview) {
  return value?.historyRetained === true && value.nonAtomic === true && sha(value.commitSha) && value.commitSha !== preview.baseSha &&
    value.baseSha === preview.baseSha && value.branch === preview.branch && revision(value.sourceRevision) &&
    value.change?.operation === preview.change.operation && value.change.path === preview.change.path &&
    validResult(value.result) && JSON.stringify(value.result) === JSON.stringify(preview.result);
}

export async function templateBlobSha(source: string) {
  const bytes = utf8.encode(source);
  const header = utf8.encode('blob ' + bytes.length + '\0');
  const object = new Uint8Array(header.length + bytes.length);
  object.set(header);
  object.set(bytes, header.length);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', object)), byte => byte.toString(16).padStart(2, '0')).join('');
}
