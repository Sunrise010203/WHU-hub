import { createHash } from 'node:crypto';
import type { IssueTemplateSelection } from '../shared/issue-templates';
import { PortalError } from './domain';
import { MetadataContext } from './issue-metadata';
import { issueTemplateSources, legacyIssueTemplatePaths } from './issue-template-sources';

const bad = () => new PortalError(502, 'INVALID_TEMPLATE_PROJECTION', '原生模板投影与完整来源证明不一致。');
const unavailable = () => new PortalError(503, 'TEMPLATE_PROJECTION_UNAVAILABLE', '当前代码服务不支持完整模板投影，不能退回不完整目录。');
const canonical = (v: any): any => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
export function projectionRow(raw: any, fileName: string, sha: string) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).sort().join(',') !== 'blob_sha,file_name,status,template' || raw.file_name !== fileName || raw.blob_sha !== sha || !['valid', 'invalid', 'ignored'].includes(raw.status)) throw bad();
  if (raw.status === 'valid' ? !raw.template || typeof raw.template !== 'object' || Array.isArray(raw.template) || raw.template.file_name !== fileName : raw.template !== null) throw bad();
  return raw as { file_name: string; blob_sha: string; status: 'valid' | 'invalid' | 'ignored'; template: any };
}
export async function readTemplateProjection(c: MetadataContext, suffix: '/projection' | '/parse', body: unknown) {
  await c.refresh();
  let response;
  try { response = await c.adapter.request<Uint8Array>(c.root + '/issue_templates' + suffix, c.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 'bytes'); }
  catch (e) { await c.refresh(); if (e instanceof PortalError && e.status === 404) throw unavailable(); throw e; }
  await c.refresh(); if (response.status !== 200) throw bad();
  const bytes = Buffer.from(response.data), value = bytes.toString('utf8');
  if (bytes.length > 300000) throw new PortalError(413, 'TEMPLATE_PROJECTION_LIMIT', '完整模板投影超过容量限制。');
  if (!Buffer.from(value).equals(bytes)) throw bad();
  try { return JSON.parse(value); } catch { throw bad(); }
}
export async function projectedTemplateCatalog(c: MetadataContext) {
  let listed: any[] = [];
  const source = await issueTemplateSources(c, proof => { listed = proof.rows; });
  const raw = await readTemplateProjection(c, '/projection', { default_branch: source.defaultBranch, commit_sha: source.commitSha, paths: source.files.map(f => f.path) });
  if (!raw || Object.keys(raw).sort().join(',') !== 'commit_sha,contract,default_branch,rows' || raw.contract !== 'template-projection-v1' || raw.default_branch !== source.defaultBranch || raw.commit_sha !== source.commitSha || !Array.isArray(raw.rows) || raw.rows.length !== source.files.length) throw bad();
  const rows = raw.rows.map((r: any, i: number) => projectionRow(r, source.files[i].path, source.files[i].sha));
  const diagnostics: IssueTemplateSelection['diagnostics'] = rows.map((r: ReturnType<typeof projectionRow>, i: number) => ({ fileName: r.file_name, sha: r.blob_sha, status: r.status, legacy: legacyIssueTemplatePaths.includes(r.file_name), ...(r.status === 'valid' && /\.md$/.test(r.file_name) && r.template.content === source.files[i].source ? { nativeFallback: true as const } : {}) }));
  // Neither endpoint may silently omit or invent a direct-directory template.
  const directory = rows.filter((r: ReturnType<typeof projectionRow>) => r.status === 'valid' && !legacyIssueTemplatePaths.includes(r.file_name));
  if (directory.length !== listed.length || directory.some((r: ReturnType<typeof projectionRow>) => !listed.some(v => v.file_name === r.file_name && digest(v) === digest(r.template)))) throw bad();
  const legacy = legacyIssueTemplatePaths.flatMap(name => rows.filter((r: ReturnType<typeof projectionRow>) => r.file_name === name && r.status === 'valid').map((r: ReturnType<typeof projectionRow>) => r.template));
  const selection: IssueTemplateSelection = { defaultFileName: legacy[0]?.file_name ?? null, diagnostics };
  return { rows: [...listed, ...legacy], sourceRevision: source.revision, selection };
}
