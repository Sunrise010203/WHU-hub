import { isAlias, parseDocument, visit } from 'yaml';
import type { TemplateCandidate } from '../shared/issue-template-management';
import { PortalError, validRef } from './domain';
import { projectIssueFormField } from './issue-forms';
import { projectIssueTemplateConfig } from './issue-template-config';
import { legacyIssueTemplatePaths } from './issue-template-sources';

export const templateDirectories = ['ISSUE_TEMPLATE', 'issue_template', '.gitea/ISSUE_TEMPLATE', '.gitea/issue_template', '.github/ISSUE_TEMPLATE', '.github/issue_template', '.gitlab/ISSUE_TEMPLATE', '.gitlab/issue_template'];
export const templateConfigPaths = ['.gitea/ISSUE_TEMPLATE', '.gitea/issue_template', '.github/ISSUE_TEMPLATE', '.github/issue_template'].flatMap(dir => [dir + '/config.yaml', dir + '/config.yml']);
const invalid = () => new PortalError(400, 'INVALID_TEMPLATE_MANAGEMENT', '模板管理参数、操作或源路径无效。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_TEMPLATE_CANDIDATE', '候选源必须使用完整已支持的模板或配置格式，不能含未知字段或YAML构造。');
const limit = () => new PortalError(413, 'TEMPLATE_CANDIDATE_LIMIT', '模板候选源或字段超过容量限制。');
export function templateManagementPath(v: unknown, legacy = false): string {
  if (legacy && typeof v === 'string' && legacyIssueTemplatePaths.includes(v)) return v;
  if (typeof v !== 'string') throw invalid(); const at = v.lastIndexOf('/'), dir = v.slice(0, at), name = v.slice(at + 1);
  if (!templateDirectories.includes(dir) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\.(?:md|yaml|yml)$/.test(name) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(name)) throw invalid(); return v;
}
function mapping(v: unknown, allowed: string[], required: string[] = []): Record<string, any> {
  if (!(v instanceof Map) || [...v.keys()].some(k => typeof k !== 'string' || !allowed.includes(k)) || required.some(k => !v.has(k))) throw unsupported(); return Object.fromEntries(v);
}
function yaml(source: string): unknown {
  try {
    const doc = parseDocument(source, { schema: 'core', uniqueKeys: true, prettyErrors: false, stringKeys: true });
    if (doc.errors.length || doc.warnings.length) throw unsupported();
    visit(doc, (_key, node) => { if (isAlias(node) || node && typeof node === 'object' && ((node as any).anchor || (node as any).tag)) throw unsupported(); });
    return doc.toJS({ mapAsMap: true, maxAliasCount: 0 });
  } catch { throw unsupported(); }
}
function text(v: unknown, max: number, multi = false, nonempty = false): string {
  if (typeof v !== 'string' || Buffer.from(v).toString('utf8') !== v || (multi ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v) || nonempty && !v.trim()) throw unsupported(); if (Buffer.byteLength(v) > max) throw limit(); return v;
}
const plain = (v: any): any => v instanceof Map ? Object.fromEntries([...v].map(([k, value]) => [k, plain(value)])) : Array.isArray(v) ? v.map(plain) : v;
export function validateTemplateCandidateSource(source: string) { text(source, 32768, true); }
export function parseTemplateCandidate(path: string, source: string, legacy = false): TemplateCandidate {
  templateManagementPath(path, legacy); text(source, 32768, true);
  try {
    if (templateConfigPaths.includes(path)) {
      const raw = mapping(yaml(source), ['blank_issues_enabled', 'contact_links']);
      const config = projectIssueTemplateConfig({ blank_issues_enabled: true, contact_links: [], ...plain(new Map(Object.entries(raw))) });
      if (config.contactLinks.some(link => !link.about.trim())) throw unsupported(); return { kind: 'config', config };
    }
    const markdown = path.endsWith('.md'); let header = source, content: string | null = null;
    if (markdown) {
      const open = /^---\r?\n/.exec(source); if (!open) throw unsupported(); const rest = source.slice(open[0].length), close = /(?:^|\r?\n)---(?:\r?\n|$)/.exec(rest); if (!close) throw unsupported();
      header = rest.slice(0, close.index); content = rest.slice(close.index + close[0].length);
    }
    const raw = mapping(yaml(header), ['name', 'about', 'description', 'title', 'labels', 'assignees', 'ref', ...(!markdown ? ['body'] : [])], ['name', ...(!markdown ? ['body'] : [])]);
    for (const key of ['about', 'description']) if (raw[key] !== undefined) text(raw[key], 2048, true);
    const about = raw.about === undefined || raw.about === '' ? raw.description : raw.about;
    const hints = (value: unknown, users = false): string[] => {
      const values = value === undefined ? [] : typeof value === 'string' ? value.split(',').map(s => s.trim()).filter(Boolean) : value;
      if (!Array.isArray(values)) throw unsupported(); if (values.length > (users ? 50 : 100)) throw limit();
      return values.map(v => { const s = text(v, 100, false, true); if (users && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(s)) throw unsupported(); return s; });
    };
    const ref = raw.ref === undefined ? '' : text(raw.ref, 255); if (ref) { try { validRef(ref); } catch { throw unsupported(); } if (ref.startsWith('refs/') && !/^refs\/(?:heads|tags)\/.+/.test(ref)) throw unsupported(); }
    const template: Extract<TemplateCandidate, { kind: 'template' }>['template'] = { format: markdown ? 'markdown' : 'form', name: text(raw.name, 256, false, true), about: text(about, 2048, true, true), title: raw.title === undefined ? '' : text(raw.title, 256), labels: hints(raw.labels), assignees: hints(raw.assignees, true), ref: ref.startsWith('refs/') ? ref : 'refs/heads/' + ref, content };
    if (!markdown) {
      if (!Array.isArray(raw.body) || !raw.body.length) throw unsupported(); if (raw.body.length > 30) throw limit();
      template.fields = raw.body.map((v, index) => {
        const f = mapping(v, ['type', 'id', 'attributes', 'validations', 'visible'], ['type', 'attributes']);
        return projectIssueFormField({ ...f, id: f.id === undefined || f.id === '' ? String(index) : f.id, attributes: plain(f.attributes), validations: f.validations === undefined ? null : plain(f.validations), visible: f.visible === undefined ? f.type === 'markdown' ? ['form'] : ['form', 'content'] : f.visible }, true);
      });
      if (new Set(template.fields.map(f => f.id)).size !== template.fields.length) throw unsupported();
    }
    return { kind: 'template', template };
  } catch (e) { if (e instanceof PortalError && e.status === 413) throw limit(); throw unsupported(); }
}
