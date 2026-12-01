import type { DraftFile } from './web-upload-data';
// Memory only: file contents are never written to localStorage or sessionStorage.
// Each browser tab owns its own module instance. Pending-write receipts use their
// existing separate storage and must not be cleared or converted into a draft.
export type UploadDraft = { workflow: 'light' | 'professional'; files: DraftFile[]; message: string; baseBranch: string; newBranch: string; reviewBranch?: boolean; savedAt: number };
const drafts = new Map<string, UploadDraft>();
export const uploadDraftKey = (service: string, userId: number, repoId: number) => `${service}:${userId}:${repoId}`;
export function readUploadDraft(key: string) { const value=drafts.get(key); return value ? structuredClone(value) : null; }
export function saveUploadDraft(key: string, value: UploadDraft) {
  if (!value.files.length && !value.message) { drafts.delete(key); return; }
  drafts.delete(key); drafts.set(key, structuredClone(value));
}
export function discardUploadDraft(key: string) { drafts.delete(key); }
export function clearUploadDrafts() { drafts.clear(); }
