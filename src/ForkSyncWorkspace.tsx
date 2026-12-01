import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine } from 'lucide-react';
import type { ForkConflictChoice, ForkConflictPlan, ForkConflictRead, ForkConflictResult } from '../shared/fork-conflict-resolution';
import type { ForkSyncPreview } from '../shared/fork-sync-preview';
import type { ForkSyncSelection, ForkSyncWritePlan, ForkSyncWriteResult } from '../shared/fork-sync-write';
import type { MeResponse, Repository } from '../shared/contracts';
import { API, ApiFailure, post, request } from './api';
import { BranchSelect, resolveVersion } from './RepositoryRefs';
import { CompactSelect } from './CompactSelect';
import ForkConflictFile from './ForkConflictFile';
import { checkConflicts, checkResolutionPlan, checkSyncPlan, checkSyncPreview, checkSyncResult, completeChoices, listForkAncestors, matchesGraph, selectionQuery, sha, upstreamKey } from './fork-sync-client';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery, type WorkflowTarget } from './workflow-write';
import './fork-sync.css';

type Pair = { upstream: Repository; selection: ForkSyncSelection; graph?: ForkSyncPreview; note?: string };
const graphText: Record<ForkSyncPreview['state'], string> = {
  identical: '两个分支位于同一提交。',
  'fork-ahead': 'Fork 已包含上游的全部提交。',
  'fork-behind': 'Fork 落后于上游，可以核对快进方案。',
  'both-have-unique-commits': '两边都有独立提交。生成方案后可确定是否需要处理冲突。',
};
const planText: Record<ForkSyncWritePlan['state'], string> = {
  identical: '当前版本相同，无需同步。', 'fork-ahead': 'Fork 已包含当前上游版本，无需同步。',
  'fast-forward': '快进 · Fork 分支会前移到上游提交。', merge: '合并 · 两边的历史会保留，并创建一个新的合并提交。',
  conflict: '需要处理冲突 · 请逐个选择冲突文件的版本。',
};
const previewLimited = (error: unknown) => error instanceof ApiFailure && ['FORK_SYNC_PREVIEW_DISABLED', 'FORK_SYNC_PREVIEW_TOO_LARGE', 'FORK_SYNC_PREVIEW_TIMEOUT'].includes(error.code || '');
const cannotCompute = (error: unknown) => error instanceof ApiFailure && error.code === 'FORK_SYNC_WRITE_DISABLED';
const conflictName = (choice: ForkConflictChoice) => choice.action === 'delete' ? '删除文件' : choice.action === 'content' ? '采用手动提供的文件' :
  { base: '采用共同基线', fork: '采用本人 Fork', upstream: '采用上游' }[choice.action];
const message = (error: unknown) => error instanceof Error ? error.message : '暂时无法核对同步。';

