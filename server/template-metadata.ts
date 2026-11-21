import { createHash } from 'node:crypto';
import type { TemplateIssueMetadata, TemplateMetadataPreview, TemplateMetadataSubmission } from '../shared/template-metadata';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataBad, metadataInput, metadataInvalid, metadataLimit, metadataNumber, metadataUsers } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { parseLabel } from './issue-labels';
import { exclusiveLabelScope } from './issue-advanced-labels';
import { newName } from './refs';
import { issueTemplates, type IssueTemplatesProof } from './issue-templates';
import { previewIssueForm } from './issue-forms';
import { previewMarkdownIssueTemplate } from './markdown-issue-apply';

const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const actor = (i: Identity) => { requireManagementGrant(i, 'write:user'); return digest([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); };
const changed = () => new PortalError(409, 'ISSUE_TEMPLATE_METADATA_CHANGED', '模板内容、元数据或授权已变化，请重新预览并明确确认。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_TEMPLATE_METADATA', '模板元数据无法完整应用，请核对标签、可分派账号及分支；没有部分应用。');
function text(v: unknown, max: number, multiline = false) {
  if (typeof v !== 'string' || Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw metadataBad(); if (Buffer.byteLength(v) > max) throw metadataLimit(); return v;
}
function labelRows(raw: unknown) {
  if (!Array.isArray(raw)) throw metadataBad(); if (raw.length > 100) throw metadataLimit();
  const rows = raw.map(r => { if (!r || typeof r !== 'object' || Array.isArray(r)) throw metadataBad(); const l = parseLabel(r); text(l.name, 1024); text(l.description, 16384, true); return l; });
  if (new Set(rows.map(l => l.id)).size !== rows.length) throw metadataBad(); return rows;
}
function userRows(raw: unknown) {
  const users = metadataUsers(raw, 100).map(({ id, login }) => ({ id, login }));
  if (new Set(users.map(u => u.login.toLowerCase())).size !== users.length) throw metadataBad(); return users;
}
function input(raw: unknown, submit = false) {
  const v = metadataInput(raw, ['format', 'fileName', 'templateRevision', 'title', 'body', 'answers', ...(submit ? ['expectedRevision', 'confirm', 'nonAtomic'] : [])]);
  if (v.format !== 'form' && v.format !== 'markdown' || typeof v.fileName !== 'string' || typeof v.templateRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.templateRevision) || (v.format === 'form' ? Object.hasOwn(v, 'body') : Object.hasOwn(v, 'answers'))) throw metadataInvalid();
  if (submit && (typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true)) throw metadataInvalid();
  return v;
}
class TemplateMetadataContext {
  private readonly key: string;
  constructor(readonly c: MetadataContext, private readonly presentation: boolean) { this.key = actor(c.identity); }
  private async access() {
    const result = await this.c.refresh(true);
    if (actor(result.identity) !== this.key || actor(this.c.identity) !== this.key) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
    if (result.repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目未开启Issue单元。'); if (result.repo.issuesEnabled !== true) throw metadataBad(); return result;
  }
  private async read(suffix: string) {
    await this.access(); const r = await this.c.adapter.request<Uint8Array>(this.c.root + suffix, this.c.identity, {}, 'bytes'); if (r.status !== 200 || !(r.data instanceof Uint8Array)) throw metadataBad();
    const b = Buffer.from(r.data), value = b.toString('utf8'); if (!Buffer.from(value).equals(b)) throw metadataBad();
    let data: any; try { data = JSON.parse(value); } catch { throw metadataBad(); } return { data, headers: r.headers };
  }
  private async labels() {
    const rows: ReturnType<typeof labelRows> = []; let total: number | undefined;
    for (let page = 1; page <= 6; page++) {
      const r = await this.read(`/labels?page=${page}&limit=20`), count = r.headers.get('x-total-count'); if (count === null || !/^(0|[1-9]\d*)$/.test(count) || !Number.isSafeInteger(Number(count))) throw metadataBad();
      if (Number(count) > 100) throw metadataLimit(); if (total !== undefined && total !== Number(count)) throw changed(); total = Number(count);
      const batch = labelRows(r.data); rows.push(...batch); if (rows.length > 100) throw metadataLimit(); if (rows.length > total || new Set(rows.map(l => l.id)).size !== rows.length) throw metadataBad();
      if (!batch.length) { if (rows.length !== total) throw metadataBad(); return rows.sort((a, b) => a.id - b.id); }
    }
    throw metadataLimit();
  }
  private async observe(v: Record<string, unknown>) {
    await this.access(); let proof!: IssueTemplatesProof; const catalog = await issueTemplates(this.c, p => { proof = p; });
    if (proof.revision !== v.templateRevision) throw changed(); const i = catalog.templates.findIndex(t => t.fileName === v.fileName && t.format === v.format); if (i < 0) throw new PortalError(404, 'ISSUE_TEMPLATE_NOT_FOUND', '当前项目没有此模板。');
    const template = catalog.templates[i], raw = proof.rows[i], names = raw.assignees === null ? [] : raw.assignees;
    if (!Array.isArray(names) || names.some(n => typeof n !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(n))) throw unsupported(); if (names.length > 50) throw metadataLimit();
    if (new Set(names.map((n: string) => n.toLowerCase())).size !== names.length || new Set(template.labels).size !== template.labels.length) throw unsupported();
    const labels = template.labels.length ? await this.labels() : [], users = names.length ? userRows((await this.read('/assignees')).data).sort((a, b) => a.id - b.id) : [];
    const selected = template.labels.map(name => { const matches = labels.filter(l => l.name === name); if (matches.length !== 1 || matches[0].archived) throw unsupported(); return matches[0]; });
    const scopes = selected.map(exclusiveLabelScope).filter(Boolean); if (new Set(scopes).size !== scopes.length) throw unsupported();
    const metadata: TemplateIssueMetadata = { labels: selected.map(({ id, name }) => ({ id, name })), assignees: names.map((name: string) => { const u = users.find(u => u.login.toLowerCase() === name.toLowerCase()); if (!u) throw unsupported(); return u; }), ref: null };
    if (template.ref !== '' && template.ref !== 'refs/heads/') {
      if (!template.ref.startsWith('refs/heads/')) throw unsupported(); const name = template.ref.slice(11); try { if (newName(name) !== name) throw unsupported(); } catch { throw unsupported(); }
      const b = (await this.read('/branches/' + encodeURIComponent(name))).data;
      if (!b || typeof b !== 'object' || Array.isArray(b) || b.name !== name || typeof b.commit?.id !== 'string' || !/^[a-f0-9]{40}$/.test(b.commit.id) || /^0+$/.test(b.commit.id)) throw metadataBad(); metadata.ref = { name: template.ref, commitSha: b.commit.id };
    }
    await this.access(); return { metadata, labels, users, templateRevision: proof.revision };
  }
  async preview(raw: unknown): Promise<TemplateMetadataPreview> {
    const v = input(raw); await this.access();
    const base = { fileName: v.fileName, expectedRevision: v.templateRevision, title: v.title }, content = v.format === 'form' ? await previewIssueForm(this.c, { ...base, answers: v.answers }, this.presentation) : await previewMarkdownIssueTemplate(this.c, { ...base, body: v.body });
    if (Buffer.byteLength(content.title) > 200) throw new PortalError(413, 'ISSUE_TEMPLATE_METADATA_LIMIT', '提交标题超过200字节限制。');
    const a = await this.observe(v), b = await this.observe(v); await this.access(); if (JSON.stringify(a) !== JSON.stringify(b)) throw changed();
    const result: TemplateMetadataPreview = { format: v.format as 'form' | 'markdown', fileName: content.fileName, title: content.title, body: content.body, templateRevision: v.templateRevision as string, metadata: b.metadata, revision: digest([this.key, this.c.id, this.c.root, content.title, content.body, a]), nonAtomic: true };
    if (Buffer.byteLength(JSON.stringify(result)) > 262144) throw metadataLimit(); return result;
  }
  async submit(raw: unknown): Promise<TemplateMetadataSubmission> {
    const v = input(raw, true), { expectedRevision, confirm: _confirm, nonAtomic: _nonAtomic, ...previewInput } = v, p = await this.preview(previewInput);
    if (p.revision !== expectedRevision) throw changed(); await this.access();
    const parse = (r: any): TemplateMetadataSubmission['issue'] => {
      if (!r || typeof r !== 'object' || Array.isArray(r) || r.title !== p.title || r.body !== p.body || r.state !== 'open' || r.pull_request !== null || r.is_locked !== false || r.user?.id !== this.c.identity.user.id || r.user?.login !== this.c.identity.user.login || r.repository?.id !== this.c.id || typeof r.repository.owner !== 'string' || typeof r.repository.name !== 'string' || !this.c.root.endsWith('/' + encodeURIComponent(r.repository.owner) + '/' + encodeURIComponent(r.repository.name))) throw metadataBad();
      const labels = labelRows(r.labels).map(({ id, name }) => ({ id, name })).sort((a, b) => a.id - b.id), users = userRows(r.assignees === null ? [] : r.assignees).sort((a, b) => a.id - b.id);
      if (JSON.stringify(labels) !== JSON.stringify([...p.metadata.labels].sort((a, b) => a.id - b.id)) || JSON.stringify(users) !== JSON.stringify([...p.metadata.assignees].sort((a, b) => a.id - b.id)) || r.ref !== (p.metadata.ref?.name || '') || (r.assignee !== null && !users.some(u => u.id === r.assignee?.id)) || r.milestone !== null || !Array.isArray(r.assets) || r.assets.length || (r.projects !== null && (!Array.isArray(r.projects) || r.projects.length))) throw metadataBad();
      return { id: metadataNumber(r.id), number: metadataNumber(r.number), title: p.title, body: p.body, state: 'open', labels: p.metadata.labels, assignees: p.metadata.assignees, ref: p.metadata.ref?.name || '' };
    };
    try {
      const r = await this.c.adapter.request<Uint8Array>(this.c.root + '/issues', this.c.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: p.title, body: p.body, labels: p.metadata.labels.map(l => l.id), assignees: p.metadata.assignees.map(u => u.login), ref: p.metadata.ref?.name || '' }) }, 'bytes');
      const json = (raw: unknown) => { if (!(raw instanceof Uint8Array)) throw metadataBad(); const b = Buffer.from(raw), s = b.toString('utf8'); if (!Buffer.from(s).equals(b)) throw metadataBad(); try { return JSON.parse(s); } catch { throw metadataBad(); } };
      if (r.status !== 201) throw metadataBad(); const issue = parse(json(r.data));
      for (let n = 0; n < 2; n++) { const r = await this.read('/issues/' + issue.number); if (JSON.stringify(parse(r.data)) !== JSON.stringify(issue)) throw metadataBad(); }
      if ((await this.preview(previewInput)).revision !== p.revision) throw changed(); await this.access();
      this.c.recordWrite('issue_template_metadata.submitted', `${issue.id}:${issue.number}:non-atomic`); return { issue, nonAtomic: true };
    } catch { throw new PortalError(503, 'ISSUE_TEMPLATE_METADATA_UNCERTAIN', 'Issue可能已创建且元数据可能不完整，请在仍获授权时只读核对；不要自动重试、按同名认领或补写/删除补偿。'); }
  }
}
export const previewTemplateMetadata = (c: MetadataContext, raw: unknown, presentation = false) => new TemplateMetadataContext(c, presentation).preview(raw);
export const submitTemplateMetadata = (c: MetadataContext, raw: unknown, presentation = false) => new TemplateMetadataContext(c, presentation).submit(raw);
