import { useState } from 'react';
import type { IssueLabel, PageResult, Repository } from '../shared/contracts';
import { checkedPage } from './admin-reads';
import { API, request } from './api';
import { DefinitionFields } from './MetadataDefinition';
import { checkDefinition, definitionPayload, draftFrom, readDefinition, sameDefinition, validLabel } from './metadata-management-client';
import { useWorkflowLeaveGuard, useWorkflowWrite, type WorkflowTarget } from './workflow-write';

export async function recoverLabelCreation(repo: Repository, target: WorkflowTarget) {
  if (target.reference !== 'advanced' || target.operation !== 'create' || typeof target.name !== 'string' || !target.name) throw Error('原标签名称无法核验。');
  const matches: IssueLabel[] = [], seen = new Set<number>();
  let hasMore = true, page = 1;
  for (; page <= 10 && hasMore; page++) {
    const result = checkedPage(await request<PageResult<IssueLabel>>(API + `/repos/${repo.id}/labels?page=${page}`, undefined, { cache: 'no-store' }), page, validLabel, label => label.id);
    for (const label of result.items) {
      if (seen.has(label.id)) throw Error('目录在翻页期间发生变化，请稍后重新核对。');
      seen.add(label.id);
      if (label.name === target.name) matches.push(label);
    }
    hasMore = result.hasMore;
  }
  if (hasMore) throw Error('当前目录超过一次核对的范围。请先在代码服务中确认该标签。');
  if (matches.length > 1) throw Error('当前目录存在多个同名标签，请在代码服务中核对来源。');
  if (!matches.length) return `本次读取的项目目录未显示「${target.name}」。`;
  const current = await readDefinition(repo.id, 'label', matches[0].id);
  if (!('label' in current.basis) || current.basis.label.name !== target.name) throw Error('标签名称已变化。请重新核对。');
  const { label } = current.basis;
  return `当前存在标签 #${label.id}「${label.name}」，颜色 #${label.color}${label.exclusive ? '，互斥' : ''}${label.archived ? '，已归档' : ''}。请确认它是否符合上次的设置。`;
}

export default function AdvancedLabelCreation({ repo, write, done, close }: {
  repo: Repository; write: ReturnType<typeof useWorkflowWrite>; done: (message: string) => void; close: () => void;
}) {
  const [draft, setDraft] = useState(() => draftFrom()), [confirmed, setConfirmed] = useState(false), [dirty, setDirty] = useState(false);
  const payload = definitionPayload('label', draft, true);
  const locked = write.busy || !!write.pending;
  useWorkflowLeaveGuard(dirty && !write.pending, write.busy);

  async function submit() {
    if (!payload || !confirmed || locked) return;
    setConfirmed(false);
    const saved = await write.run(`/repos/${repo.id}/labels/management`, { ...payload, confirm: true, nonAtomic: true },
      { operation: 'create', reference: 'advanced', name: draft.name.trim() },
      value => sameDefinition(checkDefinition(value as Parameters<typeof checkDefinition>[0], 'label'), payload));
    if (saved) { setDirty(false); done(`已创建标签「${draft.name.trim()}」。`); }
  }

  return <section className="definition-panel" aria-label="新建问题标签">
    <header><h3>新建问题标签</h3><button type="button" className="text-link" disabled={locked} onClick={close}>取消新建</button></header>
    <fieldset className="definition-fields" disabled={locked}>
      <DefinitionFields kind="label" advanced draft={draft} change={value => { setDraft(value); setDirty(true); setConfirmed(false); write.clearError(); }} />
      {dirty && !payload && <p className="muted">请核对标签名称、说明及 6 位十六进制颜色。</p>}
      <label className="workflow-confirm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />我确认创建以上标签</label>
      <button className="button primary" type="button" disabled={!payload || !confirmed} onClick={() => void submit()}>创建问题标签</button>
    </fieldset>
  </section>;
}
