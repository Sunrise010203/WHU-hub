import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Discussion, MeResponse, Repository } from '../shared/contracts';
import type { DependencyNode } from '../shared/issue-dependencies';
import type { RelationType } from '../shared/issue-relations';
import { API, ApiFailure, post, request } from './api';
import { CompactSelect } from './CompactSelect';
import { validKeyword, validSearchId } from './search-workspace-api';
import { checkGraphRecovery, checkOperation, checkPlan, chooseKey, findGraphSubject, graphEdits, graphNames, nodeLink, nodeName, readGraph,
  readLegacyDependencies, recordedEdits, relationNames, searchLinkTargets, uuid, writeRoot, type GraphContext, type GraphMode, type GraphPlan,
  type GraphSubject, type LinkChoice } from './issue-links-client';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery, type WorkflowTarget } from './workflow-write';
import './issue-links.css';

const errorText = (error: unknown) => error instanceof Error ? error.message : '暂时无法读取讨论关系。';
const relationOptions = (['related', 'parent', 'duplicate'] as const).map(value => ({ value, label: relationNames[value] }));
const kindOptions = [{ value: 'issue', label: 'Issue' }, { value: 'pull', label: 'PR' }];
const stateName = { open: '进行中', closed: '已关闭' };
const stepName = { verified: '已核验', unchanged: '无需变更', unknown: '待核对', not_dispatched: '尚未派发' };
const submissionName = { completed: '已完成', stopped: '已停止', unknown: '结果待核对' };
const sameSubject = (s: GraphSubject, n: DependencyNode) => s.repo.id === n.repository_id && s.number === n.number && s.kind === n.kind;
const description = (mode: GraphMode, c: LinkChoice) => (c.action === 'add' ? '添加' : '移除') +
  (mode === 'dependencies' ? '依赖' : '「' + relationNames[c.type!] + '」');

export default function IssueLinks({ me, repo, item, kind, blocked }: {
  me: MeResponse; repo: Repository; item: Discussion; kind: 'issue' | 'pull'; blocked: boolean;
}) {
  const relationWrite = useWorkflowWrite(me, repo.id, 'issue-links-relations-' + kind + '-' + item.number, '关系变更');
  const dependencyWrite = useWorkflowWrite(me, repo.id, 'issue-links-dependencies-' + kind + '-' + item.number, '依赖变更');
  const [open, setOpen] = useState(!!(relationWrite.pending || dependencyWrite.pending));
  const [mode, setMode] = useState<GraphMode>(dependencyWrite.pending && !relationWrite.pending ? 'dependencies' : 'relations');
  if (me.mode !== 'gitea' || !repo.permissions.read) return null;
  const subject = { repo, number: item.number, kind };
  return <details className="collab-section issue-links" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>关系与依赖{(relationWrite.pending || dependencyWrite.pending) && ' · 待核对'}</summary>
    {open && <div className="collab-actions issue-links-modes" role="group" aria-label="关系类型">
      {(['relations', 'dependencies'] as const).map(value =>
        <button className="button secondary small" type="button" key={value} aria-pressed={mode === value} onClick={() => setMode(value)}>
          {graphNames[value]}
        </button>)}
    </div>}
    <GraphPane mode="relations" me={me} title={item.title} subject={subject} active={open && mode === 'relations'} blocked={blocked} write={relationWrite} />
    <GraphPane mode="dependencies" me={me} title={item.title} subject={subject} active={open && mode === 'dependencies'} blocked={blocked} write={dependencyWrite} />
  </details>;
}

