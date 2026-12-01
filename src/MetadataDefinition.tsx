import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Repository } from '../shared/contracts';
import { ApiFailure } from './api';
import { checkDefinition, definitionPayload, draftFrom, readDefinition, sameDefinition, type DefinitionKind, type DefinitionDraft } from './metadata-management-client';
import { useWorkflowLeaveGuard, useWorkflowWrite } from './workflow-write';
import './metadata-management.css';

type RowAction = { id: number; operation: 'edit' | 'delete'; name: string };

export function DefinitionFields({ kind, advanced, draft, change }: { kind: DefinitionKind; advanced: boolean; draft: DefinitionDraft; change: (draft: DefinitionDraft) => void }) {
  const set = <K extends keyof DefinitionDraft>(key: K, value: DefinitionDraft[K]) => change({ ...draft, [key]: value });
  return <>
    <label>{kind === 'label' ? '标签名称' : '里程碑标题'}<input value={draft.name} onChange={event => set('name', event.target.value)} required /></label>
    <label>{kind === 'label' ? '标签说明' : '里程碑说明'}<textarea rows={3} value={draft.description} onChange={event => set('description', event.target.value)} /></label>
    {kind === 'milestone' ? <label>截止日期<input type="date" min="1970-01-01" max="9999-12-31" value={draft.dueDate} onChange={event => set('dueDate', event.target.value)} /></label> :
      <><label>标签颜色<input value={draft.color} onChange={event => set('color', event.target.value)} placeholder="3178c6" maxLength={6} /></label>
        {advanced && <div className="definition-options">
          <label className="workflow-confirm"><input type="checkbox" checked={draft.exclusive} onChange={event => set('exclusive', event.target.checked)} />互斥标签</label>
          <label className="workflow-confirm"><input type="checkbox" checked={draft.archived} onChange={event => set('archived', event.target.checked)} />归档标签</label>
          {draft.exclusive && <small>同一前缀下的互斥标签会替换已有标签，例如「进度/待核对」。</small>}
        </div>}
      </>}
  </>;
}

