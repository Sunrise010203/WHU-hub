import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { MeResponse, Repository } from '../shared/contracts';
import type { ProjectResourceSchedulingPreview } from '../shared/project-resource-scheduling';
import type { ProjectSchedulingDefinition, SavedProjectScheduling } from '../shared/project-scheduling-config';
import { API, post, request } from './api';
import { ScheduleResult } from './ProjectResourceSchedulePanel';
import { uuid } from './project-workspace-data';
import { useWorkflowWrite, WorkflowRecovery } from './workflow-write';

type Action = 'create' | 'update' | 'archive' | 'restore';
const actionLabel: Record<Action, string> = { create: '保存当前排程', update: '用当前排程更新', archive: '归档方案', restore: '恢复方案' };

export default function SavedProjectSchedulingPanel({ me, repo, projectId, draft }: {
  me: MeResponse; repo: Repository; projectId: number; draft?: ProjectSchedulingDefinition;
}) {
  const [routeQuery, setRouteQuery] = useSearchParams();
  const requestedId = routeQuery.get('schedule') ?? '';
  const id = uuid(requestedId) ? requestedId : '';
  const [enteredId, setEnteredId] = useState(requestedId);
  const [name, setName] = useState('');
  const [action, setAction] = useState<Action>();
  const [notice, setNotice] = useState('');
  const [inputError, setInputError] = useState('');
  const root = `/repos/${repo.id}/projects/${projectId}/scheduling-configs/`;
  const write = useWorkflowWrite(me, repo.id, `scheduling:${me.giteaUrl}:${repo.owner}/${repo.name}:${projectId}`, '排程方案');
  const canWrite = repo.permissions.write && !repo.archived && !!me.collaborationFeatures?.webWrite;
  const checked = (response: unknown, expectedId: string) => {
    const value = response as SavedProjectScheduling;
    if (value?.schemaVersion !== 1 || value.id !== expectedId || value.anchor?.repositoryId !== repo.id ||
        value.anchor.projectId !== projectId || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
        typeof value.name !== 'string' || typeof value.archived !== 'boolean' ||
        !Array.isArray(value.definition?.planning?.targets) || !Array.isArray(value.definition?.scheduling?.tasks)) {
      throw Error('返回的方案与当前看板不一致。');
    }
    return value;
  };
  async function read(targetId: string, signal?: AbortSignal) {
    return checked(await request(API + root + targetId, signal, { cache: 'no-store' }), targetId);
  }
  const configuration = useQuery({
    queryKey: ['saved-scheduling', me.user!.id, me.csrfToken, root, id],
    enabled: !!id, queryFn: ({ signal }) => read(id, signal), retry: false, gcTime: 0,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const value = configuration.isFetching || configuration.error ? undefined : configuration.data;
  const preview = useMutation({
    mutationFn: async (item: SavedProjectScheduling) => {
      const response = await post<{ configuration: SavedProjectScheduling; preview: ProjectResourceSchedulingPreview; complete: true; nonAtomic: true }>(
        API + root + item.id + '/preview', me.csrfToken, { revision: item.revision });
      if (response?.complete !== true || response.preview?.complete !== true ||
          checked(response.configuration, item.id).revision !== item.revision) throw Error('方案版本已变化，请重新读取。');
      return response;
    },
  });
  const previewData = preview.data?.configuration.id === value?.id && preview.data?.configuration.revision === value?.revision
    ? preview.data?.preview : undefined;
  const busy = write.busy || preview.isPending;
  const title = (key: string) => {
    const task = previewData?.planning.graph.nodes.find(node => node.key === key);
    const target = previewData?.planning.portfolio.groups.find(group => group.repository.id === task?.repositoryId);
    return task ? `${target?.repository.name ?? '关联仓库'} #${task.number} ${task.title}` : key;
  };
  function open(target: string) {
    setAction(undefined);
    setInputError('');
    setEnteredId(target);
    preview.reset();
    if (target === id) void configuration.refetch();
    else {
      const params = new URLSearchParams(routeQuery);
      params.set('schedule', target);
      setRouteQuery(params, { replace: true });
    }
  }
  function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice('');
    const target = enteredId.trim();
    if (!uuid(target)) return setInputError('请输入有效的排程方案编号。');
    open(target);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || !canWrite || busy || write.pending) return;
    const writesDefinition = action === 'create' || action === 'update';
    if (writesDefinition && (!draft || !name.trim()) || action !== 'create' && !value) return;
    const target = action === 'create' ? crypto.randomUUID() : value!.id;
    const revision = action === 'create' ? 0 : value!.revision;
    const expectedName = writesDefinition ? name.trim() : value!.name;
    setNotice('');
    preview.reset();
    const result = await write.run<SavedProjectScheduling>(root + target + '/' + action, {
      actorId: me.user!.id, confirm: true, ...(revision && { revision }),
      ...(writesDefinition && { name: expectedName, definition: draft }),
    }, { operation: action, projectId, viewId: target, name: expectedName, revision }, response => {
      const item = checked(response, target);
      return item.revision === revision + 1 && item.name === expectedName && item.archived === (action === 'archive');
    });
    if (result) {
      setNotice(`「${result.name}」已${action === 'archive' ? '归档' : action === 'restore' ? '恢复' : '保存'}。`);
      open(result.id);
    }
  }
  function choose(next: Action) {
    setName(next === 'update' ? value?.name ?? '' : '');
    setAction(next);
    setNotice('');
    write.clearError();
  }
  const share = value ? `${window.location.pathname}?${new URLSearchParams({ schedule: value.id })}` : '';
  return <section className="project-editor" aria-label="已保存的排程方案">
    <div className="project-editor-heading"><h3>排程方案</h3></div>
    <form className="project-saved-schedule-lookup" onSubmit={load}>
      <div className="project-query-grid">
        <label>方案编号<input value={enteredId} onChange={event => { setEnteredId(event.target.value); setInputError(''); }} /></label>
        <button type="submit" className="button secondary" disabled={busy}>读取方案</button>
        {canWrite && draft && <button type="button" className="button primary" disabled={busy || !!write.pending} onClick={() => choose('create')}>保存当前排程</button>}
      </div>
    </form>
    {!draft && canWrite && <p className="project-hint">完成资源排程预览后，可保存当前设置。</p>}
    {inputError && <p className="inline-error" role="alert">{inputError}</p>}
    {id && configuration.isFetching && <p role="status">正在核对方案和相关看板权限…</p>}
    {configuration.error && <p className="inline-error" role="alert">{configuration.error.message}</p>}
    {write.error && <p className="inline-error" role="alert">{write.error}</p>}
    {notice && <p className="project-receipt" role="status">{notice}</p>}
    <WorkflowRecovery write={write} noun="排程方案" read={async target => {
      if (target.projectId !== projectId || !uuid(target.viewId)) throw Error('原操作缺少可核对的方案编号。');
      const latest = await read(target.viewId!);
      open(latest.id);
      return `「${latest.name}」当前版本 ${latest.revision}，${latest.archived ? '已归档' : '可使用'}。`;
    }} />
    {value && <div className="project-schedule-group">
      <h4>{value.name} <small>· 版本 {value.revision}{value.archived ? ' · 已归档' : ''}</small></h4>
      <p className="project-hint">{value.definition.planning.targets.length} 个看板 · {value.definition.scheduling.tasks.length} 项任务</p>
      <div className="collab-actions">
        <Link to={share} className="text-link">方案链接</Link>
        <button type="button" className="button secondary small" onClick={async () => {
          try { await navigator.clipboard.writeText(new URL(share, window.location.origin).href); setNotice('方案链接已复制。'); }
          catch { setNotice('复制失败，可以打开方案链接，再从地址栏复制。'); }
        }}>复制链接</button>
        {!value.archived && <button type="button" className="button secondary small" disabled={busy}
          onClick={() => { setNotice(''); preview.mutate(value); }}>按当前任务重新排程</button>}
        {canWrite && !value.archived && draft && <button type="button" className="button secondary small" disabled={busy || !!write.pending}
          onClick={() => choose('update')}>用当前排程更新</button>}
        {canWrite && <button type="button" className="button secondary small" disabled={busy || !!write.pending}
          onClick={() => choose(value.archived ? 'restore' : 'archive')}>{value.archived ? '恢复方案' : '归档方案'}</button>}
      </div>
    </div>}
    {action && canWrite && <form className="project-schedule-group" aria-label={actionLabel[action]} onSubmit={save}>
      <h4>{actionLabel[action]}</h4>
      <fieldset disabled={busy || !!write.pending}>
        {action === 'create' || action === 'update' ?
          <div className="project-query-grid"><label>方案名称<input value={name} maxLength={160} required onChange={event => setName(event.target.value)} /></label></div> :
          <p>「{value?.name}」 · 版本 {value?.revision}</p>}
        <div className="collab-actions">
          <button type="submit" className="button primary" disabled={((action === 'create' || action === 'update') && !draft) || (action !== 'create' && !value)}>确认{actionLabel[action]}</button>
          <button type="button" className="button secondary" onClick={() => setAction(undefined)}>取消</button>
        </div>
      </fieldset>
    </form>}
    {preview.isPending && <p role="status">正在用最新任务、依赖和权限重新计算…</p>}
    {preview.error && <p className="inline-error" role="alert">{preview.error.message}</p>}
    {previewData && <ScheduleResult schedule={previewData.schedule} title={title} />}
  </section>;
}
