import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { IssueLabel, MeResponse, PageResult, Repository } from '../shared/contracts';
import type { RepositoryLabelCatalogSnapshot } from '../shared/issue-advanced-labels';
import { checkedPage, usePrivateRead } from './admin-reads';
import MetadataDefinition from './MetadataDefinition';
import AdvancedLabelCreation, { recoverLabelCreation } from './AdvancedLabelCreation';
import { checkLabelCatalog, featureOff, labelCatalogUnavailable, ordinaryLabel, recoverDefinition, validLabel } from './metadata-management-client';
import { AdminError, AdminPages } from './RepositoryReleases';
import { useWorkflowWrite, WorkflowRecovery } from './workflow-write';

export default function RepositoryIssueLabels({ me, repo }: { me: MeResponse; repo: Repository }) {
  const [params, setParams] = useSearchParams(), raw = params.get('page') ?? '1';
  const page = /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : 1;
  const connected = me.mode === 'gitea' && repo.issuesEnabled !== false;
  const readable = connected && repo.permissions.read, writable = readable && repo.permissions.write && !repo.archived;
  const catalog = usePrivateRead<RepositoryLabelCatalogSnapshot>(me, `/repos/${repo.id}/labels/catalog`, value => checkLabelCatalog(value, repo), readable);
  const catalogOff = featureOff(catalog.error, 'ISSUE_ADVANCED_LABELS_DISABLED');
  const upstreamMissing = labelCatalogUnavailable(catalog.error);
  const fallback = catalogOff || upstreamMissing;
  const ordinary = usePrivateRead<PageResult<IssueLabel>>(me, `/repos/${repo.id}/labels?page=${page}`, value => checkedPage(value, page, validLabel, label => label.id), readable && fallback);
  const write = useWorkflowWrite(me, repo.id, 'issue-label-definition', '标签操作');
  const client = useQueryClient();
  const [action, setAction] = useState<{ id: number; operation: 'edit' | 'delete'; name: string }>();
  const [creating, setCreating] = useState(false);
  const [result, setResult] = useState('');
  const items = catalog.data?.items ?? ordinary.data?.items.map(label => ({ label, source: undefined })) ?? [];
  const locked = write.busy || !!write.pending, editing = !!action || creating;
  const canCreate = writable && !catalogOff && (!!catalog.data || upstreamMissing && !!ordinary.data);

  function refresh() { catalog.refresh(); ordinary.refresh(); }
  function finish(message: string) {
    setAction(undefined); setCreating(false); setResult(message); refresh();
    for (const key of ['issue-metadata', 'issue-batch-targets', 'collaboration']) void client.invalidateQueries({ queryKey: [key, me.user!.id] });
  }

  return <section className="admin-page label-management-page">
    <div className="collab-toolbar"><h2>问题标签</h2>
      <div className="collab-actions"><Link to={`/repo/${repo.id}/issues`} className="text-link">返回问题讨论</Link>
        {readable && <button type="button" className="button secondary" disabled={editing || write.busy || catalog.loading || ordinary.loading} onClick={refresh}>刷新标签</button>}
        {canCreate && <button type="button" className="button primary" disabled={locked || editing} onClick={() => { setResult(''); write.clearError(); setCreating(true); }}>新建问题标签</button>}</div>
    </div>
    {!connected && <p className="collab-notice">{me.mode === 'demo' ? '示例环境暂不开放真实标签管理。' : '项目未开启问题讨论。'}</p>}
    {readable && <>
      <WorkflowRecovery write={write} noun="标签操作" read={marker => marker.operation === 'create' ? recoverLabelCreation(repo, marker) : recoverDefinition(me, repo, 'label', marker)} after={() => finish('已结束上次标签操作的核对。')} />
      {creating && writable && <AdvancedLabelCreation repo={repo} write={write} done={finish} close={() => { write.clearError(); setCreating(false); }} />}
      {catalog.loading || ordinary.loading ? <p role="status">正在读取标签…</p> : null}
      {catalog.error && !fallback && <AdminError error={catalog.error} retry={refresh} />}
      {ordinary.error && fallback && <AdminError error={ordinary.error} retry={ordinary.refresh} />}
      {fallback && <p className="admin-footnote">{repo.ownerType === 'individual'
        ? '当前环境提供项目标签列表。'
        : '当前标签目录无法验证组织继承关系。目录中的标签暂可查看，管理需先核对来源。'}</p>}
      {!!items.length && <ul className="milestone-list definition-list">
        {items.map(({ label, source }) => {
          const local = source?.kind === 'repository' || !source && repo.ownerType === 'individual';
          const manageable = writable && local && (!catalogOff || ordinaryLabel(label));
          return <li key={label.id}><div>
            <strong><i className="definition-label-color" style={{ backgroundColor: '#' + label.color }} />{label.name}</strong>
            <p>{label.description}</p>
            <small>{source?.kind === 'organization' ? `继承自组织 ${repo.owner}` : local ? '项目标签' : '来源待核对'}
              {label.exclusive ? ' · 互斥' : ''}{label.archived ? ' · 已归档' : ''}</small>
          </div>{manageable && <div className="collab-actions">
            <button type="button" className="button secondary" disabled={locked || editing} onClick={() => { setResult(''); write.clearError(); setAction({ id: label.id, operation: 'edit', name: label.name }); }}>编辑标签 #{label.id}</button>
            <button type="button" className="text-link definition-danger" disabled={locked || editing} onClick={() => { setResult(''); write.clearError(); setAction({ id: label.id, operation: 'delete', name: label.name }); }}>删除标签 #{label.id}</button>
          </div>}</li>;
        })}
      </ul>}
      {!items.length && (catalog.data || ordinary.data) && <p className="admin-empty">此页暂无问题标签。</p>}
      {ordinary.data && !editing && <AdminPages page={page} hasMore={ordinary.data.hasMore} label="标签" change={next => { if (!locked) setParams({ page: String(next) }); }} />}
      {action && writable && <MetadataDefinition key={action.id + ':' + action.operation} accountId={me.user!.id} repo={repo} kind="label" action={action} write={write}
        close={() => { write.clearError(); setAction(undefined); }} done={finish} />}
      {write.busy && <p role="status">正在保存并核对标签…</p>}
      {write.error && <p role="alert" className="inline-error">{write.error}</p>}
      {result && <p role="status">{result}</p>}
    </>}
  </section>;
}