function GraphPane({ mode, me, title, subject, active, blocked, write }: {
  mode: GraphMode; me: MeResponse; title: string; subject: GraphSubject; active: boolean; blocked: boolean; write: ReturnType<typeof useWorkflowWrite>;
}) {
  const client = useQueryClient(), { repo, number, kind } = subject;
  const [choices, setChoices] = useState<LinkChoice[]>([]), [plan, setPlan] = useState<GraphPlan>();
  const [selected, setSelected] = useState<DependencyNode>(), [relType, setRelType] = useState<RelationType>('related');
  const [candidateKind, setCandidateKind] = useState<GraphSubject['kind']>('issue'), [keyword, setKeyword] = useState('');
  const [finding, setFinding] = useState<{ q: string; page: number; kind: GraphSubject['kind'] }>();
  const [reading, setReading] = useState(false), [confirm, setConfirm] = useState(false);
  const [status, setStatus] = useState(''), [error, setError] = useState('');
  const previewLock = useRef(false);
  const noun = graphNames[mode] + '变更';
  const root = writeRoot(subject, mode);
  const writable = repo.permissions.write && !repo.archived && (kind === 'issue' ? repo.issuesEnabled !== false : repo.pullsEnabled !== false);
  const locked = blocked || reading || write.busy || !!write.pending || !!plan;
  useWorkflowLeaveGuard(active && !!choices.length && !write.pending, write.busy);

  const legacy = useQuery({
    queryKey: ['issue-links', me.user?.id, repo.id, kind, number, 'legacy'],
    queryFn: ({ signal }) => readLegacyDependencies(subject, signal), enabled: active && mode === 'dependencies' && kind === 'issue',
    retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const find = useQuery({
    queryKey: ['issue-links', me.user?.id, repo.id, kind, number, title, 'identity'],
    queryFn: async ({ signal }) => (await findGraphSubject(subject, title, signal)) ?? null,
    enabled: active && !legacy.data && !selected, retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const self = find.data || (legacy.data ? {
    id: legacy.data.issueId, number, repository_id: repo.id, repository: repo.name, owner: repo.owner, kind, title, state: 'open' as const,
  } : undefined);
  const target = selected || self;
  const graph = useQuery({
    queryKey: ['issue-links', me.user?.id, repo.id, kind, number, mode, target?.id],
    queryFn: ({ signal }) => readGraph(subject, mode, target!, signal),
    enabled: active && !!target, retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const candidates = useQuery({
    queryKey: ['issue-links', me.user?.id, repo.id, kind, number, mode, 'candidate', finding],
    queryFn: ({ signal }) => searchLinkTargets(finding!.kind, finding!.q, finding!.page, signal),
    enabled: active && writable && !!finding, retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });

  function clear() { setPlan(undefined); setConfirm(false); setError(''); setStatus(''); write.clearError(); }
  function search(event: FormEvent) {
    event.preventDefault();
    if (locked || !validKeyword(keyword)) return;
    setSelected(undefined);
    const next = { q: keyword.trim(), page: 1, kind: candidateKind };
    if (finding?.q === next.q && finding.page === next.page && finding.kind === next.kind) void candidates.refetch();
    setFinding(next);
    clear();
  }
  function queue(choice: LinkChoice) {
    if (!writable || locked || sameSubject(subject, choice.target) || choices.length >= 20 ||
        choices.some(existing => chooseKey(existing) === chooseKey(choice))) return;
    clear();
    setChoices([...choices, choice]);
  }
  async function prepare() {
    if (!writable || locked || previewLock.current || !choices.length) return;
    previewLock.current = true; setReading(true); clear();
    try {
      const next = checkPlan(await post(API + root + '/preview', me.csrfToken, { edits: graphEdits(subject, choices) }), subject, mode, choices);
      setPlan(next);
    } catch (e) { setError(errorText(e)); }
    finally { previewLock.current = false; setReading(false); }
  }
  async function apply() {
    if (!writable || blocked || !plan || !confirm || write.pending || write.busy || !plan.items.some(i => i.willChange)) return;
    const operationId = crypto.randomUUID(), issueId = plan.items[0].context.data.issue.id, entries = recordedEdits(plan);
    const result = await write.run(root + '/apply', { operationId, edits: graphEdits(subject, choices), expectedRevision: plan.revision,
      confirm: true, nonAtomic: true }, { operation: mode, name: noun + ' · #' + number, number, reference: operationId,
      discussionNativeId: issueId, graphEdits: entries }, raw => checkOperation(raw, operationId, subject, mode, issueId, entries).state === 'completed');
    setPlan(undefined); setConfirm(false);
    if (result) {
      setChoices([]); setStatus(noun + '已完成。');
      void client.invalidateQueries({ queryKey: ['issue-links', me.user?.id] });
    }
  }
  async function reconcile(marker: WorkflowTarget) {
    if (marker.operation !== mode || marker.number !== number || !uuid(marker.reference) || !validSearchId(marker.discussionNativeId) || !marker.graphEdits) {
      throw Error('缺少可核验的原操作编号或目标。');
    }
    const raw = await request(API + root + '/operations/' + marker.reference, undefined, { cache: 'no-store' });
    const { operation, targets } = checkGraphRecovery(raw, marker.reference, subject, mode, marker.discussionNativeId, marker.graphEdits);
    return '原操作' + submissionName[operation.state] + '。' +
      operation.steps.map((step, i) => nodeName(targets[i]) + ' · ' + stepName[step.status]).join('；') + '。';
  }
  const stale = write.failure instanceof ApiFailure && write.failure.status === 409;
  const activeContext = graph.data;

  return <div className="issue-links-pane" hidden={!active}>
    {(graph.isFetching || !target && find.isFetching) && <p role="status">正在读取{graphNames[mode]}…</p>}
    {activeContext ? <GraphList context={activeContext} writable={writable} locked={locked} queue={queue} /> :
      mode === 'dependencies' && legacy.data ? <><p className="muted">项目内已有依赖</p>
        <NodeGroup title="依赖于" rows={legacy.data.depends} /><NodeGroup title="阻塞" rows={legacy.data.blocks} /></> : null}
    {graph.error && <p className="muted" role="status">{errorText(graph.error)}{' '}
      <button type="button" className="text-link" disabled={graph.isFetching} onClick={() => void graph.refetch()}>重读{graphNames[mode]}</button>
    </p>}
    {target === undefined && !find.isFetching && !legacy.data && active &&
      <p className="muted">暂未定位当前条目的关系。{writable ? '可以先搜索并选择目标。' : ''}</p>}
    {writable && <form onSubmit={search} className="issue-links-search">
      <label>搜索目标<CompactSelect label="目标类型" value={candidateKind} options={kindOptions} disabled={locked}
        onChange={v => { setCandidateKind(v as GraphSubject['kind']); setFinding(undefined); setSelected(undefined); }} /></label>
      <label className="issue-links-keyword">关键词<input value={keyword} disabled={locked} onChange={e => setKeyword(e.target.value)} /></label>
      <button type="submit" className="button secondary small" disabled={locked || !validKeyword(keyword)}>搜索目标</button>
    </form>}
    {writable && finding && candidates.isPending && <p role="status">正在搜索目标…</p>}
    {candidates.error && <p className="inline-error" role="alert">{errorText(candidates.error)}</p>}
    {writable && candidates.data && <div className="issue-links-matches">
      {candidates.data.rows.filter(row => !sameSubject(subject, row)).map(row =>
        <button key={row.id} type="button" className="text-link" aria-pressed={selected?.id === row.id} disabled={locked}
          onClick={() => { clear(); setSelected(row); }}>{nodeName(row)}</button>)}
      {!candidates.data.rows.some(row => !sameSubject(subject, row)) && <p className="muted">此页没有其他匹配项。</p>}
      {(finding!.page > 1 || candidates.data.next) && <div className="collab-actions">
        <button type="button" className="button secondary small" disabled={locked || finding!.page <= 1}
          onClick={() => setFinding({ ...finding!, page: finding!.page - 1 })}>上一页目标</button>
        <button type="button" className="button secondary small" disabled={locked || !candidates.data.next}
          onClick={() => setFinding({ ...finding!, page: finding!.page + 1 })}>下一页目标</button>
      </div>}
    </div>}
    {writable && selected && <div className="issue-links-selection">
      <p>已选 <strong>{nodeName(selected)}</strong></p>
      <div className="collab-actions">
        {mode === 'relations' && <CompactSelect label="关联方式" value={relType} options={relationOptions} disabled={locked}
          onChange={v => setRelType(v as RelationType)} />}
        <button type="button" className="button secondary small" disabled={locked || choices.length >= 20 ||
          choices.some(c => chooseKey(c) === chooseKey({ target: selected, action: 'add', ...(mode === 'relations' ? { type: relType } : {}) }))}
          onClick={() => queue({ target: selected, action: 'add', ...(mode === 'relations' ? { type: relType } : {}) })}>加入{graphNames[mode]}变更</button>
      </div>
    </div>}
    {!!choices.length && <div className="discussion-conflict">
      <h4>待核对{noun} · {choices.length}</h4>
      <ul className="issue-link-items">{choices.map(c => <li key={chooseKey(c)}><span>{description(mode, c)} · {nodeName(c.target)}</span>
        <button type="button" className="text-link" disabled={locked} onClick={() => {
          clear(); setChoices(choices.filter(e => chooseKey(e) !== chooseKey(c)));
        }}>移出清单</button></li>)}</ul>
      {!plan && <button type="button" className="button secondary small" disabled={locked || !writable}
        onClick={() => void prepare()}>{reading ? '正在核对…' : '核对' + noun}</button>}
    </div>}
    {plan && <div className="discussion-conflict">
      <h4>确认{noun}</h4>
      <ul>{plan.items.map(({ choice, willChange }) =>
        <li key={chooseKey(choice)}>{description(mode, choice)} · {nodeName(choice.target)} · {willChange ? '将修改' : '无需变更'}</li>)}</ul>
      {plan.items.some(item => item.willChange) && <label className="workflow-confirm">
        <input type="checkbox" checked={confirm} disabled={write.busy} onChange={e => setConfirm(e.target.checked)} />我已核对变更清单
      </label>}
      <div className="collab-actions"><button type="button" className="button primary" disabled={blocked || !confirm || write.busy || !!write.pending || !writable}
        onClick={() => void apply()}>确认{noun}</button>
        <button type="button" className="button secondary" disabled={write.busy} onClick={clear}>返回修改清单</button></div>
    </div>}
    {status && <p role="status">{status}</p>}
    {(error || write.error) && <p className="inline-error" role="alert">{error || write.error}{stale ? ' 已保留清单，请重新核对。' : ''}</p>}
    <WorkflowRecovery write={write} read={reconcile} noun={noun} after={() => {
      setChoices([]); clear(); void client.invalidateQueries({ queryKey: ['issue-links', me.user?.id] });
    }} />
  </div>;
}

function NodeGroup({ title, rows, remove }: { title: string; rows: DependencyNode[]; remove?: (row: DependencyNode) => void }) {
  if (!rows.length) return <p className="muted">{title} · 无</p>;
  return <div className="issue-link-group"><strong>{title} · {rows.length}</strong>
    <ul className="issue-link-items">{rows.map(row => <li key={row.id}>
      <Link to={nodeLink(row)}>{nodeName(row)}</Link><small>{stateName[row.state]}</small>
      {remove && <button type="button" className="text-link" onClick={() => remove(row)}>移除依赖</button>}
    </li>)}</ul>
  </div>;
}

function GraphList({ context, writable, locked, queue }: { context: GraphContext; writable: boolean; locked: boolean; queue: (v: LinkChoice) => void }) {
  if (context.mode === 'dependencies') {
    const { data } = context;
    return <>
      <NodeGroup title="依赖于" rows={data.dependencies} remove={writable && !locked && data.dependencies_enabled ?
        target => queue({ target, action: 'remove' }) : undefined} />
      <NodeGroup title="阻塞" rows={data.blocks} />
    </>;
  }
  const { data } = context, id = data.issue.id;
  const inbound = { parent: '下级条目', duplicate: '被标记为此条目的重复项', related: '相关条目' };
  const outbound = { parent: '上级条目', duplicate: '重复于', related: '相关条目' };
  return <div className="issue-link-group">
    {!data.relations.length && <p className="muted">暂无关系。</p>}
    {data.children.total > 0 && <p className="muted">下级条目 {data.children.total} · {data.children.open} 项进行中</p>}
    <ul className="issue-link-items">{data.relations.map(edge => {
      const fromHere = edge.source.id === id, other = fromHere ? edge.target : edge.source;
      return <li key={[edge.type, edge.source.id, edge.target.id].join(':')}>
        <small>{(fromHere ? outbound : inbound)[edge.type]}</small><Link to={nodeLink(other)}>{nodeName(other)}</Link>
        {writable && !locked && (fromHere || edge.type === 'related') &&
          <button type="button" className="text-link" onClick={() => queue({ target: other, action: 'remove', type: edge.type })}>移除此关系</button>}
      </li>;
    })}</ul>
  </div>;
}
