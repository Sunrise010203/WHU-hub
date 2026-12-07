export interface User { id: number; login: string; name: string; avatarUrl?: string; isAdmin?: true }
export interface Repository {
  id: number; owner: string; name: string; description: string; createdAt?: string;
  visibility: 'private' | 'campus'; language: string; updatedAt: string;
  stars: number; defaultBranch: string; htmlUrl: string; topics: string[];
  license?: string; college?: string;
  publishedForkCommit?: string;
  permissions: { read: boolean; write: boolean; admin: boolean }; empty?: boolean;
  ownerId?: number; ownerType?: 'individual' | 'organization'; fork?: boolean; parentId?: number; archived?: boolean; projectsEnabled?: boolean; issuesEnabled?: boolean; pullsEnabled?: boolean; releasesEnabled?: boolean; wikiEnabled?: boolean; externalWiki?: boolean;
}
export interface RepoPage { items: Repository[]; total: number; page: number; pageSize: number; limited?: boolean }
export type RepositorySort = 'updated' | 'stars' | 'created' | 'alpha';
export type RepositoryFilter = 'all' | 'owned' | 'starred';
export const repositoryLanguages = ['TypeScript', 'JavaScript', 'Python', 'Java', 'C', 'C++', 'Go', 'Rust', 'Markdown', 'Text'] as const;
export type RepositoryLanguage = (typeof repositoryLanguages)[number];
export interface StarRankingEntry { rank: number; login: string; name: string; totalStars: number; projectCount: number; projects: Array<{ id: number; name: string; stars: number }> }
export interface StarRanking { items: StarRankingEntry[]; total: number; page: number; pageSize: number; scannedProjects: number; rankedProjects: number; limited: boolean; asOf: string; viewer: Omit<StarRankingEntry, 'projects'> | null }
export interface RepositoryAccess { available: boolean; commitSha: string; httpUrl?: string; sshUrl?: string; archiveUrl?: string; reason?: string; nativeLoginRequired?: boolean }
export interface MeResponse {
  user: User | null; mode: 'demo' | 'gitea'; giteaUrl: string; csrfToken: string;
  roles?: { isAdmin: boolean; isReviewer: boolean; publicationReviewerStage?: import('./publication-review').PublicationStage };
  localDemoStar?: boolean;
  collaborationFeatures?: {
    cloudAgent?: boolean;
    publicationReview?: boolean;
    publicationMultistage?: boolean;
    platformAdministration?: boolean;
    webWrite?: boolean;
    subscriptions?: boolean; notifications?: boolean; notificationCount?: boolean; refWrite?: boolean;
    issueMetadata?: { labels: boolean; assignees: boolean; milestone: boolean };
    issueTemplates?: { config: boolean; form: boolean; markdown: boolean };
    nativeReviewThreads?: boolean; nativePullDrafts?: boolean; account?: boolean;
    socialRead?: boolean;
    socialWrite?: boolean;
    documentUpload: boolean; documentReviewerRequest: boolean;
    vsixWorkbench?: boolean;
    vsixSignals?: boolean;
    copilotAgent?: boolean;
    projectReports: boolean; moderateProjectReports: boolean; publicContributions: boolean;
    isolatedPullReview?: boolean;
    projectSavedRoadmaps?: boolean;
    documentReviewRevision?: boolean;
    projectPortfolio?: boolean;
    projectResourceScheduling?: boolean;
    projectSchedulingConfigs?: boolean;
    projectAutomation?: { defaults: boolean; iterations: boolean; recurring: boolean; boards?: import('./project-automation').ProjectAutomationBoard[] };
    codeSearch?: boolean;
    codeBlame?: boolean;
  };
}
export interface PortalNotification {
  id: number; repoId: number; kind: 'issue' | 'pull'; number: number; title: string;
  state: 'open' | 'closed' | 'merged'; unread: boolean; updatedAt: string;
}
export interface TreeEntry { name: string; path: string; type: 'file' | 'dir' | 'symlink' | 'submodule'; size: number }
export interface TreeResponse { commitSha: string; ref: string; path: string; entries: TreeEntry[]; branches: string[] }
export interface RepositoryBrowseResponse extends TreeResponse { initialFile?: FileResponse }
export interface FixedTreeResponse { commitSha: string; complete: true; entries: TreeEntry[] }
export interface FileResponse {
  commitSha: string; path: string; name: string; size: number; language: string;
  utf8Bom?: true;
  content: string | null; truncated: boolean; binary: boolean; downloadUrl: string;
}
export interface ApiError { error: { code: string; message: string } }
export interface PageResult<T> { items: T[]; page: number; hasMore: boolean }
export interface NotificationWindow extends PageResult<PortalNotification> { coverage: { scope: 'native-page'; complete: boolean } }
export interface NotificationUnreadCount { unreadCount: number; coverage: { scope: 'visible-issue-pr'; complete: true }; nonAtomic: true }
export interface RepositoryRelease {
  id: number; name: string; body: string; draft: boolean; prerelease: boolean; author: User;
  tag: { name: string; objectSha: string; commitSha: string };
}
export interface ReleaseDraftInput { tagName: string; tagObjectSha: string; commitSha: string; name: string; body: string; prerelease: boolean }
export interface ReleaseManagementSnapshot { release: RepositoryRelease; revision: string; assetCount: number; nonAtomic: true; deletionRemovesAssets: true }
export interface BoundedList<T> { items: T[]; complete: true }
export interface RepositorySubscription { state: 'none' | 'watching' }
export interface IssueSubscription { subscribed: boolean }
export interface IssueLabel { id: number; name: string; color: string; description: string; exclusive: boolean; archived: boolean }
export interface IssueLabelInput { name: string; color: string; description?: string }
export interface RepositoryLabelSnapshot { label: IssueLabel; revision: string; nonAtomic: true; deletionDetachesAll: true }
export interface IssueMilestone { id: number; title: string; description: string; state: 'open' | 'closed'; openIssues: number; closedIssues: number }
export interface IssueMilestoneInput { title: string; description?: string }
export interface ManagedIssueMilestone extends IssueMilestone { dueDate: string | null; dueOn: string | null }
export interface MilestoneManagementSnapshot { milestone: ManagedIssueMilestone; revision: string; nonAtomic: true; deletionDetachesAll: true }
export interface DiscussionContentSnapshot { discussion: Discussion | PullRequest; revision: string; nonAtomic: true }
export type RefKind = 'branch' | 'tag';
export interface RepositoryRef { kind: RefKind; name: string; commitSha: string; objectSha: string }
export type RefCreateRequest = { kind: 'branch'; name: string; baseBranch: string; baseSha: string } | {
  kind: 'tag'; name: string; baseBranch: string; baseSha: string; message?: string;
} & ({ commitSha: string; commitPage: number } | { commitSha?: never; commitPage?: never });
export type RefCreateResult = RepositoryRef & { baseSha: string };
export type RepositoryScenario = 'coursework' | 'research' | 'personal' | 'open-source';
export interface RepoInput {
  name: string; description: string; visibility: Repository['visibility'];
  scenario?: RepositoryScenario; license?: string; college?: string; topics?: string[];
}
export interface RepoSettings extends Omit<RepoInput, 'scenario' | 'license'> { defaultBranch: string }
export interface RepositoryArchiveState { repositoryId: number; owner: string; name: string; archived: boolean }
export interface RepositoryArchiveRequest { owner: string; name: string; expectedArchived: boolean; archived: boolean; confirm: true }
export interface WorkspaceRepository {
  repository: Repository; scenario: RepositoryScenario | null; visibilityLocked: boolean;
  branch: RepositoryRef | null; latestCommit: Commit | null; collaborators: User[] | null;
  reviews: PageResult<PullRequest>;
}
export interface WorkspaceRepositories { items: WorkspaceRepository[]; total: number; page: number; pageSize: number }
export interface Member { user: User; permission: 'read' | 'write' | 'admin'; owner: boolean }
export interface Discussion { number: number; title: string; body: string; state: 'open' | 'closed'; author: User; createdAt: string; updatedAt: string }
export interface PullRequest extends Discussion { baseRepoId: number; headRepoId: number; base: string; head: string; headSha: string; baseSha: string; merged: boolean; mergeable: boolean | null; closedAt?: string; mergedAt?: string; mergedBy?: User }
export interface ForkRequest { name: string; expectedPublishedCommit?: string }
export interface ForkAccepted { sourceRepoId: number; forkRepoId: number; state: 'accepted' }
export type ForkStatus = { sourceRepoId: number; forkRepoId: number; state: 'pending' } | { sourceRepoId: number; forkRepoId: number; state: 'ready'; defaultBranch: string; headSha: string };
export interface ForkPullRequest { title: string; body?: string; baseBranch: string; baseSha: string; headRepoId: number; headBranch: string; headSha: string }
export type ForkPullResult = PullRequest;
export interface Comment { id: number; body: string; author: User; createdAt: string }
export interface Review extends Comment { state: string; commitSha: string; dismissed?: boolean; stale?: boolean }
export interface Commit { sha: string; message: string; author: string; createdAt: string }
export interface DiffResponse { text: string }
export interface ForkPullDiff { number: number; baseRepoId: number; headRepoId: number; baseBranch: string; headBranch: string; baseSha: string; headSha: string; comparison: 'three-dot'; text: string }
export interface ForkReview {
  id: number; author: User; body: string; state: 'COMMENT' | 'APPROVED' | 'REQUEST_CHANGES'; commitSha: string;
  submittedAt: string; updatedAt: string; dismissed: boolean; stale: boolean; official: boolean; commentsCount: number; headMatches: boolean;
}
export interface ForkPullReviews extends PageResult<ForkReview> {
  context: { number: number; baseRepoId: number; headRepoId: number; baseBranch: string; headBranch: string; baseSha: string; headSha: string };
}
export type WebChange = { operation: 'create' | 'update'; path: string; content: string } | { operation: 'delete'; path: string };
export interface WebChangeRequest { baseBranch: string; baseSha: string; newBranch: string; message: string; files: WebChange[] }
export interface WebChangeResult { branch: string; baseSha: string; commitSha: string; files: Array<{ operation: WebChange['operation']; path: string }> }
export interface AutoPrState {
  branch: string; draftSha: string | null; pull: PullRequest | null;
  state: 'none' | 'open' | 'orphaned' | 'closed'; appendSupported: boolean;
}
export interface AutoPrRequest { baseBranch: string; baseSha: string; draftSha: string | null; message: string; files: WebChange[] }
export interface AutoPrReopenRequest { number: number; baseBranch: string; baseSha: string; draftSha: string; confirm: true }
export interface AutoPrRecoverRequest { baseBranch: string; baseSha: string; draftSha: string; title: string; confirm: true }
export interface AutoPrCycleRequest extends AutoPrRequest { number: number; confirm: true }
export interface AutoPrResult { change: WebChangeResult; pull: PullRequest; appendSupported: boolean }
export const AI_MAX_QUESTION_CHARS = 2000;
export const AI_MAX_HISTORY_TURNS = 3;
export interface AiTurn { question: string; answer: string }
export interface AiStatus { configured: boolean; providerOrigin?: string; model?: string }
export interface AiQuestion { commit: string; path: string; question: string; consent: true; history?: AiTurn[] }
export interface AiSource { path: string; startLine: number; endLine: number; commitSha?: string; branches?: string[] }
export interface AiContextReport {
  listedFiles: number; scannedFiles: number; scannedBytes: number; excludedFiles: number;
  omittedFiles: number; contextFiles: number; limited: boolean; reasons: string[];
}
export interface AiAnswer { answer: string; path: string; commitSha: string; sources: AiSource[]; context: AiContextReport; branchCoverage?: { listed: number; searched: number } }
export type CollaborationTask = 'issue-analysis' | 'pr-summary' | 'pr-review' | 'build-diagnosis';
export type CollaborationQuestion = { consent: true; question?: string } & (
  { task: 'issue-analysis'; number: number; updatedAt: string } |
  { task: 'pr-summary' | 'pr-review'; number: number; head: string; base: string } |
  { task: 'build-diagnosis'; source: 'manual'; log: string } |
  { task: 'build-diagnosis'; source: 'gitea'; run: number; job: number; logHash: string }
);
export interface BuildLog {
  source: 'manual' | 'gitea'; hash: string; text: string; totalLines: number; redactions: number;
  run?: number; job?: number; name?: string; commitSha?: string; status?: string;
}
export interface CollaborationSource {
  kind: 'code' | 'issue' | 'comment' | 'diff' | 'log'; path?: string; number?: number;
  startLine?: number; endLine?: number; commitSha?: string;
}
export interface CollaborationAnswer {
  answer: string; task: CollaborationTask; commitSha?: string; contextHash: string; generatedAt: string;
  sources: CollaborationSource[]; warnings: string[]; log?: Omit<BuildLog, 'text'>;
  issue?: { number: number; updatedAt: string }; pull?: { number: number; headSha: string; baseSha: string };
}
export type CheckState = 'pending' | 'success' | 'failure' | 'error' | 'unknown';
export interface CommitCheck { context: string; state: CheckState; description: string; creator: string; updatedAt: string; targetUrl?: string }
export interface CheckSummary { commitSha: string; state: CheckState; checks: CommitCheck[]; limited: boolean }
export interface ProtectionInput { branch: string; contexts: string[]; approvals: number; expected: string | null }
export interface BranchProtection { branch: string; contexts: string[]; approvals: number; revision: string; advanced: boolean; enforced: boolean }
export interface MergeGate { commitSha: string; required: string[]; missing: string[]; blocked: boolean; warnings: string[]; summary: CheckSummary }
export interface SecurityFinding { rule: string; path: string; line: number }
export interface DependencyFinding { name: string; version: string; ecosystem: string; ids: string[] }
export interface SecurityReport {
  commitSha: string; scannedFiles: number; scannedBytes: number;
  secrets: { state: CheckState; findings: SecurityFinding[]; warnings: string[] };
  dependencies: { state: CheckState; packages: number; findings: DependencyFinding[]; warnings: string[] };
}
export interface SecurityJob { id: number; repoId: number; commitSha: string; state: string; attempts: number; createdAt: string; finishedAt?: string; error?: string; report?: SecurityReport }
export interface AuditEvent { id: number; event: string; actor: string; commitSha: string; jobId: number | null; createdAt: string; detail: string }
export interface AutomationInfo { configured: boolean; allowed: boolean; persistent: boolean; dependencyQueries: boolean; receiver: string }
export interface AutomationHook { id: number; active: boolean; managed: boolean; events: string[] }
export interface AgentChange { path: string; before: string | null; after: string | null }
export interface AgentTask {
  id: string; repoId: number; userId: number; createdAt: string; base: string; baseSha: string;
  instruction: string; summary: string; changes: AgentChange[]; digest: string;
  state: 'proposed' | 'verifying' | 'verified' | 'failed' | 'publishing' | 'published' | 'publish-uncertain';
  verification?: { passed: boolean; profile: string; checkedAt: string; message: string };
  branch: string; pullNumber?: number; error?: string;
}
export interface AgentInfo { enabled: boolean; verifier: boolean; profile: string; modelOrigin?: string; verifierOrigin?: string }
export type AgentTaskSummary = Pick<AgentTask, 'id' | 'instruction' | 'state' | 'createdAt' | 'digest'>;
export interface PersonalOrganization { id: number; login: string; name: string }
export interface PersonalTeam { id: number; orgId: number; name: string }

export type * from './repository-lifecycle';
export type * from './account';
export type * from './issue-governance';
export type * from './social';
export type * from './wiki';
export type * from './version-lifecycle';
export type * from './fork-sync-preview';
export type * from './pr-reviewer-requests';

export type { ReviewLineComment, ReviewComments, ReviewResolution } from './pr-review-comments';

export type { CodeownerProtection, CodeownerProtectionChange } from './advanced-protection';
export type * from './copilot-agent';
export * from './ci';
