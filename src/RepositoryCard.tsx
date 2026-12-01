import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { GitBranch, GitCommitHorizontal, Globe2, LockKeyhole, Star } from 'lucide-react';
import type { Commit, Member, PageResult, Repository, WorkspaceRepository } from '../shared/contracts';
import { collegeLabel, repositoryCollege, visibleTopics } from '../shared/repository-catalog';
import { API, request } from './api';
import { useDisplayMode } from './DisplayMode';

export const languageClass = (value: string) => ({ Python: 'python', TypeScript: 'typescript', JavaScript: 'javascript', Go: 'go', Markdown: 'markdown', Jupyter: 'python', Java: 'java', C: 'c', 'C++': 'cpp', Rust: 'rust', HTML: 'html' }[value] || 'other');
export function Language({ name }: { name: string }) { return <span className="language"><i className={languageClass(name)} aria-hidden="true" />{name || '未知'}</span>; }
export function RepoMetadataBadges({ repo, maxTopics = 3 }: { repo: Pick<Repository, 'license' | 'college' | 'topics'>; maxTopics?: number }) {
  const college = collegeLabel(repo.college ?? repositoryCollege(repo.topics));
  const topics = visibleTopics(repo.topics).slice(0, maxTopics);
  if (!repo.license && !college && !topics.length) return null;
  return (
    <div className="repo-metadata-bar">
      {college && <span className="repo-meta-chip">{college}</span>}
      {repo.license && <span className="repo-meta-chip">{repo.license}</span>}
      {topics.map(topic => <span className="repo-meta-chip topic" key={topic}>{topic}</span>)}
    </div>
  );
}
export function Visibility({ value }: { value: Repository['visibility'] }) { return <span className={`visibility ${value}`} title={value === 'private' ? '仅项目成员能够读取' : '登录的校内用户能够读取'}>{value === 'private' ? <LockKeyhole size={11} /> : <Globe2 size={11} />}{value === 'private' ? '成员可见' : '全校可见'}</span>; }
function RestrictedMembers() { return <span className="restricted-members" title="查看成员名单需管理员权限"><LockKeyhole size={12} aria-hidden="true" />成员仅管理员可见</span>; }

export default function RepositoryCard({ repo, userId, workspace }: { repo: Repository; userId?: number; workspace?: WorkspaceRepository }) {
  const viewer = useDisplayMode();
  const light = viewer.mode === 'light';
  const identity = userId ?? viewer.userId;
  const membersPath = `/repos/${repo.id}/members?page=1`;
  const members = useQuery({ queryKey: ['collaboration', identity, membersPath], queryFn: ({ signal }) => request<PageResult<Member>>(`${API}${membersPath}`, signal), enabled: !workspace && light && repo.permissions.admin, staleTime: 30_000 });
  const path = `/repos/${repo.id}/commits?${new URLSearchParams({ ref: repo.defaultBranch, page: '1' })}`;
  const commits = useQuery({ queryKey: ['collaboration', identity, path], queryFn: ({ signal }) => request<PageResult<Commit>>(`${API}${path}`, signal), enabled: !workspace && !light && !repo.empty, staleTime: 30_000 });
  const commit = workspace ? workspace.latestCommit : commits.data?.items[0];
  const collaborators = workspace ? workspace.collaborators : members.data?.items.map(item => item.user);
  const pendingReviews = workspace?.reviews.items.filter(pr => pr.state === 'open' && !pr.merged).length || 0;
  return <article className={`repo-card repository-card ${light ? 'repository-light' : 'repository-professional'}`}>
    <div className="repository-card-heading"><Visibility value={repo.visibility} /><span className="repository-stars" title="Star 数"><Star size={13} aria-hidden="true" /><span aria-label={`${repo.stars} 个 Star`}>{repo.stars}</span></span></div>
    <h3><Link className="repository-title-link" to={`/repo/${repo.id}`}><span className="repository-owner">{repo.owner}<span className="visually-hidden"> / </span></span><span className="repository-name">{repo.name}</span></Link></h3>
    <p>{repo.description || '暂无项目说明'}</p>
    <RepoMetadataBadges repo={repo} />
    {light ? <><div className="repository-card-activity"><div className="repository-collaborators">{workspace ? (collaborators === null ? <RestrictedMembers /> : collaborators?.length ? <span className="member-avatars" aria-label="直接协作者">{collaborators.slice(0, 4).map(user => <span className="member-avatar" key={user.id} title={user.login}>{(user.name || user.login).slice(0, 1)}</span>)}</span> : <span>暂无直接协作者</span>) : !repo.permissions.admin ? <RestrictedMembers /> : members.isPending ? <span className="member-skeleton" role="status" aria-label="正在读取成员"><i /><i /><span className="visually-hidden">正在读取成员…</span></span> : members.error ? <><span>成员暂不可用</span><button className="text-link" onClick={() => members.refetch()}>重试</button></> : members.data.items.length ? <><span className="member-avatars" aria-label="直接协作者">{members.data.items.slice(0, 4).map(member => <span className="member-avatar" key={member.user.id} title={`${member.user.name || member.user.login} (@${member.user.login})`} aria-label={member.user.name || member.user.login}>{(member.user.name || member.user.login).slice(0, 1)}</span>)}</span><span>{members.data.hasMore || members.data.items.length > 4 ? '部分直接协作者' : '直接协作者'}</span></> : <span>暂无直接协作者</span>}</div><div className="repository-quick-actions">{repo.permissions.write && <Link to={`/repo/${repo.id}/upload`} className="button secondary">上传代码</Link>}<Link to={`/repo/${repo.id}/pulls`} className={pendingReviews ? "button secondary review-pending" : "text-link review-idle"}>{pendingReviews ? `修改审核 · ${pendingReviews}${workspace?.reviews.hasMore ? "+" : ""}` : "修改审核"}</Link></div></div></> : <><div className="repository-facts"><Language name={repo.language} /><span className="repository-branch" title={`默认分支：${repo.defaultBranch}`}><GitBranch size={13} aria-hidden="true" /><code>{repo.defaultBranch}</code></span></div>
    <div className="repository-commit">
      <GitCommitHorizontal size={14} aria-hidden="true" />
      {repo.empty ? <span>空仓库 · 尚无提交</span> : !workspace && commits.isPending ? <span role="status">正在读取最新提交…</span> : !workspace && commits.error ? <><span>提交暂不可用</span><button className="text-link" onClick={() => commits.refetch()}>重试</button></> : commit ? <Link to={`/repo/${repo.id}/commits?ref=${encodeURIComponent(repo.defaultBranch)}`} title={`${commit.message}\n${commit.author} · ${commit.sha}`}><code>{commit.sha.slice(0, 7)}</code><span>{commit.message.split('\n')[0]}</span></Link> : <span>尚无提交</span>}
    </div></>}
    <div className="repository-updated"><time dateTime={repo.updatedAt}>{new Date(repo.updatedAt).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}更新</time>{light && <Language name={repo.language} />}</div>
  </article>;
}