export default function MetadataDefinition({ accountId, repo, kind, action, write, disabled, done, close }: {
  accountId: number; repo: Repository; kind: DefinitionKind; action: RowAction; write: ReturnType<typeof useWorkflowWrite>;
  disabled?: boolean; done: (message: string) => void; close: () => void;
}) {
  const { id, operation, name } = action;
  const noun = kind === 'label' ? '标签' : '里程碑', deleting = operation === 'delete';
  const [draft, setDraft] = useState<DefinitionDraft>(), [dirty, setDirty] = useState(false);
  const [confirmation, setConfirmation] = useState(''), [stale, setStale] = useState(false), [compared, setCompared] = useState(false);
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['metadata-definition', accountId, repo.id, kind, id, operation],
    queryFn: ({ signal }) => readDefinition(repo.id, kind, id, signal),
    retry: false, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (data) setDraft(current => current ?? draftFrom(data.basis));
  }, [data]);
  useWorkflowLeaveGuard(dirty && !write.pending, write.busy);
  const locked = disabled || write.busy || !!write.pending || isFetching || !!error || stale;
  const current = data ? draftFrom(data.basis) : undefined;
  const payload = draft && data && definitionPayload(kind, draft, data.advanced);
  const unchanged = payload && data && sameDefinition(data.basis, payload);
  const milestone = data?.basis && 'milestone' in data.basis ? data.basis.milestone : undefined;

  function updateDraft(next: DefinitionDraft) { setDraft(next); setDirty(true); setConfirmation(''); }
  async function reload() {
    setConfirmation(''); write.clearError();
    const latest = await refetch();
    if (!latest.isSuccess) return;
    setStale(false); setCompared(dirty);
    if (!dirty) setDraft(draftFrom(latest.data.basis));
  }
  async function submit() {
    if (locked || !data || !current || confirmation !== data.basis.revision || !deleting && (!payload || unchanged)) return;
    const input = { expectedRevision: data.basis.revision, confirm: true, nonAtomic: true };
    const marker = { operation, name: `#${id} ${current.name}`, number: id, reference: data.advanced ? 'advanced' : 'ordinary' };
    setConfirmation('');
    const result = await write.run<{ id: number; deleted: boolean; nonAtomic: boolean } | typeof data.basis>(deleting ? (kind === 'milestone'
      ? data.path.replace(/\/management$/, '/delete') : data.path + '/delete') : data.path,
      deleting ? { ...input, confirmDetach: true } : { ...input, ...payload }, marker, value => {
        if (deleting) return 'deleted' in value && value.id === id && value.deleted === true && value.nonAtomic === true;
        const basis = checkDefinition(value as typeof data.basis, kind, id);
        return !!payload && sameDefinition(basis, payload) && (!milestone || 'milestone' in basis && basis.milestone.state === milestone.state
          && basis.milestone.openIssues === milestone.openIssues && basis.milestone.closedIssues === milestone.closedIssues);
      }, deleting ? 'POST' : 'PATCH');
    if (!result) return;
    setDirty(false);
    done(deleting ? `已删除${noun} #${id}。` : `已保存${noun} #${id}。`);
  }
  useEffect(() => {
    if (write.failure instanceof ApiFailure && write.failure.status === 409 && !write.pending) setStale(true);
  }, [write.failure, write.pending]);

  return <section className="definition-panel" aria-label={(deleting ? '删除' : '编辑') + noun}>
    <header><h3>{deleting ? '删除' : '编辑'}{noun} #{id} · {current?.name || name}</h3>
      <button type="button" className="text-link" disabled={write.busy || !!write.pending} onClick={close}>取消{deleting ? '删除' : '编辑'}</button></header>
    {isFetching && <p role="status">正在核对当前{noun}…</p>}
    {error && <p role="alert" className="inline-error">{error instanceof Error ? error.message : '读取失败。'}</p>}
    {stale && <p role="status">服务器记录已更新。重新读取后，可核对保留的草稿再确认。</p>}
    {(stale || !!error) && <button type="button" className="button secondary" disabled={isFetching || write.busy} onClick={() => void reload()}>重新读取当前{noun}</button>}
    {compared && current && !error && !isFetching && <div className="definition-current">
      <p><strong>服务器当前记录</strong> {current.name} · {current.description || '无说明'}</p>
      <p>{kind === 'milestone' ? `截止日期 ${current.dueDate || '未设置'}` : `颜色 #${current.color} · ${current.exclusive ? '互斥' : '普通'} · ${current.archived ? '已归档' : '可用'}`}</p>
      <button type="button" className="text-link" onClick={() => { setDraft(current); setDirty(false); setCompared(false); setConfirmation(''); }}>采用服务器版本</button>
    </div>}
    {data && current && draft && !error && <fieldset className="definition-fields" disabled={locked}>
      {deleting ? <div className="definition-delete-note">
        <p>删除会解除这个{noun}与所有问题的关联。问题本身和讨论内容会保留。</p>
        {milestone && <p>当前计数 · 未解决 {milestone.openIssues} · 已解决 {milestone.closedIssues}</p>}
      </div> : <DefinitionFields kind={kind} advanced={data.advanced} draft={draft} change={updateDraft} />}
      {!deleting && !payload && <p className="muted">{kind === 'label' ? '请核对名称、说明及 6 位十六进制颜色。' : '请核对标题、说明和截止日期。'}</p>}
      <label className="workflow-confirm"><input type="checkbox" checked={confirmation === data.basis.revision}
        onChange={event => setConfirmation(event.target.checked ? data.basis.revision : '')} />{deleting ? `我确认删除并解除全部${noun}关联` : `我确认保存此${noun}的修改`}</label>
      <button type="button" className={deleting ? 'button secondary definition-danger' : 'button primary'}
        disabled={confirmation !== data.basis.revision || !deleting && (!payload || unchanged)} onClick={() => void submit()}>
        {deleting ? `确认删除${noun}` : `保存${noun}修改`}
      </button>
    </fieldset>}
  </section>;
}
