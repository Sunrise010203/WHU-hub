import { useEffect, useRef, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BoundedList, Discussion, IssueLabel, IssueMilestone, MeResponse, PageResult, Repository, User } from '../shared/contracts';
import type { IssueBatchPlanChange, IssueBatchPlanResult, IssueBatchResult } from '../shared/issue-batch';
import { API, ApiFailure, request } from './api';
import { CompactSelect } from './CompactSelect';
import { batchChangeLabel, batchChanges, batchInput, batchNumbers, batchUrl, checkBatchResult, previewBatch, type BatchInput, type BatchPreview, type BatchStep } from './issue-batch-client';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery } from './workflow-write';
import './issue-batch.css';

type BatchIssue = Pick<Discussion, 'number' | 'title'>;
const commands = [
  { value: '', label: '选择操作' },
  { value: 'close', label: '关闭问题' }, { value: 'reopen', label: '重新打开问题' },
  { value: 'add-label', label: '添加标签' }, { value: 'remove-label', label: '移除标签' },
  { value: 'assign', label: '分配负责人' }, { value: 'unassign', label: '移除负责人' },
  { value: 'milestone', label: '设置里程碑' }, { value: 'clear-milestone', label: '清空里程碑' },
  { value: 'content', label: '修改单个问题的标题或正文' },
];
const positive = (id: number) => Number.isSafeInteger(id) && id > 0;
const stateLabel = (state: Discussion['state']) => state === 'open' ? '进行中' : '已关闭';

export function useIssueBatch(me: MeResponse, repo: Repository, isIssue: boolean) {
  const allowed = isIssue && me.mode === 'gitea' && repo.permissions.write && !repo.archived && repo.issuesEnabled !== false;
  const write = useWorkflowWrite(me, repo.id, 'issue-batch', '批量处理');
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<{ issues: BatchIssue[]; revision: number }>({ issues: [], revision: 0 });
  const setIssues = (issues: BatchIssue[]) => setSelection(old => ({ issues, revision: old.revision + 1 }));
  const [reading, setReading] = useState(false);
  const locked = reading || write.busy || !!write.pending;
  return { allowed, open, setOpen, ...selection, setIssues, reading, setReading, write, locked };
}

