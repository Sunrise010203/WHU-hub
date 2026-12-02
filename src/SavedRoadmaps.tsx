import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, Repository } from '../shared/contracts';
import type { ProjectRoadmapOptions } from '../shared/project-roadmap';
import type { SavedProjectRoadmap } from '../shared/project-saved-roadmaps';
import { API, request } from './api';
import { windowDays } from './project-roadmap-data';
import { checkedQuery, record, sameQuery, uuid } from './project-workspace-data';
import { useWorkflowWrite, WorkflowRecovery } from './workflow-write';

export type RoadmapScope = { options: ProjectRoadmapOptions; filters: Record<string, string> };

export default function SavedRoadmaps({ me, repo, projectId, scope, open }: {
  me: MeResponse; repo: Repository; projectId: number; scope?: RoadmapScope; open(value: RoadmapScope): void;
}) {
  const [page, setPage] = useState(1);
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const actor = me.user!;
  const base = `/repos/${repo.id}/projects/${projectId}/saved-roadmaps`;
  const write = useWorkflowWrite(me, repo.id, `saved-roadmap:${me.giteaUrl}:${repo.owner}/${repo.name}:${projectId}`, '保存');
  const read = useQuery({
    queryKey: ['saved-roadmaps', actor.id, actor.login, me.csrfToken, base, page],
    queryFn: ({ signal }) => loadPage(page, signal),
    gcTime: 0, retry: false, refetchOnMount: 'always',
  });
  const visible = read.isFetching || read.error ? undefined : read.data;

  function checked(raw: unknown): SavedProjectRoadmap {
    const item = record(raw), author = record(item.creator);
    if (!uuid(item.id) || item.schemaVersion !== 1 || item.repoId !== repo.id || item.projectId !== projectId ||
        item.archived !== false || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 160 ||
        !Number.isSafeInteger(item.revision) || Number(item.revision) < 1 ||
        (item.visibility !== 'shared' && (item.visibility !== 'personal' || author.id !== actor.id || author.login !== actor.login)))
      throw Error('无法确认保存路线图的版本或访问范围。');
    const definition = record(item.definition);
    if (!Array.isArray(definition.targets) || !definition.targets.length || definition.targets.length > 5)
      throw Error('保存路线图的看板范围无效。');
    return item as unknown as SavedProjectRoadmap;
  }

  function singleBoard(item: SavedProjectRoadmap): RoadmapScope | undefined {
    const { targets, scale = 'week', windowStart, windowEnd } = item.definition;
    const target = targets[0];
    if (targets.length !== 1 || target.repositoryId !== repo.id || target.projectId !== projectId) return;
    const source = record(target.source);
    const byIteration = Object.keys(source).length === 1 && uuid(source.iterationFieldId);
    const byDates = Object.keys(source).length === 2 && uuid(source.startFieldId) && uuid(source.endFieldId) && source.startFieldId !== source.endFieldId;
    if (!['day', 'week', 'month'].includes(scale) || (!byIteration && !byDates)) throw Error('保存路线图的日期设置无效。');
    windowDays(windowStart, windowEnd);
    return { options: { windowStart, windowEnd, scale, source: target.source }, filters: { ...checkedQuery(target.query ?? {}), includeUnassigned: 'true' } };
  }

  async function loadPage(number: number, signal?: AbortSignal) {
    const raw = record(await request(API + base + '?page=' + number, signal, { cache: 'no-store' }));
    if (raw.page !== number || typeof raw.hasMore !== 'boolean' || !Array.isArray(raw.items) || raw.items.length > 20)
      throw Error('保存路线图列表不完整，请重新读取。');
    const items = raw.items.map(checked);
    if (new Set(items.map(item => item.id)).size !== items.length) throw Error('保存路线图列表含重复记录，请重新读取。');
    return { items, hasMore: raw.hasMore };
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!scope || !name.trim() || repo.archived) return;
    const label = name.trim(), { source, ...window } = scope.options;
    setNotice('');
    const saved = await write.run<unknown>(base, {
      name: label, visibility: 'personal',
      definition: { ...window, targets: [{ repositoryId: repo.id, projectId, source, query: scope.filters }] },
    }, { operation: 'create-saved-roadmap', name: label, projectId }, value => {
      const item = checked(value), savedScope = singleBoard(item);
      return item.name === label && item.visibility === 'personal' && item.revision === 1 && !!savedScope &&
        savedScope.options.windowStart === window.windowStart && savedScope.options.windowEnd === window.windowEnd &&
        savedScope.options.scale === window.scale && Object.entries(source).every(([key, field]) => record(savedScope.options.source)[key] === field) &&
        sameQuery(savedScope.filters, scope.filters);
    });
    if (!saved) return;
    setName('');
    setNotice('路线图已保存。');
    if (page === 1) void read.refetch(); else setPage(1);
  }

  const [opening, setOpening] = useState(false);
  async function apply(id: string) {
    setNotice('');
    setOpening(true);
    try {
      const item = checked(await request(API + base + '/' + id, undefined, { cache: 'no-store' }));
      if (item.id !== id) throw Error('代码服务返回了不同的路线图。');
      const selected = singleBoard(item);
      if (!selected) throw Error('这份配置涉及其他看板，需要在跨看板路线图中打开。');
      open(selected);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '暂时无法打开保存的路线图。');
    } finally { setOpening(false); }
  }

  return <section className="project-editor" aria-label="已保存路线图">
    <div className="project-editor-heading"><h3>已保存路线图</h3></div>
    {scope && !repo.archived && <form onSubmit={save} className="project-query-grid">
      <label>个人路线图名称<input value={name} maxLength={160} onChange={event => setName(event.target.value)} required /></label>
      <div><button type="submit" className="button secondary" disabled={!name.trim() || write.busy || !!write.pending || opening}>保存当前路线图</button></div>
    </form>}
    {write.pending && !write.busy && <WorkflowRecovery write={write} noun="保存" after={() => void read.refetch()} read={async target => {
      if (target.operation !== 'create-saved-roadmap' || target.projectId !== projectId || !target.name) throw Error('无法确认上次保存的路线图名称。');
      const recent = await loadPage(1);
      const matches = recent.items.filter(item => item.name === target.name && item.visibility === 'personal');
      return matches.length ? '第一页发现同名个人路线图，请核对其中的设置。' : '第一页未发现同名配置，请检查其他分页后再决定是否重试。';
    }} />}
    {write.error && <p role="alert" className="inline-error">{write.error}</p>}
    {notice && <p role="status">{notice}</p>}
    {read.isFetching && <p role="status">正在读取已保存路线图…</p>}
    {read.error && <div role="alert"><p>{read.error.message}</p><button type="button" className="button secondary" onClick={() => void read.refetch()}>重新读取</button></div>}
    {visible && (visible.items.length ? <ul className="project-definition-list">
      {visible.items.map(item => <li key={item.id}>
        <div><strong>{item.name}</strong><span>{item.visibility === 'personal' ? '个人' : '共享'}</span></div>
        <button type="button" className="button secondary" disabled={opening || write.busy} onClick={() => void apply(item.id)}>打开 {item.name}</button>
      </li>)}
    </ul> : <p className="project-hint">暂无保存的路线图。</p>)}
    {visible && (page > 1 || visible.hasMore) && <nav className="pagination" aria-label="已保存路线图分页">
      <button className="button secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
      <span>第 {page} 页</span>
      <button className="button secondary" disabled={!visible.hasMore} onClick={() => setPage(page + 1)}>下一页</button>
    </nav>}
  </section>;
}
