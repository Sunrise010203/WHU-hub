import type { TemplateIssueSubmission } from '../shared/issue-templates';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataBad, metadataNumber } from './issue-metadata';
import { requireManagementGrant } from './management-auth';

function actor(i: Identity) { requireManagementGrant(i, 'write:user'); return JSON.stringify([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }
function json(bytes: Uint8Array): any {
  const buffer = Buffer.from(bytes), text = buffer.toString('utf8'); if (!Buffer.from(text).equals(buffer)) throw metadataBad();
  try { return JSON.parse(text); } catch { throw metadataBad(); }
}
// Two explicit template entry points share the same native creation/uncertainty boundary.
export async function createTemplateIssue(c: MetadataContext, previewer: () => Promise<{ title: string; body: string; revision: string }>, observe: () => Promise<{ revision: string }>, kind: 'form' | 'markdown'): Promise<TemplateIssueSubmission> {
  const initial = await c.refresh(), key = actor(initial.identity), branch = initial.repo.defaultBranch;
  const access = async () => {
    const { identity, repo } = await c.refresh();
    if (actor(identity) !== key || actor(c.identity) !== key) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
    if (repo.archived === true) throw new PortalError(409, 'REPO_ARCHIVED', '归档项目不允许创建Issue。'); if (repo.archived !== false) throw metadataBad();
    if (repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目未开启Issue单元。'); if (repo.issuesEnabled !== true) throw metadataBad();
    if (repo.defaultBranch !== branch) throw new PortalError(409, kind === 'form' ? 'ISSUE_FORMS_CHANGED' : 'ISSUE_MARKDOWN_CHANGED', '表单或默认分支已变化，请重新读取后填写。');
  };
  await access();
  const preview = await previewer();
  if (Buffer.byteLength(preview.title) > 200) throw new PortalError(413, kind === 'form' ? 'ISSUE_FORM_SUBMIT_LIMIT' : 'ISSUE_MARKDOWN_LIMIT', '提交标题超过200字节限制。');
  await access();
  const parse = (r: any) => {
    if (!r || typeof r !== 'object' || Array.isArray(r) || r.title !== preview.title || r.body !== preview.body || r.state !== 'open' || r.pull_request !== null || r.is_locked !== false || r.user?.id !== c.identity.user.id || r.user?.login !== c.identity.user.login) throw metadataBad();
    if (r.repository?.id !== c.id || typeof r.repository.owner !== 'string' || typeof r.repository.name !== 'string' || !c.root.endsWith('/' + encodeURIComponent(r.repository.owner) + '/' + encodeURIComponent(r.repository.name))) throw metadataBad();
    if (!Array.isArray(r.labels) || r.labels.length || r.assignee !== null || r.milestone !== null || r.ref !== '' || !Array.isArray(r.assets) || r.assets.length) throw metadataBad();
    for (const rows of [r.assignees, r.projects]) if (rows !== null && (!Array.isArray(rows) || rows.length)) throw metadataBad();
    return { id: metadataNumber(r.id), number: metadataNumber(r.number), title: preview.title, body: preview.body, state: 'open' as const };
  };
  try {
    const response = await c.adapter.request<Uint8Array>(c.root + '/issues', c.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: preview.title, body: preview.body }) }, 'bytes');
    if (response.status !== 201) throw metadataBad(); const issue = parse(json(response.data));
    for (let n = 0; n < 2; n++) { await access(); const r = await c.adapter.request<Uint8Array>(c.root + '/issues/' + issue.number, c.identity, {}, 'bytes'); if (r.status !== 200 || JSON.stringify(parse(json(r.data))) !== JSON.stringify(issue)) throw metadataBad(); }
    const final = await observe(); if (final.revision !== preview.revision) throw new PortalError(409, kind === 'form' ? 'ISSUE_FORMS_CHANGED' : 'ISSUE_MARKDOWN_CHANGED', '表单已变化。');
    await access(); c.recordWrite(kind === 'form' ? 'issue_forms.submitted' : 'issue_markdown.submitted', `${issue.id}:${issue.number}:non-atomic`); return { issue, nonAtomic: true };
  } catch { throw new PortalError(503, kind === 'form' ? 'ISSUE_FORM_SUBMIT_UNCERTAIN' : 'ISSUE_MARKDOWN_SUBMIT_UNCERTAIN', 'Issue可能已创建，请在仍获授权时只读核对，不要自动重试、按同名认领或删除补偿。'); }
}
