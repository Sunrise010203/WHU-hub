import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { CodeVersion } from '../shared/campus';
import type { MeResponse, RepoPage, TreeEntry, TreeResponse } from '../shared/contracts';
import { API, request } from './api';

export default function CodeVersionPicker({ me, value, onChange, selectFiles = true, adminOnly = false, privateOnly = false, disabled = false, onRepositoryChange }: {
  me: MeResponse; value: CodeVersion | null; onChange(value: CodeVersion | null): void; selectFiles?: boolean; adminOnly?: boolean; privateOnly?: boolean; disabled?: boolean; onRepositoryChange?(id: number): void;
}) {
  const [page, setPage] = useState(1), [repoId, setRepoId] = useState(value?.repositoryId ?? 0), [ref, setRef] = useState(value?.commitSha ?? 'main');
  const chooseRepo = (id: number) => { setRepoId(id); onRepositoryChange?.(id); onChange(null); };
  const repos = useQuery({ queryKey: ['campus-picker-repos', me.user!.id, page], queryFn: ({ signal }) => request<RepoPage>(`${API}/repos?scope=mine&page=${page}&limit=20`, signal) });
  const branches = useQuery({ queryKey: ['campus-picker-branches', me.user!.id, repoId], enabled: repoId > 0, queryFn: ({ signal }) => request<{ items: string[] }>(`${API}/repos/${repoId}/branches`, signal) });
  const resolveVersion = useMutation({ mutationFn: () => request<TreeResponse>(`${API}/repos/${repoId}/tree?${new URLSearchParams({ ref })}`), onSuccess: tree => onChange({ repositoryId: repoId, commitSha: tree.commitSha, paths: [] }) });
  const files = useQuery({ queryKey: ['campus-picker-files', me.user!.id, value?.repositoryId, value?.commitSha], enabled: selectFiles && !!value,
    queryFn: ({ signal }) => request<{ items: TreeEntry[] }>(`${API}/campus/repos/${value!.repositoryId}/files?commit=${value!.commitSha}`, signal) });
  const busy = disabled || resolveVersion.isPending;
  const eligible = (repos.data?.items || []).filter(repo => (adminOnly ? repo.permissions.admin : repo.permissions.write) && (!privateOnly || repo.visibility === 'private'));
  return <fieldset className="campus-version" disabled={busy}><legend>选择项目与固定版本</legend>
    {repos.isPending && <p role="status">正在读取项目…</p>}{repos.error && <p role="alert" className="inline-error">{repos.error.message}<button type="button" className="text-link" onClick={() => repos.refetch()}>重试</button></p>}
    <label className="campus-field">提交项目<select aria-label="提交项目" value={repoId} onChange={event => { const id = Number(event.target.value); chooseRepo(id); setRef(repos.data?.items.find(repo => repo.id === id)?.defaultBranch || 'main'); resolveVersion.reset(); }}><option value={0}>请选择{adminOnly ? '可管理' : '可写入'}的项目</option>{repoId > 0 && !eligible.some(repo => repo.id === repoId) && <option value={repoId}>项目 #{repoId}</option>}{eligible.map(repo => <option value={repo.id} key={repo.id}>{repo.owner}/{repo.name}</option>)}</select></label>
    {repos.data && <div className="campus-actions"><button type="button" className="text-link" disabled={page === 1} onClick={() => { setPage(page - 1); chooseRepo(0); }}>上一页项目</button><span className="campus-muted">第 {page} 页 · 仅列出本页{adminOnly ? '可管理' : '可写入'}项目</span><button type="button" className="text-link" disabled={page * 20 >= repos.data.total} onClick={() => { setPage(page + 1); chooseRepo(0); }}>下一页项目</button></div>}
    {repoId > 0 && <><label className="campus-field">分支、标签或完整提交 SHA<input list="campus-version-branches" value={ref} onChange={event => { setRef(event.target.value); onChange(null); resolveVersion.reset(); }} maxLength={256} /></label><datalist id="campus-version-branches">{branches.data?.items.map(branch => <option value={branch} key={branch} />)}</datalist><p className="campus-muted">可选择已有分支。网页上传尚未合并时，请选择上传生成的分支（轻量模式通常为 auto-pr/你的用户名），不要误交 main 中的旧代码。</p><button type="button" className="button secondary" disabled={!ref.trim()} onClick={() => resolveVersion.mutate()}>{resolveVersion.isPending ? '正在读取版本…' : '读取固定版本'}</button></>}
    {resolveVersion.error && <p role="alert" className="inline-error">{resolveVersion.error.message}</p>}
    {value && <p className="campus-sha">已固定版本 <code>{value.commitSha}</code>；后续仓库更新不会替换本次选择。</p>}
    {value && selectFiles && <><p className="campus-muted">只提交下方勾选的文件。最多 50 个 UTF-8 文本文件，单文件 128 KiB、合计 512 KiB。默认隐藏敏感路径、依赖和大文件；仍需自行检查内容。</p>{files.isPending && <p role="status">正在读取可提交文件…</p>}{files.error && <p role="alert" className="inline-error">{files.error.message}<button type="button" className="text-link" onClick={() => files.refetch()}>重试文件列表</button></p>}<div className="campus-file-picks">{files.data?.items.map(file => <label className="campus-check" key={file.path}><input type="checkbox" checked={value.paths.includes(file.path)} disabled={!value.paths.includes(file.path) && value.paths.length >= 50} onChange={event => onChange({ ...value, paths: event.target.checked ? [...value.paths, file.path] : value.paths.filter(path => path !== file.path) })} /><code>{file.path}</code><small>{Math.ceil(file.size / 1024)} KiB</small></label>)}{files.data && files.data.items.length === 0 && <p>该版本没有符合条件的文本文件。</p>}</div><span className="campus-muted">已选择 {value.paths.length} 个文件</span></>}
  </fieldset>;
}
