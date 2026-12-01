import type { CodeSearchResult, CodeSearchTarget } from '../shared/code-search';
import type { CommentSearchResult } from '../shared/comment-search';
import type { RepoPage } from '../shared/contracts';
import type { IssueSearchPage, PullSearchPage } from '../shared/issue-search';
import { API, ApiFailure, request } from './api';

export type RepositoryScope = 'mine' | 'campus';
export type SearchKind = 'projects' | 'code' | 'issues' | 'pulls' | 'comments';
export type DiscussionState = 'all' | 'open' | 'closed';
export type SearchRequest =
  | { kind: 'projects'; q: string; scope: RepositoryScope; page: number }
  | { kind: 'code'; q: string; targets: CodeSearchTarget[] }
  | { kind: 'issues' | 'pulls'; q: string; state: DiscussionState; page: number; filters: Record<string, string> }
  | { kind: 'comments'; q: string; repos: number[]; state: DiscussionState; discussion: 'all' | 'issues' | 'pulls' };
export type SearchResponse =
  | { kind: 'projects'; data: RepoPage }
  | { kind: 'code'; data: CodeSearchResult }
  | { kind: 'issues'; data: IssueSearchPage }
  | { kind: 'pulls'; data: PullSearchPage }
  | { kind: 'comments'; data: CommentSearchResult };

export const validSearchId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
export const validSearchSha = (sha: unknown): sha is string => typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha);
const cleanText = (value: string, limit: number) => new TextEncoder().encode(value).length <= limit && !/[\x00-\x1f\x7f-\x9f]/.test(value);
export const validKeyword = (value: string) => !!value.trim() && cleanText(value, 200);

function verify(condition: unknown): asserts condition {
  if (!condition) throw Error('服务返回的搜索范围或结果不完整。');
}

export async function searchRepositories(scope: RepositoryScope, q: string, page: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ scope, query: q, page: String(page), limit: '12' });
  const data = await request<RepoPage>(`${API}/repos?${params}`, signal, { cache: 'no-store' });
  verify(data && data.page === page && data.pageSize === 12 && Array.isArray(data.items) && data.items.length <= data.pageSize && Number.isSafeInteger(data.total) && data.total >= 0);
  verify(data.items.every(repo => validRepository(repo) && repo.permissions?.read === true && typeof repo.defaultBranch === 'string'));
  return data;
}

function validRepository(value: { id: number; owner: string; name: string } | undefined) {
  return validSearchId(value?.id) && typeof value.owner === 'string' && !!value.owner && typeof value.name === 'string' && !!value.name;
}

const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export async function workspaceSearch(input: SearchRequest, signal: AbortSignal): Promise<SearchResponse> {
  if (input.kind === 'projects') return { kind: input.kind, data: await searchRepositories(input.scope, input.q.trim(), input.page, signal) };
  const read = <T>(params: Record<string, string>) => request<T>(`${API}/search/${input.kind}?${new URLSearchParams({ q: input.q, ...params })}`, signal, { cache: 'no-store' });
  if (input.kind === 'code') {
    const data = await read<CodeSearchResult>({ targets: input.targets.map(target => `${target.repositoryId}:${target.commitSha}`).join(',') });
    verify(data?.complete === true && Array.isArray(data.targets) && data.targets.length === input.targets.length && Array.isArray(data.files));
    verify(count(data.scannedFiles) && count(data.binaryFiles) && count(data.excluded?.symlinks) && count(data.excluded?.submodules));
    verify(input.targets.every((target, position) => data.targets[position]?.repositoryId === target.repositoryId && data.targets[position]?.commitSha === target.commitSha));
    verify(data.files.every(file => validRepository(file?.repository) && input.targets.some(target => target.repositoryId === file.repository.id && target.commitSha === file.commitSha) && typeof file.path === 'string' && !!file.path && Array.isArray(file.matches) && file.matches.every(line => validSearchId(line?.line) && typeof line.text === 'string')));
    return { kind: input.kind, data };
  }
  if (input.kind === 'comments') {
    const data = await read<CommentSearchResult>({ repos: input.repos.join(','), kind: input.discussion, state: input.state });
    verify(data?.complete === true && Array.isArray(data.repositories) && data.repositories.length === input.repos.length && input.repos.every((id, index) => id === data.repositories[index]) && Array.isArray(data.comments) && count(data.scannedComments));
    verify(data.comments.every(hit => validRepository(hit?.repository) && input.repos.includes(hit.repository.id) && validSearchId(hit.id) && validSearchId(hit.discussion?.number) && typeof hit.discussion.title === 'string' &&
      ['issues', 'pulls'].includes(hit.discussion.kind) && (input.discussion === 'all' || hit.discussion.kind === input.discussion) &&
      (input.state === 'all' || hit.discussion.state === input.state) && typeof hit.body === 'string' && typeof hit.author?.login === 'string'));
    return { kind: input.kind, data };
  }
  const params = { state: input.state, page: String(input.page), ...input.filters };
  const result = input.kind === 'issues' ? { kind: input.kind, data: await read<IssueSearchPage>(params) } as const : { kind: input.kind, data: await read<PullSearchPage>(params) } as const;
  const hits = result.kind === 'issues' ? result.data?.issues : result.data?.pulls;
  verify(result.data?.page === input.page && typeof result.data.hasMore === 'boolean' && Array.isArray(hits) && hits.length <= 20);
  verify(hits.every(hit => validRepository(hit?.repository) && validSearchId(hit.number) && typeof hit.title === 'string' && ['open', 'closed'].includes(hit.state) && (input.state === 'all' || hit.state === input.state)));
  return result;
}

export function workspaceSearchError(error: unknown, input?: SearchRequest) {
  if (error instanceof ApiFailure) {
    if (error.status === 401) return '登录状态已失效，请重新登录后搜索。';
    if (error.status === 403 || error.status === 404) return '无法访问所选项目或讨论，请核对项目权限。';
    if (/^(CODE|COMMENT|ISSUE|PULL)_SEARCH_DISABLED$/.test(error.code ?? '')) return '当前环境尚未开启此类搜索。';
    if (error.status === 413) return '所选范围超出搜索容量。请减少项目数量或缩小搜索范围。';
    if (error.status === 409) return '搜索时发现项目或结果已变化。请核对所选范围后重试。';
    if ((input?.kind === 'issues' || input?.kind === 'pulls') && Object.keys(input.filters).length && error.code === 'INVALID_ISSUE_SEARCH') return '当前环境不接受这组高级筛选。可以清除高级条件后重试。';
    return error.message;
  }
  return error instanceof Error ? error.message : '暂时无法搜索，请重试。';
}
