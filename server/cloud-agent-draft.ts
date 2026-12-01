import { createHash } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import { changedCloud, positive, pullSelection } from './cloud-agent-review';
import type { CloudJob, CloudResult } from './cloud-agent-store';
import type { Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { stateDTO } from './native-pr-draft-contract';

type IssueJob = Extract<CloudJob, { kind: 'issue' }>;
export const cloudDraftCapability = 'whuhub-issue-cloud-draft-v1';
export const expectedDraftPath = (path: string) => /\.(?:[cm]?js|tsx?|jsx|py|md|txt|css|html|go|rs|java)$/i.test(path);
export const textHash = (value: string) => createHash('sha256').update(value).digest('hex');
export const cloudDraftRoot = (repo: Repository) => '/api/v1/repos/' + encodeURIComponent(repo.owner) + '/' + encodeURIComponent(repo.name) + '/pulls';
const draftHead = (job: IssueJob) => 'agent/task-' + job.id;
const draftBody = (job: IssueJob, digest: string) => ['Source Issue: `#' + job.issue.number + '`', '', 'Task: ' + job.id, 'Proposal-SHA256: ' + digest].join('\n');
const draftCommitMessage = (job: IssueJob, digest: string) => 'WHU-hub task ' + job.id + '\n\nProposal-SHA256: ' + digest;

export function cloudDraftPayload(job: IssueJob, repo: Repository, result: CloudResult) {
  const { draftProof, actorLogin, number, base, baseSha } = job.issue;
  if (!draftProof || !result.digest || !result.verification?.passed || !result.changes?.length) throw changedCloud();
  return { repoId: job.repo, repoOwnerId: repo.ownerId, repoCreated: Math.floor(Date.parse(repo.createdAt!) / 1000),
    repoOwner: repo.owner, repoName: repo.name, actorId: job.owner, actorLogin, issueNumber: number, ...draftProof, base, baseSha, digest: result.digest,
    changes: result.changes.map(change => ({
      path: change.path,
      blobSha: change.before === null ? null : createHash('sha1')
        .update('blob ' + Buffer.byteLength(change.before) + '\0').update(change.before).digest('hex'),
      content: change.after === null ? null : Buffer.from(change.after).toString('base64')
    })) };
}

export async function cloudDraftReadback(adapter: GiteaAdapter, access: { repo: Repository; identity: Identity }, job: IssueJob, result: CloudResult, raw: any) {
  const { repo, identity } = access, root = cloudDraftRoot(repo), number = raw?.number;
  if (!positive(number) || !result.digest || raw.draft !== true || raw.title !== 'Draft for Issue ' + job.issue.number ||
    raw.user?.id !== identity.user.id || raw.user.login !== identity.user.login || raw.body !== draftBody(job, result.digest)) throw changedCloud();
  const pr = pullSelection(raw, repo.id, number);
  if (pr.base !== job.issue.base || pr.baseSha !== job.issue.baseSha || pr.head !== draftHead(job)) throw changedCloud();
  const { data } = await adapter.request(root + '/' + number + '/draft-state', identity);
  const { state, repositories } = stateDTO(data);
  if (!state.draft || state.draft_revision !== 0 || !state.merge_blocked || state.is_closed || state.has_merged || state.merge_intent_pending ||
    state.index !== number || state.selection.pull_request_id !== pr.id || state.selection.base_repo_id !== repo.id || state.selection.head_repo_id !== repo.id ||
    state.selection.base_branch !== pr.base || state.selection.head_branch !== pr.head || state.head_commit_id !== pr.headSha || state.base_commit_id !== pr.baseSha ||
    repositories.length !== 1 || repositories[0].id !== repo.id || repositories[0].owner_id !== repo.ownerId ||
    repositories[0].created_unix !== Math.floor(Date.parse(repo.createdAt!) / 1000) || repositories[0].name !== repo.name ||
    repositories[0].owner_name !== repo.owner || !repositories[0].is_private || repositories[0].is_archived) throw changedCloud();
  const { data: commit } = await adapter.request<any>(root.slice(0, -'/pulls'.length) + '/git/commits/' + pr.headSha + '?stat=false&verification=false&files=true', identity);
  if (commit?.sha !== pr.headSha || commit.parents?.length !== 1 || commit.parents[0].sha !== pr.baseSha ||
    typeof commit.commit?.message !== 'string' || commit.commit.message.trimEnd() !== draftCommitMessage(job, result.digest) ||
    !result.changes?.length || !Array.isArray(commit.files) || commit.files.length !== result.changes.length ||
    result.changes.some(change => !commit.files.some((file: { filename?: unknown; status?: unknown }) =>
      file?.filename === change.path && file.status === (change.after === null ? 'removed' : change.before === null ? 'added' : 'modified')))) throw changedCloud();
  for (const change of result.changes) {
    if (change.after === null) continue;
    const file = await adapter.file(identity, repo.id, pr.headSha, change.path);
    if (file.path !== change.path || file.commitSha !== pr.headSha || file.truncated || file.binary || file.content !== change.after) throw changedCloud();
  }
  return { ...result, pullNumber: number, headSha: pr.headSha };
}
