import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, Repository } from '../shared/contracts';
import type { ProjectFieldSchema } from '../shared/project-custom-fields';
import type { ProjectRoadmapOptions } from '../shared/project-roadmap';
import { API, request } from './api';
import { CompactSelect } from './CompactSelect';
import { checkedProjectRoadmap, roadmapParams, windowDays } from './project-roadmap-data';

import SavedRoadmaps, { type RoadmapScope } from './SavedRoadmaps';
const today = () => new Date().toISOString().slice(0, 10);
const defaultEnd = () => new Date(Date.now() + 42 * 86_400_000).toISOString().slice(0, 10);
const reasons = { missing_start: '缺开始日期', missing_end: '缺结束日期', missing_dates: '未设置日期', missing_iteration: '未安排迭代' };

export default function ProjectRoadmap({ me, repo, projectId, schema, filters, configure }: {
  me: MeResponse; repo: Repository; projectId: number; schema?: ProjectFieldSchema; filters: Record<string, string>; configure(): void;
}) {
  const iterations = schema?.fields.filter(field => !field.archived && (field.type === 'iteration' || field.type === 'recurring_iteration')) ?? [];
  const dateFields = schema?.fields.filter(field => !field.archived && field.type === 'date') ?? [];
  const [sourceType, setSourceType] = useState('iteration'), [iteration, setIteration] = useState(''), [first, setFirst] = useState(''), [last, setLast] = useState('');
  const [from, setFrom] = useState(today), [through, setThrough] = useState(defaultEnd);
  const [scale, setScale] = useState<ProjectRoadmapOptions['scale']>('week');
  const [scope, setScope] = useState<RoadmapScope>(), [error, setError] = useState('');
  const useDates = sourceType === 'dates' || !iterations.length;
  const available = iterations.length > 0 || dateFields.length > 1;
  const base = `/repos/${repo.id}/projects/${projectId}/roadmap`;
  const result = useQuery({
    queryKey: ['repository-roadmap', me.user!.id, me.user!.login, me.csrfToken, base, scope],
    enabled: !!scope, retry: false, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const raw = await request(API + base + '?' + roadmapParams(scope!.options, scope!.filters), signal, { cache: 'no-store' });
      return checkedProjectRoadmap(raw, projectId, scope!.options, scope!.filters);
    },
  });
  function change() { setScope(undefined); setError(''); }
  function show(next: RoadmapScope) {
    if (JSON.stringify(next) === JSON.stringify(scope)) void result.refetch();
    else setScope(next);
  }
  function openSaved(next: RoadmapScope) {
    const { source, windowStart, windowEnd, scale } = next.options;
    setFrom(windowStart); setThrough(windowEnd); setScale(scale); setError('');
    if ('iterationFieldId' in source) {
      setSourceType('iteration'); setIteration(source.iterationFieldId);
    } else {
      setSourceType('dates'); setFirst(source.startFieldId); setLast(source.endFieldId);
    }
    show(next);
  }
  function load(event: FormEvent) {
    event.preventDefault(); setError('');
    try {
      windowDays(from, through);
      if (useDates ? !first || !last || first === last : !iteration) throw Error('请选择一个迭代字段，或两个不同的日期字段。');
      const next = { options: { windowStart: from, windowEnd: through, scale, source: useDates ? { startFieldId: first, endFieldId: last } : { iterationFieldId: iteration } },
        filters: { ...filters, includeUnassigned: 'true' } };
      show(next);
    } catch (failure) { setError(failure instanceof Error ? failure.message : '请核对路线图设置。'); }
  }
  const display = scope && !result.error && !result.isFetching ? result.data : undefined;
  return <section aria-label="看板路线图">
    {!available ? <div className="board-state"><h3>先添加路线图日期来源</h3><p>使用一个迭代字段，或两个日期字段作为起止日期。</p>
      <button type="button" className="button secondary small" onClick={configure}>打开字段管理</button></div> :
      <form className="project-editor" onSubmit={load} aria-label="路线图条件">
        <div className="project-editor-heading"><h3>路线图</h3></div>
        <p className="project-hint">包含未分配到列的任务，并沿用任务表格的筛选条件。截止日当天计入下一个区间。</p>
        <fieldset disabled={result.isFetching}>
          <div className="project-query-grid">
            <label>窗口起始日<input type="date" value={from} onChange={event => { setFrom(event.target.value); change(); }} /></label>
            <label>窗口截止日<input type="date" value={through} onChange={event => { setThrough(event.target.value); change(); }} /></label>
            <label>刻度<CompactSelect label="路线图刻度" value={scale} onChange={value => { setScale(value as typeof scale); change(); }}
              options={[{ value: 'day', label: '天' }, { value: 'week', label: '周' }, { value: 'month', label: '月' }]} /></label>
            <label>日期来源<CompactSelect label="路线图日期来源" value={useDates ? 'dates' : 'iteration'} onChange={value => { setSourceType(value); change(); }}
              options={[{ value: 'iteration', label: '迭代字段', disabled: !iterations.length }, { value: 'dates', label: '日期字段', disabled: dateFields.length < 2 }]} /></label>
            {useDates ? <>
              <label>开始日期字段<CompactSelect label="开始日期字段" value={first} onChange={value => { setFirst(value); change(); }}
                options={[{ value: '', label: '请选择' }, ...dateFields.map(field => ({ value: field.id, label: field.name, disabled: field.id === last }))]} /></label>
              <label>结束日期字段<CompactSelect label="结束日期字段" value={last} onChange={value => { setLast(value); change(); }}
                options={[{ value: '', label: '请选择' }, ...dateFields.map(field => ({ value: field.id, label: field.name, disabled: field.id === first }))]} /></label>
            </> : <label>迭代字段<CompactSelect label="路线图迭代字段" value={iteration}
              onChange={value => { setIteration(value); change(); }}
              options={[{ value: '', label: '请选择' }, ...iterations.map(field => ({ value: field.id, label: field.name }))]} /></label>}
          </div>
          <button className="button primary" type="submit">读取路线图</button>
        </fieldset>
      </form>}
    {result.isFetching && <p role="status">正在核对任务和日期…</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
    {scope && result.error && <p role="alert" className="inline-error">{result.error.message}</p>}
    {display && <RoadmapTimeline repoId={repo.id} roadmap={display} />}
    {me.collaborationFeatures?.projectSavedRoadmaps && <SavedRoadmaps me={me} repo={repo} projectId={projectId} scope={display ? scope : undefined} open={openSaved} />}
  </section>;
}

