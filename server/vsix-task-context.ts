import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { VsixDecision, VsixTaskContext } from '../shared/vsix-signals';
import { campusBody } from './campus-routes';
import { mapPull } from './collaboration';
import { missing, PortalError, validCommit } from './domain';
import type { Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { parseDependencyContext } from './issue-dependencies-contract';
import { parseRelationContext } from './issue-relations-contract';

const positive = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0;
export const vsixTaskId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pathFor = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
export const workItemVersion = (...facts: unknown[]) => createHash('sha256').update(JSON.stringify(facts)).digest('hex');
export const issueVersion = (repo: number, number: number, title: string, body: string) => workItemVersion('issue', repo, number, title, body);

async function associatedPull(adapter: GiteaAdapter, identity: Identity, repo: Repository, path: string, sha: string) {
  const sameRepo = (pull: ReturnType<typeof mapPull>) => pull.baseRepoId === repo.id && pull.headRepoId === repo.id;
  try {
    const pull = mapPull((await adapter.request(`${path}/commits/${sha}/pull`, identity)).data);
    return sameRepo(pull) ? { pull, bounded: false } : undefined;
  } catch (error) {
    if (!(error instanceof PortalError) || error.status !== 404) throw error;
  }
  // Native commit association need not index an open PR. Check exact commit membership, not titles or links.
  const { data } = await adapter.request<unknown>(`${path}/pulls?state=all&page=1&limit=8`, identity);
  if (!Array.isArray(data)) return;
  const found = await Promise.all(data.slice(0, 8).map(async raw => {
    try {
      const pull = mapPull(raw);
      if (!sameRepo(pull)) return;
      const { data: commits } = await adapter.request<unknown>(`${path}/pulls/${pull.number}/commits?page=1&limit=40`, identity);
      if (!Array.isArray(commits) || !commits.slice(0, 40).some(commit => commit?.sha === sha)) return;
      const latest = mapPull((await adapter.request(`${path}/pulls/${pull.number}`, identity)).data);
      if (sameRepo(latest) && latest.number === pull.number && latest.headSha === pull.headSha && latest.baseSha === pull.baseSha) return latest;
    } catch { /* Unreadable or malformed candidates cannot become evidence. */ }
  }));
  const pull = found.find(value => !!value);
  return pull && { pull, bounded: true };
}

export async function decisionContext(adapter: GiteaAdapter, identity: Identity, repo: Repository, body: unknown): Promise<VsixDecision> {
  const sha = validCommit(campusBody(body, ['sha']).sha), path = pathFor(repo);
  const value = (await adapter.request<{ sha: string }>(`${path}/git/commits/${sha}`, identity)).data;
  if (value?.sha !== sha) throw new PortalError(502, 'VSIX_COMMIT_UNVERIFIED', '无法核对指定提交。');
  const result: VsixDecision = { repositoryId: repo.id, sha, commitUrl: `${repo.htmlUrl}/commit/${sha}`, evidence: [], complete: false };
  if (repo.pullsEnabled === false) return result;
  try {
    const match = await associatedPull(adapter, identity, repo, path, sha);
    if (!match) return result;
    const { pull } = match;
    const link = `/repo/${repo.id}/pulls/${pull.number}`;
    result.evidence.push({ kind: 'pull', label: `PR #${pull.number}：${pull.title.slice(0, 180)}`, path: link });
    const [reviews, relations] = await Promise.all([
      adapter.request<unknown>(`${path}/pulls/${pull.number}/reviews?page=1&limit=20`, identity).catch(() => null),
      (async () => {
        const { data: issue } = await adapter.request<{ id: number; number: number; pull_request?: unknown }>(`${path}/issues/${pull.number}`, identity);
        if (issue?.number !== pull.number || !positive(issue.id) || !issue.pull_request) return null;
        const response = await adapter.request(`${path}/issues/${pull.number}/relations/reliable?target_id=${issue.id}`, identity, {}, 'bytes');
        return parseRelationContext(response, { repositoryId: repo.id, owner: repo.owner, repository: repo.name, number: pull.number, kind: 'pull', targetId: issue.id });
      })().catch(() => null),
    ]);
    const issues = new Set<number>();
    for (const edge of relations?.relations || []) {
      const node = edge.source.id === relations!.issue.id ? edge.target : edge.source;
      if (issues.size >= 20 || node.kind !== 'issue' || node.repository_id !== repo.id || issues.has(node.number)) continue;
      issues.add(node.number);
      result.evidence.push({ kind: 'issue', label: `结构化关联 Issue #${node.number}：${node.title.slice(0, 160)}`, path: `/repo/${repo.id}/issues/${node.number}` });
    }
    if (!Array.isArray(reviews?.data)) return result;
    for (const review of reviews.data.slice(0, 20)) {
      if (review?.commit_id !== sha || !positive(review.id) || !['APPROVED', 'REQUEST_CHANGES', 'COMMENT'].includes(review.state)) continue;
      const state = { APPROVED: '批准', REQUEST_CHANGES: '请求修改', COMMENT: '评论' }[review.state as string];
      result.evidence.push({ kind: 'review', label: `审核 #${review.id}：${state}`, path: link });
    }
    result.complete = !match.bounded && !!relations && relations.relations.length < 20 && relations.relations.every(row => row.source.repository_id === repo.id && row.target.repository_id === repo.id) &&
      reviews.data.length < 20 && !reviews.headers.get('link')?.includes('rel="next"');
  } catch (error) {
    // A 404 from the association endpoint cannot distinguish absent and hidden PRs.
    if (!(error instanceof PortalError)) throw error;
  }
  return result;
}

export async function issueTaskContext(adapter: GiteaAdapter, identity: Identity, repo: Repository, number: number): Promise<VsixTaskContext> {
  if (!positive(number) || repo.issuesEnabled === false) throw missing();
  const path = `${pathFor(repo)}/issues/${number}`;
  type Row = { id: number; number: number; title: string; body?: string; state: 'open' | 'closed'; pull_request?: unknown; assignees?: Array<{ login: string }> };
  const issue = (await adapter.request<Row>(path, identity)).data;
  if (issue?.number !== number || !positive(issue.id) || issue.pull_request || typeof issue.title !== 'string' || issue.body !== undefined && typeof issue.body !== 'string' || !['open', 'closed'].includes(issue.state)) throw missing();
  const result: VsixTaskContext = { repositoryId: repo.id, key: String(number), version: issueVersion(repo.id, number, issue.title, issue.body || ''),
    title: issue.title.slice(0, 200), body: (issue.body || '').slice(0, 10_000), criteria: null, deadline: null, path: `/repo/${repo.id}/issues/${number}`,
    blocked: issue.state === 'closed' ? ['Issue 已关闭。'] : [], unknown: ['Issue 未提供独立的结构化验收标准。'], assignees: [] };
  if (issue.body && issue.body.length > 10_000) result.unknown.push('正文超过预览上限，请到门户查看完整内容。');
  if (Array.isArray(issue.assignees)) result.assignees = issue.assignees.slice(0, 20).flatMap(user => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(user?.login) ? [user.login] : []);
  if (!result.assignees.length) result.unknown.push('未核实负责人。');
  try {
    const response = await adapter.request(`${path}/dependencies/reliable?dependency_id=${issue.id}`, identity, {}, 'bytes');
    const context = parseDependencyContext(response, { repositoryId: repo.id, owner: repo.owner, repository: repo.name, number, kind: 'issue', dependencyId: issue.id });
    if (context.issue.state !== issue.state || !context.dependencies_enabled) throw missing();
    for (const dependency of context.dependencies.slice(0, 25)) {
      if (dependency.repository_id !== repo.id) continue;
      if (dependency.state === 'open') result.blocked.push(`直接依赖 ${dependency.kind === 'issue' ? 'Issue' : 'PR'} #${dependency.number} 尚未关闭。`);
    }
    if (context.dependencies.length > 25 || context.dependencies.some(node => node.repository_id !== repo.id)) result.unknown.push('存在跨项目或超出展示范围的依赖，请在门户另行核对。');
  } catch { result.unknown.push('无法完整核验直接依赖。'); }
  return result;
}

export function taskTarget(request: FastifyRequest, repoId: number) {
  const { kind, key } = campusBody(request.body, ['kind', 'key']);
  if (kind === 'issue' && typeof key === 'string' && /^[1-9]\d{0,14}$/.test(key)) return { kind, number: Number(key) } as const;
  if (kind === 'campus' && typeof key === 'string' && vsixTaskId.test(key)) return { kind, taskId: key, repoId } as const;
  throw new PortalError(400, 'VSIX_TASK_TARGET', '工作项格式无效。');
}
