import type { IssueTemplate, TemplateIssueSubmission } from './issue-templates';

type FieldBase = { id: string; includeInBody: boolean; formVisible?: false };
type AnswerField = { label: string; description: string; required: boolean; hideLabel?: boolean };
type TextField = AnswerField & { placeholder: string; value: string };
export type IssueFormField = FieldBase & (
  { type: 'markdown'; value: string } |
  (TextField & { type: 'input'; isNumber?: boolean; regex?: string }) | (TextField & { type: 'textarea'; render?: string }) |
  (AnswerField & { type: 'dropdown'; options: string[]; multiple: boolean; defaultIndex?: number; list?: boolean }) |
  (AnswerField & { type: 'checkboxes'; options: { label: string; required: boolean; formVisible?: false; includeInBody?: boolean }[] })
);
export type IssueForm = Omit<IssueTemplate, 'format' | 'content'> & { fields: IssueFormField[] };
export interface IssueForms { forms: IssueForm[]; revision: string; complete: true; nonAtomic: true }
export interface IssueFormPreview { fileName: string; title: string; body: string; revision: string; nonAtomic: true }

export interface IssueFormSubmission extends TemplateIssueSubmission {}
