import type { MarkdownIssuePreview, MarkdownIssueTemplates, TemplateIssueSubmission } from '../shared/issue-templates';
import { PortalError } from './domain';
import { MetadataContext, metadataInput, metadataInvalid } from './issue-metadata';
import { issueTemplates, type IssueTemplatesProof } from './issue-templates';
import { createTemplateIssue } from './template-issue-create';

const changed = () => new PortalError(409, 'ISSUE_MARKDOWN_CHANGED', '模板或项目已变化，请重新读取并核对。');
export async function markdownIssueTemplates(c: MetadataContext): Promise<MarkdownIssueTemplates> {
  let proof!: IssueTemplatesProof;
  const catalog = await issueTemplates(c, p => { proof = p; });
  const result: MarkdownIssueTemplates = { templates: catalog.templates.filter(t => t.format === 'markdown'), revision: proof.revision, complete: true, nonAtomic: true };
  if (Buffer.byteLength(JSON.stringify(result)) > 262144) throw new PortalError(413, 'ISSUE_MARKDOWN_LIMIT', 'Markdown模板目录超过门户容量限制，不返回截断结果。');
  return result;
}
function text(raw: unknown, bytes: number, multiline: boolean) {
  if (typeof raw !== 'string' || Buffer.from(raw).toString('utf8') !== raw || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(raw)) throw metadataInvalid();
  if (Buffer.byteLength(raw) > bytes) throw new PortalError(413, 'ISSUE_MARKDOWN_LIMIT', '标题或正文超过Markdown模板应用容量限制。');
  return raw;
}
export async function previewMarkdownIssueTemplate(c: MetadataContext, raw: unknown): Promise<MarkdownIssuePreview> {
  const input = metadataInput(raw, ['fileName', 'expectedRevision', 'title', 'body']);
  if (typeof input.fileName !== 'string' || typeof input.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRevision)) throw metadataInvalid();
  const title = text(input.title, 200, false).trim(), body = text(input.body, 32768, true); if (!title) throw metadataInvalid();
  const first = await markdownIssueTemplates(c); if (first.revision !== input.expectedRevision) throw changed();
  if (!first.templates.some(t => t.fileName === input.fileName)) throw new PortalError(404, 'ISSUE_MARKDOWN_NOT_FOUND', '当前项目没有此Markdown Issue模板。');
  const last = await markdownIssueTemplates(c); if (last.revision !== first.revision) throw changed();
  // The caller explicitly supplies the entire edited body. No interpolation or implicit defaults.
  return { fileName: input.fileName, title, body, revision: last.revision, nonAtomic: true };
}
export async function submitMarkdownIssueTemplate(c: MetadataContext, raw: unknown): Promise<TemplateIssueSubmission> {
  const input = metadataInput(raw, ['fileName', 'expectedRevision', 'title', 'body', 'confirm', 'nonAtomic']);
  if (input.confirm !== true || input.nonAtomic !== true) throw metadataInvalid();
  const { confirm: _confirm, nonAtomic: _nonAtomic, ...previewInput } = input;
  return createTemplateIssue(c, () => previewMarkdownIssueTemplate(c, previewInput), () => markdownIssueTemplates(c), 'markdown');
}