function RoadmapTimeline({ repoId, roadmap }: { repoId: number; roadmap: ReturnType<typeof checkedProjectRoadmap> }) {
  const { timeline, view } = roadmap, days = windowDays(timeline.windowStart, timeline.windowEnd);
  const cards = new Map(view.cards.map(card => [card.id, card]));
  function task(id: number) {
    const card = cards.get(id)!;
    return <Link to={`/repo/${repoId}/${card.kind === 'issue' ? 'issues' : 'pulls'}/${card.number}`}>#{card.number} {card.title}</Link>;
  }
  return <div className="project-roadmap-result">
    <p className="project-hint">{timeline.bars.length} 项在窗口内 · {timeline.unscheduled.length} 项待安排 · {timeline.outsideWindow.length} 项在窗口外</p>
    {!!timeline.bars.length && <div className="project-roadmap-scroll" tabIndex={0} role="region" aria-label="路线图时间轴，可左右滚动">
      <div className="project-roadmap-grid" style={{ minWidth: 220 + Math.max(420, timeline.buckets.length * (timeline.scale === 'day' ? 26 : 58)) }}>
        <div className="project-roadmap-row"><strong>任务</strong><div className="project-roadmap-buckets">
          {timeline.buckets.map(bucket => <span key={bucket.startDate} style={{ flexGrow: bucket.durationDays }}>
            {bucket.startDate.slice(5)}</span>)}
        </div></div>
        {timeline.bars.map(bar => <div className="project-roadmap-row" key={bar.cardId}>
          <div>{task(bar.cardId)}<small>{bar.startDate} 至 {bar.endDate}{bar.iteration?.archived ? ' · 迭代已归档' : ''}</small></div>
          <div className="project-roadmap-track">
            <span className="project-roadmap-bar" data-clipped-start={bar.clippedStart} data-clipped-end={bar.clippedEnd}
              style={{ insetInlineStart: `${bar.offsetDays / days * 100}%`, width: `${bar.durationDays / days * 100}%` }}
              aria-hidden="true" />
          </div>
        </div>)}
      </div>
    </div>}
    {!!timeline.unscheduled.length && <details open><summary>待安排的任务</summary><ul>{timeline.unscheduled.map(item =>
      <li key={item.cardId}>{task(item.cardId)} <span>{reasons[item.reason]}</span></li>)}</ul></details>}
    {!!timeline.outsideWindow.length && <details><summary>在窗口外的任务</summary><ul>{timeline.outsideWindow.map(id =>
      <li key={id}>{task(id)}</li>)}</ul></details>}
    {!view.cards.length && <p className="board-state">当前条件下没有任务。</p>}
  </div>;
}
