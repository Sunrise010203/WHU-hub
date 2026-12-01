import { useRef, useState } from 'react';
import type { BoundedList, IssueLabel, MeResponse, PageResult, Repository } from '../shared/contracts';
import type { IssueLabelChangePreview, IssueLabelChangeResult, RepositoryLabelCatalogSnapshot } from '../shared/issue-advanced-labels';
import { checkedPage, positiveId, usePrivateRead } from './admin-reads';
import { API, post, request } from './api';
import { checkBindingPlan, checkBindingResult, validBoundLabels, type LabelBinding, type LabelBindingPlan } from './issue-label-binding';
import { checkLabelCatalog, featureOff, labelCatalogUnavailable, ordinaryLabel, validLabel } from './metadata-management-client';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery, type WorkflowTarget } from './workflow-write';
import './metadata-management.css';

export default function IssueAdvancedLabels({ me, repo, number, current, blocked, write, changed }: {
  me: MeResponse; repo: Repository; number: number; current?: IssueLabel[]; blocked: boolean;
  write: ReturnType<typeof useWorkflowWrite>; changed: () => void;
}) {
  const [open, setOpen] = useState(!!write.pending), [page, setPage] = useState(1);
  const [plan, setPlan] = useState<LabelBindingPlan>(), [confirmed, setConfirmed] = useState(false);
  const [reading, setReading] = useState(false), [error, setError] = useState(''), [result, setResult] = useState('');
  const lock = useRef(false);
  const root = `/repos/${repo.id}`, issueLabels = root + `/issues/${number}/labels`;
  const writable = repo.permissions.write && !repo.archived && repo.issuesEnabled !== false;
  const catalog = usePrivateRead<RepositoryLabelCatalogSnapshot>(me, root + '/labels/catalog', value => checkLabelCatalog(value, repo), open && writable && me.mode === 'gitea');
  const fallback = repo.ownerType === 'individual' && labelCatalogUnavailable(catalog.error);
  const ordinary = usePrivateRead<PageResult<IssueLabel>>(me, root + '/labels?page=' + page, value => checkedPage(value, page, validLabel, label => label.id),
    open && writable && fallback);
  const inherited = catalog.data?.items;
  const local = ordinary.data?.items ?? [];
  const knownRows = fallback ? [...new Map([...local, ...(current ?? [])].map(label => [label.id, label])).values()] : [];
  const choices = inherited ? inherited.filter(row => row.source.kind === 'organization' || !ordinaryLabel(row.label))
    : knownRows.filter(label => !ordinaryLabel(label)).map(label => ({ label, source: { kind: 'repository' as const, id: repo.id } }));
  const locked = blocked || reading || write.busy || !!write.pending;
  const seen = current && validBoundLabels(current) ? new Set(current.map(label => label.id)) : undefined;
  const pending = !!write.pending;
  useWorkflowLeaveGuard(!!plan && !pending, write.busy);

  function reset() { setPlan(undefined); setConfirmed(false); setError(''); write.clearError(); }
  function reload() { reset(); catalog.refresh(); ordinary.refresh(); }
  async function prepare(target: LabelBinding) {
    if (!writable || locked || lock.current) return;
    reset(); setResult(''); setReading(true); lock.current = true;
    try {
      const preview = await post<IssueLabelChangePreview>(API + issueLabels + '/preview', me.csrfToken, { labelId: target.label.id, operation: target.operation });
      setPlan(checkBindingPlan(preview, target));
    } catch (failure) { setError(failure instanceof Error ? failure.message : '读取预览失败。'); }
    finally { setReading(false); lock.current = false; }
  }
  async function apply() {
    if (!plan || !confirmed || locked || lock.current || !writable) return;
    const { preview } = plan;
    setConfirmed(false); lock.current = true;
    const input = { labelId: preview.label.id, operation: preview.operation, expectedRevision: preview.revision, confirm: true, nonAtomic: true };
    try {
      const saved = await write.run<IssueLabelChangeResult>(issueLabels + '/apply', input,
        { operation: preview.operation, name: `问题 #${number} · ${preview.label.name}`, number, reference: String(preview.label.id) },
        value => checkBindingResult(value, plan));
      setPlan(undefined);
      if (saved) {
        setResult(preview.operation === 'add' ? `已添加「${preview.label.name}」。` : `已移除「${preview.label.name}」。`);
        changed();
      }
    } finally { lock.current = false; }
  }
  async function recover(marker: WorkflowTarget) {
    const id = Number(marker.reference);
    if (marker.number !== number || !positiveId(id) || !['add', 'remove'].includes(marker.operation)) throw Error('原问题及标签编号无法核验。');
    const record = await request<BoundedList<IssueLabel>>(API + issueLabels, undefined, { cache: 'no-store' });
    if (record?.complete !== true || !validBoundLabels(record.items)) throw Error('当前标签列表不完整。');
    const target = record.items.find(label => label.id === id);
    return `问题 #${number} ${target ? '当前关联「' + target.name + '」' : '当前未关联原标签 #' + id}。全部当前标签为 ${record.items.map(label => label.name).join('、') || '无'}。`;
  }
  const willChange = plan && (plan.preview.operation === 'add'
    ? !plan.preview.labels.some(label => label.id === plan.preview.label.id) : plan.removed.length > 0);
  if (!writable && !pending) return null;
  return <details className="metadata-editor advanced-label-binding" open={open || pending} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>互斥与组织标签{pending && ' · 待核对'}</summary>
    {open || pending ? <div className="advanced-label-content">
      <WorkflowRecovery write={write} noun="标签绑定" read={recover} after={() => { reset(); changed(); }} />
      {blocked && <p className="metadata-hint">请先保存或清除其他问题属性的改动。</p>}
      {!pending && writable && <>
        {(catalog.loading || ordinary.loading || reading) && <p role="status">正在读取标签…</p>}
        {catalog.error && !fallback && <p className="metadata-hint">{featureOff(catalog.error, 'ISSUE_ADVANCED_LABELS_DISABLED') ? '当前环境暂未开放高级标签。' :
          labelCatalogUnavailable(catalog.error) ? '当前项目未能核实组织标签的来源。' : catalog.error instanceof Error ? catalog.error.message : '无法读取标签目录。'}</p>}
        {ordinary.error && <p role="alert" className="inline-error">{ordinary.error instanceof Error ? ordinary.error.message : '无法读取项目标签。'}</p>}
        <button type="button" className="text-link" disabled={locked || catalog.loading || ordinary.loading} onClick={reload}>刷新标签目录</button>
        {!catalog.loading && !ordinary.loading && (inherited || ordinary.data) && (!choices.length ? <p className="metadata-hint">这一页没有互斥或组织标签。</p> :
          <ul className="advanced-label-choices">{choices.map(({ label, source }) => {
            const bound = seen?.has(label.id), operation = bound ? 'remove' : 'add';
            return <li key={label.id}>
              <span><i className="definition-label-color" style={{ backgroundColor: '#' + label.color }} />{label.name}
                <small>{source.kind === 'organization' ? '组织继承' : '项目标签'}{label.exclusive ? ' · 互斥' : ''}{label.archived ? ' · 已归档' : ''}</small></span>
              <button type="button" className="button secondary small" disabled={locked || !!plan || !seen || !bound && label.archived}
                onClick={() => void prepare({ label, operation })}>{bound ? '核对移除' : '核对添加'} {label.name}</button></li>;
          })}</ul>)}
        {fallback && ordinary.data && (ordinary.data.hasMore || page > 1) && <div className="collab-actions">
          <button type="button" className="text-link" disabled={locked || !!plan || page <= 1} onClick={() => setPage(page - 1)}>上一页高级标签</button>
          <span>第 {page} 页</span>
          <button type="button" className="text-link" disabled={locked || !!plan || !ordinary.data.hasMore} onClick={() => setPage(page + 1)}>下一页高级标签</button>
        </div>}
        {plan && <section className="definition-current" aria-label="标签变更预览">
          <h4>{plan.preview.operation === 'add' ? '添加' : '移除'}「{plan.preview.label.name}」</h4>
          {plan.removed.length > 0 && <p>将移除 {plan.removed.map(label => label.name).join('、')}</p>}
          <p>提交后标签 {plan.result.map(label => label.name).join('、') || '无'}</p>
          {willChange ? <>
            <label className="workflow-confirm"><input type="checkbox" checked={confirmed} disabled={locked} onChange={event => setConfirmed(event.target.checked)} />我已核对标签变更</label>
            <button type="button" className="button primary small" disabled={locked || !confirmed} onClick={() => void apply()}>确认修改标签</button>
          </> : <p className="metadata-hint">标签已符合预期，无需提交。</p>}
          <button type="button" className="text-link" disabled={locked} onClick={reset}>取消预览</button>
        </section>}
      </>}
      {result && <p role="status">{result}</p>}
      {(error || write.error) && <p className="inline-error" role="alert">{error || write.error}</p>}
    </div> : null}
  </details>;
}
