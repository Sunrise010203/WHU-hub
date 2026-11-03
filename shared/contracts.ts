export interface User { id: number; login: string; name: string; avatarUrl?: string }
export interface Repository {
  id: number; owner: string; name: string; description: string;
  visibility: 'private' | 'campus'; language: string; updatedAt: string;
  stars: number; defaultBranch: string; htmlUrl: string; topics: string[];
  permissions: { read: boolean; write: boolean; admin: boolean }; empty?: boolean;
}
export interface RepoPage { items: Repository[]; total: number; page: number; pageSize: number }
export interface MeResponse { user: User | null; mode: 'demo' | 'gitea'; giteaUrl: string; csrfToken: string }
export interface TreeEntry { name: string; path: string; type: 'file' | 'dir' | 'symlink' | 'submodule'; size: number }
export interface TreeResponse { commitSha: string; ref: string; path: string; entries: TreeEntry[]; branches: string[] }
export interface FileResponse {
  commitSha: string; path: string; name: string; size: number; language: string;
  content: string | null; truncated: boolean; binary: boolean; downloadUrl: string;
}
export interface ApiError { error: { code: string; message: string } }
export const AI_MAX_FILE_BYTES = 32 * 1024;
export const AI_MAX_QUESTION_CHARS = 2000;
export interface AiStatus { configured: boolean; providerOrigin?: string; model?: string }
export interface AiQuestion { commit: string; path: string; question: string; consent: true }
export interface AiAnswer { answer: string; path: string; commitSha: string }
