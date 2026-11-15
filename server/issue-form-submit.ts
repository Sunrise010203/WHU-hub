import type { IssueFormSubmission } from '../shared/issue-forms';
import { MetadataContext, metadataInput, metadataInvalid } from './issue-metadata';
import { issueForms, previewIssueForm } from './issue-forms';
import { createTemplateIssue } from './template-issue-create';

export async function submitIssueForm(c: MetadataContext, raw: unknown, presentation = false): Promise<IssueFormSubmission> {
  const input = metadataInput(raw, ['fileName', 'expectedRevision', 'title', 'answers', 'confirm', 'nonAtomic']);
  if (input.confirm !== true || input.nonAtomic !== true) throw metadataInvalid();
  const { confirm: _confirm, nonAtomic: _nonAtomic, ...previewInput } = input;
  return createTemplateIssue(c, () => previewIssueForm(c, previewInput, presentation), () => issueForms(c, presentation), 'form');
}
