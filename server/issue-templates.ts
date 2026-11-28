import { createHash } from 'node:crypto';
import type { IssueTemplate, IssueTemplates, IssueTemplateSelectionResult } from '../shared/issue-templates';
import { PortalError, validPath, type Identity } from './domain';
import { MetadataContext } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { crlfMarkdownTemplate } from './template-crlf';
import { projectedTemplateCatalog } from './issue-template-projection';

const bad = () => new PortalError(502, 'INVALID_ISSUE_TEMPLATES', '代码服务未返回完整有效的Issue模板目录。');
const limit = () => new PortalError(413, 'ISSUE_TEMPLATES_LIMIT', '模板目录超过门户容量限制，不会返回截断结果。');
const changed = () => new PortalError(409, 'ISSUE_TEMPLATES_CHANGED', '模板、项目或默认分支已变化，请重新读取。');
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
// Gitea encodes attribute maps in varying key order; array/field order is significant.
const canonical = (v: any): any => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
export interface IssueTemplatesProof { rows: any[]; revision: string }
function actor(i: Identity) { requireManagementGrant(i, 'write:user'); return digest([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }
function text(v: unknown, max: number, multiline = false) {
  if (typeof v !== 'string') throw bad(); if (Buffer.byteLength(v) > max) throw limit();
  if (Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw bad(); return v;
}
export function projectIssueTemplate(raw: any): IssueTemplate {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad();
  const fileName = text(raw.file_name, 1024), name = text(raw.name, 256), about = text(raw.about, 2048, true), title = text(raw.title, 1024), ref = text(raw.ref, 512);
  if (!name.trim() || fileName.includes('\\') || fileName.split('/').some(p => !p || p === '.' || p === '..')) throw bad();
  const labels = raw.labels === null ? [] : raw.labels;
  if (!Array.isArray(labels)) throw bad(); if (labels.length > 100) throw limit();
  const hints = labels.map(v => { const value = text(v, 100); if (!value) throw bad(); return value; });
  const common = { fileName, name, about, title, labels: hints, ref };
  if (/\.md$/i.test(fileName)) { if (raw.body !== null) throw bad(); return { ...common, format: 'markdown', content: text(raw.content, 32768, true) }; }
  if (/\.ya?ml$/i.test(fileName)) { if (!Array.isArray(raw.body) || raw.content !== '') throw bad(); return { ...common, format: 'form', content: null }; }
  throw new PortalError(422, 'UNSUPPORTED_ISSUE_TEMPLATE', '本接口仅投影原生Markdown模板及表单摘要，不会忽略未知格式。');
}
export async function issueTemplates(c: MetadataContext, full?: (proof: IssueTemplatesProof) => void): Promise<IssueTemplates> {
  const initial = await c.refresh(), identityKey = actor(initial.identity), branch = initial.repo.defaultBranch;
  if (actor(c.identity) !== identityKey) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
  const access = async () => {
    const { identity, repo } = await c.refresh();
    if (actor(identity) !== identityKey || actor(c.identity) !== identityKey) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
    if (repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目未开启Issue单元。');
    if (repo.issuesEnabled !== true || typeof repo.archived !== 'boolean' || !text(repo.defaultBranch, 255)) throw bad();
    if (repo.defaultBranch !== branch) throw changed();
  };
  const observe = async () => {
    await access();
    const projection = c.templateProjection ? await projectedTemplateCatalog(c) : undefined;
    let raw: unknown;
    if (projection) raw = projection.rows;
    else {
      const response = await c.adapter.request<Uint8Array>(c.root + '/issue_templates', c.identity, {}, 'bytes');
      if (response.status !== 200) throw bad();
      const bytes = Buffer.from(response.data), body = bytes.toString('utf8'); if (!Buffer.from(body).equals(bytes)) throw bad();
      try { raw = JSON.parse(body); } catch { throw bad(); }
    }
    // This exact native200/null means an available empty catalog;404/403 never reach here.
    if (raw === null) return { rows: [], raw: [], effective: [], sources: [], projection: undefined };
    if (!Array.isArray(raw)) throw bad(); if (raw.length > 50) throw limit();
    const effective: any[] = [], sources: Array<{ fileName: string; sha: string }> = [];
    for (const row of raw) {
      const native = projectIssueTemplate(row);
      // New legacy entries follow the native fallback exactly; the historical
      // CRLF repair below belongs only to the pre-existing directory consumer.
      if (native.format !== 'markdown' || !native.content.startsWith('---\r\n') || projection?.selection.diagnostics.some(d => d.legacy && d.fileName === native.fileName)) { effective.push(row); continue; }
      // A parsed LF template can itself contain a CRLF header example. Only the
      // complete repository source, not a fallback-looking name/about, proves repair.
      await access();
      const response = await c.adapter.request<Uint8Array>(c.root + '/contents/' + native.fileName.split('/').map(encodeURIComponent).join('/') + '?ref=' + encodeURIComponent(branch), c.identity, {}, 'bytes');
      await access();
      const wire = Buffer.from(response.data), json = wire.toString('utf8'); let file: any;
      if (wire.length > 131072) throw limit(); if (!Buffer.from(json).equals(wire)) throw bad();
      try { file = JSON.parse(json); } catch { throw bad(); }
      if (response.status !== 200 || !file || file.type !== 'file' || file.path !== native.fileName || file.encoding !== 'base64' || typeof file.content !== 'string' || typeof file.sha !== 'string' || !/^[a-f0-9]{40}$/.test(file.sha) || !Number.isSafeInteger(file.size) || file.size < 0) throw bad();
      const bytes = Buffer.from(file.content, 'base64'), source = bytes.toString('utf8');
      if (bytes.length !== file.size || bytes.toString('base64') !== file.content || !Buffer.from(source).equals(bytes) || createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') !== file.sha) throw bad();
      sources.push({ fileName: native.fileName, sha: file.sha });
      if (source === native.content) effective.push(crlfMarkdownTemplate(row));
      else if (source.startsWith('---\n') && source.endsWith(native.content)) effective.push(row);
      else throw changed();
    }
    const rows = effective.map(projectIssueTemplate);
    if (new Set(rows.map(r => r.fileName)).size !== rows.length) throw bad();
    if (Buffer.byteLength(JSON.stringify(rows)) > 262144) throw limit(); return { rows, raw, effective, sources, projection };
  };
  const a = await observe(), b = await observe(); await access();
  if (digest(canonical(a.projection ?? null)) !== digest(canonical(b.projection ?? null)) || digest(a.rows) !== digest(b.rows) || digest(a.sources) !== digest(b.sources) || (full && digest(canonical(a.raw)) !== digest(canonical(b.raw)))) throw changed();
  const repo = initial.repo;
  full?.({ rows: b.effective, revision: digest(canonical([identityKey, repo.id, repo.ownerId, c.root, repo.visibility, repo.archived, branch, b.raw, ...(b.sources.length ? [b.sources] : []), ...(b.projection ? [b.projection.sourceRevision, b.projection.selection] : [])])) });
  return { templates: b.rows, ...(b.projection ? { selection: b.projection.selection } : {}), complete: true, nonAtomic: true };
}

export async function selectIssueTemplate(c: MetadataContext, requested?: unknown): Promise<IssueTemplateSelectionResult> {
  if (!c.templateProjection) throw new PortalError(503, 'TEMPLATE_PROJECTION_DISABLED', '当前环境未开放完整模板选择。');
  if (requested !== undefined) { if (typeof requested !== 'string' || !requested || Buffer.byteLength(requested) > 1024) throw new PortalError(400, 'INVALID_TEMPLATE_SELECTION', '模板选择路径无效。'); validPath(requested, false); }
  let proof!: IssueTemplatesProof; const catalog = await issueTemplates(c, value => { proof = value; });
  const selected = catalog.templates.find(t => t.fileName === requested)?.fileName ?? catalog.selection!.defaultFileName;
  return { requestedFileName: requested === undefined ? null : requested as string, selectedFileName: selected, usedLegacyFallback: selected !== null && selected !== requested, revision: proof.revision, selection: catalog.selection!, complete: true, nonAtomic: true };
}