export function IssueBatch({ me, repo, model }: { me: MeResponse; repo: Repository; model: ReturnType<typeof useIssueBatch> }) {
  const { allowed, open, setOpen, issues, revision, setIssues, reading, setReading, write, locked } = model;
  const client = useQueryClient(), root = `/repos/${repo.id}`;
  const [command, setCommand] = useState(''), [target, setTarget] = useState(''), [scope, setScope] = useState('all'), [page, setPage] = useState(1);
  const [title, setTitle] = useState<string>(), [body, setBody] = useState<string>();
  const [staged, setStaged] = useState<BatchStep[]>([]);
  const [prepared, setPrepared] = useState<{ input: BatchInput; preview: BatchPreview; revision: number }>();
  const [confirm, setConfirm] = useState(false), [notice, setNotice] = useState(''), [error, setError] = useState('');
  const working = useRef(false);
  useWorkflowLeaveGuard(open && (!!prepared || !!staged.length || title !== undefined || body !== undefined), reading || write.busy);

  const numbers = issues.map(issue => issue.number);
  const scopeNumbers = scope === 'all' ? numbers : numbers.filter(number => String(number) === scope);
  const needsLabel = command.endsWith('-label');
  const catalogue = needsLabel ? 'labels' : command === 'assign' || command === 'unassign' ? 'assignees' : command === 'milestone' ? 'milestones' : '';
  const choices = useQuery({
    queryKey: ['issue-batch-targets', me.user!.id, repo.id, catalogue, command === 'unassign' ? scopeNumbers.join(',') : page],
    enabled: allowed && open && !!catalogue && (command !== 'unassign' || !!scopeNumbers.length),
    retry: false, gcTime: 0,
    queryFn: async ({ signal }): Promise<{ items: { value: string; label: string }[]; hasMore: boolean }> => {
      const read = <T,>(path: string) => request<T>(API + root + path, signal, { cache: 'no-store' });
      if (catalogue === 'labels') {
        const result = await read<PageResult<IssueLabel>>('/labels?page=' + page);
        return { items: result.items.filter(label => !label.exclusive && !label.archived && !/\/|::/.test(label.name)).map(label => ({ value: String(label.id), label: label.name })), hasMore: result.hasMore };
      }
      if (catalogue === 'milestones') {
        const result = await read<PageResult<IssueMilestone>>('/milestones?state=all&page=' + page);
        return { items: result.items.map(item => ({ value: String(item.id), label: item.title + (item.state === 'closed' ? '（已关闭）' : '') })), hasMore: result.hasMore };
      }
      const groups = await Promise.all((command === 'unassign' ? scopeNumbers.map(number => `/issues/${number}/assignees`) : ['/assignees']).map(path => read<BoundedList<User>>(path)));
      if (groups.some(group => group.complete !== true)) throw Error('负责人列表不完整。');
      const people = new Map(groups.flatMap(group => group.items.map(user => [user.id, user] as const)));
      return { items: Array.from(people.values(), user => ({ value: String(user.id), label: user.name + ' @' + user.login })), hasMore: false };
    },
  });

  function resetPreview() { setPrepared(undefined); setConfirm(false); setError(''); write.clearError(); }
  // Keep preview and authorization tied to the exact selected Issue numbers, even across pages.
  const liveSteps = staged.map(step => ({ ...step, numbers: step.numbers.filter(number => numbers.includes(number)) })).filter(step => step.numbers.length);
  const current = prepared?.revision === revision ? prepared : undefined;
  useEffect(() => {
    setStaged(old => old.map(entry => ({ ...entry, numbers: entry.numbers.filter(number => issues.some(issue => issue.number === number)) })).filter(entry => entry.numbers.length));
    if (scope !== 'all' && !issues.some(issue => String(issue.number) === scope)) setScope('all');
    setTitle(undefined); setBody(undefined); setConfirm(false);
  }, [issues, scope]);
  function setOperation(value: string) { resetPreview(); setCommand(value); setTarget(''); setPage(1); setTitle(undefined); setBody(undefined); }
  function clear() { setIssues([]); setStaged([]); setScope('all'); setOperation(''); }

  let change: IssueBatchPlanChange | undefined;
  const chosenId = choices.data?.items.some(item => item.value === target) && !choices.error && positive(Number(target)) ? Number(target) : null;
  if (command === 'close' || command === 'reopen') change = { kind: 'state', state: command === 'close' ? 'closed' : 'open' };
  if (needsLabel && chosenId !== null) change = { kind: 'label', action: command === 'add-label' ? 'add' : 'remove', id: chosenId };
  if (catalogue === 'assignees' && chosenId !== null) change = { kind: 'assignee', action: command === 'assign' ? 'add' : 'remove', id: chosenId };
  if (command === 'clear-milestone' || command === 'milestone' && chosenId !== null) change = { kind: 'milestone', id: command === 'clear-milestone' ? null : chosenId };
  const validText = title !== undefined && (!title.trim() || [...title.trim()].length > 200) || body !== undefined && new TextEncoder().encode(body).length > 65536;
  if (command === 'content' && scopeNumbers.length === 1 && !validText && (title !== undefined || body !== undefined)) change = { kind: 'content', ...(title === undefined ? {} : { title: title.trim() }), ...(body === undefined ? {} : { body }) };
  const step = change && scopeNumbers.length ? { numbers: scopeNumbers, change } : undefined;

  function stage() {
    if (!step || locked) return;
    try {
      batchInput(numbers, [...liveSteps, step]);
      setStaged([...liveSteps, step]); setOperation('');
    } catch (failure) { setError(message(failure)); }
  }
  async function preview() {
    if (!allowed || locked || working.current) return;
    resetPreview(); setNotice(''); working.current = true; setReading(true);
    try {
      const input = batchInput(numbers, liveSteps.length ? liveSteps : step ? [step] : []);
      setPrepared({ input, preview: await previewBatch(repo.id, input, me.csrfToken), revision });
    } catch (failure) {
      setError(failure instanceof ApiFailure && failure.code === 'ISSUE_BATCH_PLAN_DISABLED'
        ? '当前环境只开放单项批量操作。可移除计划中的其他项后重新核对。' : message(failure));
    } finally { setReading(false); working.current = false; }
  }
  function refresh() {
    for (const key of ['collaboration', 'issue-metadata', 'issue-links', 'issue-batch-targets', 'workspace-search', 'workspace']) void client.invalidateQueries({ queryKey: [key, me.user!.id] });
  }
  async function apply() {
    if (!allowed || !current || !confirm || locked || working.current || !current.preview.items.some(item => item.willChange)) return;
    const { input, preview } = current, affected = batchNumbers(input);
    setConfirm(false); working.current = true;
    try {
      const result = await write.run<IssueBatchResult | IssueBatchPlanResult>(batchUrl(repo.id, input) + '/apply', { ...input.body, expectedRevision: preview.revision, nonAtomic: true, confirm: true },
        { operation: 'issue-batch', name: affected.map(number => '#' + number).join('、'), batchIssues: affected },
        value => checkBatchResult(value, input, preview));
      setPrepared(undefined);
      if (!result) return;
      const count = result.results.filter(row => row.status === 'changed').length;
      setNotice(`已核对 ${affected.length} 个问题，完成 ${count} 项改动。其余 ${result.results.length - count} 项无需修改。`);
      clear(); refresh();
    } finally { working.current = false; }
  }
  async function recheck(target: { batchIssues?: number[] }) {
    const ids = target.batchIssues;
    if (!ids?.length || ids.length > 20 || new Set(ids).size !== ids.length || ids.some(id => !positive(id))) throw Error('原问题编号无法核验。');
    const observed = await Promise.all(ids.map(number => request<Discussion>(API + root + '/issues/' + number, undefined, { cache: 'no-store' })));
    if (observed.some((item, index) => item?.number !== ids[index] || !['open', 'closed'].includes(item.state) || typeof item.title !== 'string')) throw Error('服务未返回全部原问题。');
    return '当前状态　' + observed.map(item => `#${item.number} ${item.title}（${stateLabel(item.state)}）`).join('、') + '。可打开下方原问题核对正文和属性。';
  }
  if (!allowed && !write.pending || !open && !write.pending) return null;
  const savedNumbers = write.pending?.target.batchIssues;
  return <section className="issue-batch-panel" aria-label="批量处理问题">
    <header className="issue-batch-heading"><h3><ListChecks size={18} aria-hidden="true" />批量处理</h3>
      <div className="collab-actions">{allowed && <span className="muted" aria-live="polite">已选 {issues.length} / 20</span>}
        {open && !write.pending && <button type="button" className="text-link" disabled={locked} onClick={() => { clear(); setNotice(''); setOpen(false); }}>退出批量处理</button>}</div>
    </header>
    {notice && <p className="collab-notice" role="status">{notice}</p>}
    <WorkflowRecovery write={write} noun="批量处理" read={recheck} after={() => { clear(); refresh(); }} />
    {write.pending && !write.busy && savedNumbers?.length && <div className="issue-batch-issue-links">{savedNumbers.map(number => <Link key={number} to={`/repo/${repo.id}/issues/${number}`}>查看 #{number}</Link>)}</div>}
    {allowed && !write.pending && (issues.length ? <>
      <div className="issue-batch-issue-links" aria-label="已选问题">
        {issues.map(issue => <button type="button" key={issue.number} className="text-link" title={issue.title} disabled={locked} aria-label={`取消选择 #${issue.number}`} onClick={() => { resetPreview(); setIssues(issues.filter(item => item.number !== issue.number)); setStaged(liveSteps.map(item => ({ ...item, numbers: item.numbers.filter(number => number !== issue.number) })).filter(item => item.numbers.length)); if (scope === String(issue.number)) setScope('all'); }}>#{issue.number} ×</button>)}
      </div>
      <div className="issue-batch-controls">
        <div><span>作用范围</span><CompactSelect label="批量处理范围" value={scope} disabled={locked} options={[{ value: 'all', label: '全部已选问题' }, ...issues.map(issue => ({ value: String(issue.number), label: `#${issue.number} ${issue.title}` }))]} onChange={value => { resetPreview(); setScope(value); setTarget(''); }} /></div>
        <div><span>操作</span><CompactSelect label="批量操作" value={command} options={commands} disabled={locked} onChange={setOperation} /></div>
        {catalogue && <div><span>目标</span><CompactSelect label="批量操作目标" value={target} disabled={locked || choices.isFetching || !!choices.error} options={[{ value: '', label: choices.isFetching ? '正在读取…' : '选择目标' }, ...(choices.data?.items ?? [])]} onChange={value => { resetPreview(); setTarget(value); }} />
          {choices.data && !choices.data.items.length && <small className="muted">这一页没有可选目标。</small>}
          {(page > 1 || choices.data?.hasMore) && <div className="collab-actions"><button type="button" className="text-link" disabled={locked || page <= 1} onClick={() => { resetPreview(); setTarget(''); setPage(page - 1); }}>上一页目标</button><button type="button" className="text-link" disabled={locked || !choices.data?.hasMore} onClick={() => { resetPreview(); setTarget(''); setPage(page + 1); }}>下一页目标</button></div>}</div>}
      </div>
      {choices.error && !!catalogue && <p className="inline-error" role="alert">{message(choices.error)} <button type="button" className="text-link" disabled={locked} onClick={() => void choices.refetch()}>重读目标</button></p>}
      {command === 'content' && <fieldset disabled={locked} className="issue-batch-content">
        {scopeNumbers.length !== 1 ? <p className="muted">请先在作用范围选择一个问题。</p> : <>
          <label className="workflow-confirm"><input type="checkbox" checked={title !== undefined} onChange={event => { resetPreview(); setTitle(event.target.checked ? issues.find(issue => issue.number === scopeNumbers[0])?.title ?? '' : undefined); }} />修改标题</label>
          {title !== undefined && <input aria-label="新标题" value={title} maxLength={200} onChange={event => { resetPreview(); setTitle(event.target.value); }} />}
          <label className="workflow-confirm"><input type="checkbox" checked={body !== undefined} onChange={event => { resetPreview(); setBody(event.target.checked ? '' : undefined); }} />替换正文</label>
          {body !== undefined && <textarea aria-label="新正文" rows={4} value={body} placeholder="输入完整的新正文，留空将清空原正文" onChange={event => { resetPreview(); setBody(event.target.value); }} />}
          {validText && <p className="inline-error" role="alert">标题不能为空，正文最多 64 KiB。</p>}
        </>}
      </fieldset>}
      {!!liveSteps.length && <ol className="issue-batch-plan" aria-label="已加入的操作">
        {liveSteps.map((entry, index) => <li key={index}><span>{batchChangeLabel(entry.change)} <small>{entry.numbers.map(number => '#' + number).join('、')}</small></span>
          <button type="button" className="text-link" disabled={locked} aria-label={`移除第 ${index + 1} 项操作`} onClick={() => { resetPreview(); setStaged(liveSteps.filter((_, i) => i !== index)); }}>移除</button></li>)}
      </ol>}
      <div className="collab-actions">
        <button type="button" className="button secondary" disabled={locked || !step} onClick={stage}>加入批量计划</button>
        <button type="button" className="button primary" disabled={locked || (!liveSteps.length && !step) || !!(liveSteps.length && command)} onClick={() => void preview()}>{liveSteps.length ? '核对批量计划' : '核对批量修改'}</button>
      </div>
      {liveSteps.length > 0 && command && <p className="muted">请加入当前操作，或将「操作」改回「选择操作」，再核对计划。</p>}
      {current && <section className="issue-batch-preview" aria-label="批量修改预览">
        <h4>逐条核对修改</h4><p className="muted">系统会逐条处理。中途中断时，已完成的改动会保留。</p>
        <ul>{current.preview.items.map(item => <li key={item.id}><strong>#{item.number} {item.title}</strong><small>{stateLabel(item.state)}</small>
          <ul>{batchChanges(current.preview, item).map((job, index) => <li key={index}><span>{batchChangeLabel(job.change, job.target?.display)}</span>{!job.willChange && <small>无需修改</small>}
            {job.willChange && job.change.kind === 'milestone' && <small>原里程碑 {item.milestone?.title || '未设置'}</small>}
            {job.willChange && job.change.kind === 'content' && <details><summary>核对新旧内容</summary>
              {job.change.title !== undefined && <p>新标题　{job.change.title}</p>}
              {job.change.body !== undefined && <><p>原正文</p><pre>{'body' in item && typeof item.body === 'string' ? item.body || '（空）' : '（空）'}</pre><p>新正文</p><pre>{job.change.body || '（空）'}</pre></>}
            </details>}
          </li>)}</ul>
        </li>)}</ul>
        {current.preview.items.some(item => item.willChange) ? <>
          <label className="workflow-confirm"><input type="checkbox" checked={confirm} disabled={locked} onChange={event => setConfirm(event.target.checked)} />我已核对，确认逐条处理以上修改</label>
          <button type="button" className="button primary" disabled={!confirm || locked} onClick={() => void apply()}>确认批量处理</button>
        </> : <p role="status">所选问题已符合目标，无需提交。</p>}
      </section>}
    </> : <p className="muted">从下方勾选问题，可以跨页选择，最多 20 个。</p>)}
    {reading && <p role="status">正在核对所选问题…</p>}
    {write.busy && <p role="status">正在提交并核对结果…</p>}
    {(error || write.error) && <p role="alert" className="inline-error">{error || write.error}</p>}
  </section>;
}

const message = (error: unknown) => error instanceof Error ? error.message : '暂时无法完成批量处理。';
