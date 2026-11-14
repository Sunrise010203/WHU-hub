export interface TemplateIssueMetadata {
  labels: Array<{ id: number; name: string }>;
  assignees: Array<{ id: number; login: string }>;
  ref: { name: string; commitSha: string } | null;
}
export interface TemplateMetadataPreview {
  format: 'markdown' | 'form'; fileName: string; title: string; body: string;
  templateRevision: string; metadata: TemplateIssueMetadata; revision: string; nonAtomic: true;
}
export interface TemplateMetadataSubmission {
  issue: { id: number; number: number; title: string; body: string; state: 'open'; labels: TemplateIssueMetadata['labels']; assignees: TemplateIssueMetadata['assignees']; ref: string };
  nonAtomic: true;
}