export default function ForkSyncWorkspace({ me, fork }: { me: MeResponse; fork: Repository }) {
  const write = useWorkflowWrite(me, fork.id, 'sync-from-upstream', 'Fork 同步');
  const [upstreamId, setUpstreamId] = useState<number>(), [branch, setBranch] = useState(''), [forkBranch, setForkBranch] = useState(fork.defaultBranch);
  const [pair, setPair] = useState<Pair>(), [plan, setPlan] = useState<ForkSyncWritePlan>();
  const [conflicts, setConflicts] = useState<ForkConflictRead>(), [choices, setChoices] = useState<Map<string, ForkConflictChoice>>(() => new Map());
  const [resolution, setResolution] = useState<{ plan: ForkConflictPlan; choices: ForkConflictChoice[] }>();
  const [history, setHistory] = useState(false), [publication, setPublication] = useState(false);
  const [limited, setLimited] = useState(false), [stale, setStale] = useState(false), [phase, setPhase] = useState('');
  const [error, setError] = useState(''), [result, setResult] = useState<ForkSyncWriteResult | ForkConflictResult>();
  const client = useQueryClient(), lock = useRef(false);
  const ancestors = useQuery({
    queryKey: ['fork-sync-ancestors', me.user!.id, fork.id, fork.parentId],
    queryFn: ({ signal }) => listForkAncestors(fork, signal), retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const upstream = ancestors.data?.repos.find(repo => repo.id === upstreamId) ?? ancestors.data?.repos[0];
  const upstreamBranch = branch || upstream?.defaultBranch || '';
  const writable = fork.permissions.write && !fork.archived && !fork.empty;
  const busy = !!phase || write.busy, locked = busy || !!write.pending;
  useWorkflowLeaveGuard(choices.size > 0 && !write.pending, write.busy);

  function unconfirm() { setHistory(false); setPublication(false); }
  function clearResolution() { unconfirm(); setResolution(undefined); }
  function clearConflict() { clearResolution(); setConflicts(undefined); setChoices(new Map()); }
  function clearPair() { clearConflict(); setPair(undefined); setPlan(undefined); setLimited(false); setStale(false); setResult(undefined); setError(''); write.clearError(); }

  async function perform(label: string, action: () => Promise<void>) {
    if (lock.current || locked) return;
    lock.current = true; setError(''); setPhase(label);
    try { await action(); } catch (failure) {
      if (failure instanceof ApiFailure && ['FORK_SYNC_CHANGED', 'FORK_CONFLICT_CHANGED', 'STALE_FORK_SYNC_PREVIEW'].includes(failure.code || '')) setStale(true);
      setError(message(failure));
    }
    finally { lock.current = false; setPhase(''); }
  }
  async function readPair() {
    if (!upstream || !upstreamBranch || !forkBranch || lock.current || locked) return;
    clearPair();
    await perform('正在核对双方分支和提交关系…', async () => {
      const [source, target] = await Promise.all([resolveVersion(upstream.id, 'branch', upstreamBranch), resolveVersion(fork.id, 'branch', forkBranch)]);
      if (!sha(source.commitSha) || !sha(target.commitSha)) throw Error('无法核对提交编号。');
      const selection = { upstreamBranch, upstream: source.commitSha, forkBranch, fork: target.commitSha };
      try {
        const value = await request<ForkSyncPreview>(API + upstreamKey(upstream.id, fork.id) + '/sync-preview?' + selectionQuery(selection), undefined, { cache: 'no-store' });
        setPair({ upstream, selection, graph: checkSyncPreview(value, selection, upstream.id, fork.id) });
      } catch (failure) {
        if (!previewLimited(failure)) throw failure;
        setPair({ upstream, selection, note: message(failure) });
      }
    });
  }
  async function prepare() {
    if (!pair || !writable || stale || lock.current || locked) return;
    clearConflict(); setPlan(undefined); setLimited(false);
    await perform('正在计算同步方案…', async () => {
      try {
        const raw = await request<ForkSyncWritePlan>(API + upstreamKey(pair.upstream.id, fork.id) + '/sync-plan?' + selectionQuery(pair.selection), undefined, { cache: 'no-store' });
        const next = checkSyncPlan(raw, pair.selection, pair.upstream.id, fork.id);
        if (!matchesGraph(next, pair.graph)) throw Error('同步方案与已核对的提交关系不一致。请重新核对双方版本。');
        setPlan(next);
      } catch (failure) {
        if (cannotCompute(failure)) setLimited(true);
        if (failure instanceof ApiFailure && failure.status === 409) setStale(true);
        throw failure;
      }
    });
  }
  async function loadConflicts() {
    if (!pair || !writable || stale || lock.current || locked) return;
    clearConflict();
    await perform('正在读取固定版本的冲突文件…', async () => {
      const raw = await request<ForkConflictRead>(API + upstreamKey(pair.upstream.id, fork.id) + '/conflicts?' + selectionQuery(pair.selection), undefined, { cache: 'no-store' });
      setConflicts(checkConflicts(raw, pair.selection, pair.upstream.id, fork.id));
    });
  }
  function changeChoice(path: string, choice?: ForkConflictChoice) {
    clearResolution(); setError('');
    setChoices(old => { const next = new Map(old); if (choice) next.set(path, choice); else next.delete(path); return next; });
  }
  async function planResolutions() {
    if (!conflicts || !pair || !writable || stale || lock.current || locked) return;
    clearResolution();
    await perform('正在计算所选解决方案…', async () => {
      const resolutions = completeChoices(conflicts.conflicts, choices);
      const raw = await post<ForkConflictPlan>(API + upstreamKey(pair.upstream.id, fork.id) + '/conflict-plan', me.csrfToken, { ...pair.selection, resolutions });
      setResolution({ plan: await checkResolutionPlan(raw, pair.selection, pair.upstream.id, fork.id, resolutions), choices: resolutions });
    });
  }
  const readyPlan = resolution?.plan ?? (plan?.state === 'merge' || plan?.state === 'fast-forward' ? plan : undefined);

  async function publish() {
    if (!pair || !readyPlan || !writable || !history || !publication || stale || lock.current || locked) return;
    const input = { ...pair.selection, expectedRevision: readyPlan.revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true, ...(resolution ? { resolutions: resolution.choices } : {}) };
    const mark: WorkflowTarget = { operation: resolution ? 'conflict-resolution' : 'sync-' + readyPlan.state,
      name: `${fork.owner}/${fork.name} · ${pair.selection.forkBranch}`, baseRepoId: pair.upstream.id, headRepoId: fork.id,
      baseSha: pair.selection.upstream, headSha: pair.selection.fork, baseBranch: pair.selection.upstreamBranch, headBranch: pair.selection.forkBranch };
    await perform('正在提交并核对 Fork 分支…', async () => {
      unconfirm();
      const saved = await write.run<ForkSyncWriteResult | ForkConflictResult>(upstreamKey(pair.upstream.id, fork.id) + (resolution ? '/conflict-resolution' : '/sync'),
        input, mark, value => checkSyncResult(value, readyPlan));
      if (!saved) {
        setStale(true); setResolution(undefined); setPlan(undefined);
        return;
      }
      clearPair(); setResult(saved);
      for (const key of ['collaboration', 'repository-refs', 'repo', 'tree', 'file', 'workspace']) void client.invalidateQueries({ queryKey: [key, me.user!.id] });
    });
  }
  async function recover(mark: WorkflowTarget) {
    if (mark.headRepoId !== fork.id || !mark.baseBranch || !mark.headBranch || !sha(mark.baseSha) || !sha(mark.headSha) ||
      !['sync-fast-forward', 'sync-merge', 'conflict-resolution'].includes(mark.operation)) throw Error('原同步目标无法核对。');
    const lineage = await listForkAncestors(fork);
    if (!lineage.repos.some(repo => repo.id === mark.baseRepoId)) throw Error('当前无法确认原上游仓库。');
    const [observed, source] = await Promise.all([resolveVersion(fork.id, 'branch', mark.headBranch), resolveVersion(mark.baseRepoId!, 'branch', mark.baseBranch)]);
    return `原 Fork 分支 ${mark.headBranch} 当前为 ${observed.commitSha}，核对前为 ${mark.headSha}。原上游分支 ${mark.baseBranch} 当前为 ${source.commitSha}。`;
  }

  return <section className="workflow-card fork-sync-workspace" aria-label="同步上游">
    <h3><ArrowDownToLine size={18} aria-hidden="true" />同步上游</h3>
    <WorkflowRecovery write={write} noun="Fork 同步" read={recover} after={clearPair} />
    {ancestors.isPending && <p role="status">正在读取可访问的上游项目…</p>}
    {ancestors.error && <p className="inline-error" role="alert">{message(ancestors.error)} <button type="button" className="text-link" onClick={() => void ancestors.refetch()}>重读上游</button></p>}
    {ancestors.data?.incomplete && <p className="muted">只显示当前可核对的上游项目。</p>}
    {upstream && !write.pending && <>
      <p className="muted">将上游分支的提交同步到本人 Fork 的目标分支。</p>
      {ancestors.data!.repos.length > 1 && <CompactSelect label="上游项目" value={String(upstream.id)} options={ancestors.data!.repos.map(repo => ({ value: String(repo.id), label: `${repo.owner}/${repo.name}` }))}
        disabled={locked || choices.size > 0} onChange={value => { setUpstreamId(Number(value)); setBranch(''); clearPair(); }} />}
      <div className="fork-branches">
        <BranchSelect me={me} repoId={upstream.id} key={upstream.id} label="上游来源分支" value={upstreamBranch} disabled={locked || choices.size > 0}
          change={value => { setBranch(value); clearPair(); }} />
        <BranchSelect me={me} repoId={fork.id} label="本人 Fork 目标分支" value={forkBranch} disabled={locked || choices.size > 0}
          change={value => { setForkBranch(value); clearPair(); }} />
      </div>
      <button type="button" className="button secondary" disabled={locked || !upstreamBranch || !forkBranch}
        onClick={() => { if (!choices.size || window.confirm('重新核对会清除本次未提交的冲突选择。继续吗？')) void readPair(); }}>核对双方分支</button>
      {pair && <div className="workflow-version fork-sync-versions">
        <p>上游 <Link to={`/repo/${pair.upstream.id}?ref=${pair.selection.upstream}`} target="_blank" rel="noopener"><code>{pair.upstream.owner}/{pair.upstream.name}/{pair.selection.upstreamBranch}</code></Link><code>{pair.selection.upstream}</code></p>
        <p>本人 Fork <Link to={`/repo/${fork.id}?ref=${pair.selection.fork}`} target="_blank" rel="noopener"><code>{fork.owner}/{fork.name}/{pair.selection.forkBranch}</code></Link><code>{pair.selection.fork}</code></p>
        <p>{pair.graph ? graphText[pair.graph.state] : pair.note}</p>
      </div>}
      {!writable && <p className="muted">当前权限可核对分支，写入需要本人 Fork 的写入权限。</p>}
      {pair && writable && !plan && !conflicts && !stale && (!pair.graph || !['identical', 'fork-ahead'].includes(pair.graph.state)) &&
        <button type="button" className="button primary" disabled={locked} onClick={() => void prepare()}>生成同步方案</button>}
      {plan && <p className="collab-notice">{planText[plan.state]}</p>}
      {pair && writable && !stale && !conflicts && (plan?.state === 'conflict' ||
        limited && (!pair.graph || pair.graph.state === 'both-have-unique-commits')) &&
        <button type="button" className="button secondary" disabled={locked} onClick={() => void loadConflicts()}>查看冲突文件</button>}
      {conflicts && <div className="fork-conflict-workspace">
        <h4>处理冲突 · {choices.size} / {conflicts.conflicts.length}</h4>
        {conflicts.conflicts.map(row => <ForkConflictFile key={row.path} conflict={row} disabled={locked || stale} update={changeChoice} />)}
        <button type="button" className="button secondary" disabled={locked || stale || choices.size !== conflicts.conflicts.length}
          onClick={() => void planResolutions()}>核对冲突解决方案</button>
        {resolution && <ul className="fork-resolution-summary">{resolution.choices.map(choice => <li key={choice.path}><code>{choice.path}</code> · {conflictName(choice)}</li>)}</ul>}
      </div>}
      {stale && <p className="muted">请重新核对双方分支，再确认新的方案。</p>}
      {readyPlan && !stale && writable && <section className="fork-sync-confirm" aria-label="确认同步">
        <h4>确认更新 {pair?.selection.forkBranch}</h4>
        <p className="muted">Git 树 <code>{readyPlan.treeSha}</code></p>
        <label className="workflow-confirm"><input type="checkbox" checked={history} disabled={locked} onChange={event => setHistory(event.target.checked)} />我确认保留两边的提交历史，并更新本人 Fork 分支</label>
        <label className="workflow-confirm"><input type="checkbox" checked={publication} disabled={locked} onChange={event => setPublication(event.target.checked)} />我了解使用此分支的已有 PR 会看到新提交</label>
        <button type="button" className="button primary" disabled={locked || !history || !publication} onClick={() => void publish()}>
          {resolution ? '确认提交冲突解决' : '确认同步上游'}
        </button>
      </section>}
    </>}
    {phase && <p role="status">{phase}</p>}
    {(error || write.error) && <p role="alert" className="inline-error">{error || write.error}</p>}
    {result && <p role="status">Fork 已更新到 <Link to={`/repo/${fork.id}?ref=${result.commitSha}`}><code>{result.commitSha}</code></Link>。</p>}
  </section>;
}
