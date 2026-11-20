import { createHash } from 'node:crypto';
import type { ManagedTemplate, TemplateCandidate, TemplateChange, TemplateManagementPreview, TemplateManagementResult } from '../shared/issue-template-management';
import type { IssueTemplateSources } from '../shared/issue-template-sources';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataInput } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { issueTemplateSources, legacyIssueTemplatePaths } from './issue-template-sources';
import { parseTemplateCandidate, templateConfigPaths, templateManagementPath, validateTemplateCandidateSource } from './issue-template-candidate';
import { templateWriteChanged, templateWriteUncertain, writeTemplateGit, type TemplateGitWriter } from './issue-template-git';
import { projectIssueFormField, validateIssueFormRules } from './issue-forms';
import { issueTemplateConfig } from './issue-template-config';
import { crlfMarkdownTemplate } from './template-crlf';
import { issueTemplates, projectIssueTemplate } from './issue-templates';
import { projectedTemplateCatalog, projectionRow, readTemplateProjection } from './issue-template-projection';

const invalid = () => new PortalError(400, 'INVALID_TEMPLATE_MANAGEMENT', '请提供完整候选修改、预览版本和明确确认。');
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const blobSha = (source: string) => createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');
function identityKey(i: Identity) { requireManagementGrant(i, 'write:user'); if (!i.accessToken) throw invalid(); return digest([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }
function changeInput(raw: unknown, projection = false): TemplateChange {
  const v = metadataInput(raw, ['operation', 'path', 'source']), path = templateManagementPath(v.path, projection);
  if (v.operation === 'delete') { if (Object.keys(v).length !== 2) throw invalid(); return { operation: 'delete', path }; }
  if (!['create', 'update'].includes(String(v.operation)) || Object.keys(v).length !== 3 || typeof v.source !== 'string') throw invalid();
  if (projection) validateTemplateCandidateSource(v.source); else parseTemplateCandidate(path, v.source); return { operation: v.operation as 'create' | 'update', path, source: v.source };
}
async function context(c: MetadataContext) {
  const initial = await c.refresh(true), key = identityKey(initial.identity), branch = initial.repo.defaultBranch;
  const fresh = async () => {
    const value = await c.refresh(true);
    if (identityKey(value.identity) !== key || identityKey(c.identity) !== key) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化。');
    if (value.repo.issuesEnabled !== true || value.repo.empty) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目当前不允许模板管理。');
    if (value.repo.defaultBranch !== branch) throw templateWriteChanged(); return value;
  };
  await fresh(); return { ...initial, fresh };
}
function managedNativeTemplate(raw: any): ManagedTemplate {
  const t = projectIssueTemplate(raw), users = raw.assignees === null ? [] : raw.assignees;
  if (!Array.isArray(users) || users.length > 50 || users.some(v => typeof v !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(v))) throw invalid();
  const template = { format: t.format, name: t.name, about: t.about, title: t.title, labels: t.labels, assignees: users, ref: t.ref, content: t.content };
  if (t.format === 'markdown') return { ...template, assignees: users };
  if (!raw.body.length || raw.body.length > 30) throw invalid();
  const fields = raw.body.map((f: unknown) => projectIssueFormField(f, true)); if (new Set(fields.map((f: any) => f.id)).size !== fields.length) throw invalid();
  return { ...template, assignees: users, fields };
}
async function nativeCandidate(c: MetadataContext, change: Exclude<TemplateChange, { operation: 'delete' }>): Promise<TemplateCandidate> {
  if (templateConfigPaths.includes(change.path)) return parseTemplateCandidate(change.path, change.source);
  // Keep the authored-source policy (no unknown keys/aliases/tags) for structured
  // candidates. Plain Markdown needs native generated metadata, not a JS parser.
  const strict = change.path.endsWith('.md') && !/^---\r?\n/.test(change.source) ? undefined : parseTemplateCandidate(change.path, change.source, true);
  const row = projectionRow(await readTemplateProjection(c, '/parse', { file_name: change.path, source: change.source }), change.path, '');
  if (row.status !== 'valid') throw new PortalError(422, 'UNSUPPORTED_TEMPLATE_CANDIDATE', '原生服务未接受完整候选模板。');
  const raw = !legacyIssueTemplatePaths.includes(change.path) && row.template.content === change.source ? crlfMarkdownTemplate(row.template) : row.template;
  const candidate: TemplateCandidate = { kind: 'template', template: managedNativeTemplate(raw) };
  if (strict && digest(strict) !== digest(candidate)) throw new PortalError(422, 'UNSUPPORTED_TEMPLATE_CANDIDATE', '候选源的原生语义与门户支持格式不一致。');
  return candidate;
}
function candidate(proof: IssueTemplateSources, change: TemplateChange, parsedCandidate?: TemplateCandidate) {
  const old = proof.files.find(f => f.path === change.path);
  if (change.operation === 'create' ? !!old : !old) throw templateWriteChanged();
  if (change.operation === 'update' && change.source === old!.source) throw new PortalError(422, 'NO_CHANGES', '候选源与当前源完全相同。');
  const dir = change.path.slice(0, change.path.lastIndexOf('/'));
  if (!legacyIssueTemplatePaths.includes(change.path) && proof.files.some(f => f.path !== change.path && f.path.slice(0, f.path.lastIndexOf('/')) === dir && f.path.toLowerCase() === change.path.toLowerCase())) throw new PortalError(422, 'TEMPLATE_PATH_ALIAS', '候选文件与既有文件大小写冲突。');
  const isConfig = templateConfigPaths.includes(change.path);
  const files = proof.files.filter(f => f.path !== change.path);
  let result: TemplateManagementResult;
  if (change.operation !== 'delete') files.push({ path: change.path, sha: blobSha(change.source), size: Buffer.byteLength(change.source), source: change.source, nativeListed: !isConfig && !legacyIssueTemplatePaths.includes(change.path) });
  files.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  if (files.length > 50 || files.reduce((n, f) => n + f.size, 0) > 262144) throw new PortalError(413, 'TEMPLATE_CANDIDATE_LIMIT', '候选完整源集合超过容量限制。');
  if (isConfig) {
    const selectedPath = templateConfigPaths.find(path => files.some(f => f.path === path)) ?? null;
    const selected = selectedPath ? parseTemplateCandidate(selectedPath, files.find(f => f.path === selectedPath)!.source) : null;
    if (selected && selected.kind !== 'config') throw invalid();
    result = { kind: 'config', selectedPath, editedSourceSelected: selectedPath === change.path, config: selected?.config ?? { blankIssuesEnabled: true, contactLinks: [] } };
  } else {
    const parsed = change.operation === 'delete' ? null : parsedCandidate ?? parseTemplateCandidate(change.path, change.source);
    if (parsed && parsed.kind !== 'template') throw invalid(); result = { kind: 'template', template: parsed?.template ?? null };
  }
  return { old, files, result };
}
async function plan(c: MetadataContext, input: { baseRevision: string; change: TemplateChange }) {
  const ctx = await context(c), proof = await issueTemplateSources(c); await ctx.fresh();
  if (proof.revision !== input.baseRevision) throw templateWriteChanged();
  const parsed = c.templateProjection && input.change.operation !== 'delete' ? await nativeCandidate(c, input.change) : undefined;
  await ctx.fresh();
  const next = candidate(proof, input.change, parsed);
  let selection: TemplateManagementPreview['selection'];
  if (c.templateProjection) {
    const current = await projectedTemplateCatalog(c); await ctx.fresh(); if (current.sourceRevision !== proof.revision) throw templateWriteChanged();
    const valid = new Set(current.selection.diagnostics.filter(d => d.legacy && d.status === 'valid').map(d => d.fileName));
    if (input.change.operation === 'delete') valid.delete(input.change.path); else if (legacyIssueTemplatePaths.includes(input.change.path)) valid.add(input.change.path);
    const legacyDefaultFileName = legacyIssueTemplatePaths.find(name => valid.has(name)) ?? null;
    selection = { legacyDefaultFileName, editedSourceIsLegacyDefault: legacyDefaultFileName === input.change.path };
  }
  if (next.result.kind === 'template' && next.result.template?.fields) { await validateIssueFormRules(next.result.template.fields); await ctx.fresh(); }
  const revision = digest(['issue-template-management', proof.revision, input.change, next.result, ...(selection ? [selection] : [])]);
  const preview: TemplateManagementPreview = { branch: proof.defaultBranch, baseSha: proof.commitSha, baseRevision: proof.revision, change: input.change, result: next.result, ...(selection ? { selection } : {}), revision, nonAtomic: true, historyRetained: true };
  return { ctx, proof, next, preview };
}
function input(raw: unknown, submit: boolean, projection = false) {
  const v = metadataInput(raw, ['baseRevision', 'change', ...(submit ? ['expectedRevision', 'confirm', 'nonAtomic'] : [])]);
  if (Object.keys(v).length !== (submit ? 5 : 2) || typeof v.baseRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.baseRevision) || submit && (v.confirm !== true || v.nonAtomic !== true || typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision))) throw invalid();
  return { baseRevision: v.baseRevision, change: changeInput(v.change, projection), expectedRevision: v.expectedRevision };
}
export async function previewTemplateManagement(c: MetadataContext, raw: unknown): Promise<TemplateManagementPreview> { return (await plan(c, input(raw, false, c.templateProjection))).preview; }
export async function submitTemplateManagement(c: MetadataContext, raw: unknown, config: { executable: string }, writer: TemplateGitWriter = writeTemplateGit) {
  const v = input(raw, true, c.templateProjection), p = await plan(c, v); if (v.expectedRevision !== p.preview.revision) throw templateWriteChanged();
  const detail = (commitSha: string) => JSON.stringify({ baseSha: p.proof.commitSha, commitSha, changeDigest: digest(v.change) });
  let applied = false, sha = p.proof.commitSha;
  try {
    const written = await writer(c.adapter, c.identity, p.ctx.repo, { branch: p.proof.defaultBranch, baseSha: p.proof.commitSha, treeSha: p.proof.treeSha, change: v.change, ...(c.templateProjection ? { nativeProjection: true as const } : {}), ...(p.next.old ? { oldSha: p.next.old.sha } : {}) }, async candidateSha => {
      const last = await plan(c, v); if (last.preview.revision !== p.preview.revision) throw templateWriteChanged(); await p.ctx.fresh(); sha = candidateSha; c.recordWrite('issue.template.manage.started', detail(candidateSha));
    }, config);
    applied = true; sha = written.commitSha;
    await p.ctx.fresh();
    const after = await issueTemplateSources(c, ({ rows, files }) => {
      if (c.templateProjection || p.next.result.kind !== 'template') return;
      const expected = p.next.result.template; let row = rows.find(r => r.file_name === v.change.path);
      if (expected === null) { if (row) throw templateWriteUncertain(); return; }
      if (!row) throw templateWriteUncertain();
      const file = files.find(f => f.path === v.change.path);
      // Repair only a proved complete CRLF source, never a header-looking body fragment.
      if (expected.format === 'markdown' && row.content === file?.source) row = crlfMarkdownTemplate(row);
      if (expected.format === 'markdown' ? row.body !== null : row.content !== '' || !Array.isArray(row.body)) throw templateWriteUncertain();
      const actual = { format: expected.format, name: row.name, about: row.about, title: row.title, labels: row.labels === null ? [] : row.labels, assignees: row.assignees === null ? [] : row.assignees, ref: row.ref, content: expected.format === 'markdown' ? row.content : null, ...(expected.format === 'form' ? { fields: row.body.map((f: unknown) => projectIssueFormField(f, true)) } : {}) };
      if (digest(actual) !== digest(expected)) throw templateWriteUncertain();
    });
    if (c.templateProjection) {
      const catalog = await issueTemplates(c, proof => {
        if (p.next.result.kind !== 'template') return;
        const row = proof.rows.find(r => r.file_name === v.change.path), expected = p.next.result.template;
        if (expected === null ? !!row : !row || digest(managedNativeTemplate(row)) !== digest(expected)) throw templateWriteUncertain();
      });
      if (catalog.selection!.defaultFileName !== p.preview.selection!.legacyDefaultFileName) throw templateWriteUncertain();
    }
    if (after.commitSha !== sha || after.treeSha !== written.treeSha || digest(after.files) !== digest(p.next.files)) throw templateWriteUncertain();
    const commit = await c.read('/git/commits/' + sha + '?stat=false&verification=false&files=false');
    if (commit?.sha !== sha || commit.commit?.tree?.sha !== written.treeSha || !Array.isArray(commit.parents) || commit.parents.length !== 1 || commit.parents[0]?.sha !== p.proof.commitSha) throw templateWriteUncertain();
    if (p.next.result.kind === 'config') {
      const actual = await issueTemplateConfig(c);
      if (digest({ blankIssuesEnabled: actual.blankIssuesEnabled, contactLinks: actual.contactLinks }) !== digest(p.next.result.config)) throw templateWriteUncertain();
    }
    await p.ctx.fresh();
    const head = await c.read('/branches/' + encodeURIComponent(p.proof.defaultBranch)); if (head?.name !== p.proof.defaultBranch || head.commit?.id !== sha) throw templateWriteUncertain();
    await p.ctx.fresh(); c.recordWrite('issue.template.manage.completed', detail(sha));
    return { commitSha: sha, baseSha: p.proof.commitSha, branch: p.proof.defaultBranch, change: { operation: v.change.operation, path: v.change.path }, result: p.next.result, sourceRevision: after.revision, nonAtomic: true as const, historyRetained: true as const };
  } catch (e) {
    if (applied || e instanceof PortalError && e.code === 'TEMPLATE_MANAGEMENT_UNCERTAIN') { try { c.recordWrite('issue.template.manage.uncertain', detail(sha)); } catch { /* Never retry or compensate an uncertain Git update. */ } throw templateWriteUncertain(); }
    throw e;
  }
}
