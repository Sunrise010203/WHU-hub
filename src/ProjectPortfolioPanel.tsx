import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, Repository } from '../shared/contracts';
import type { ProjectPortfolio, ProjectPortfolioRequest, ProjectPortfolioTarget } from '../shared/project-portfolio';
import type { ProjectSchedulingDefinition } from '../shared/project-scheduling-config';
import { API, post } from './api';
import { CompactSelect } from './CompactSelect';
import { checkedProjectCatalog } from './project-board-read';
import { checkedProjectRoadmap } from './project-roadmap-data';
import { checkedSchema, record } from './project-workspace-data';
import { useBoardRead } from './RepositoryProjects';
import RoadmapTimeline from './ProjectRoadmapTimeline';
import ProjectResourceSchedulePanel from './ProjectResourceSchedulePanel';
import type { RoadmapScope } from './SavedRoadmaps';

function parseRepo(value: string) {
  try {
    const url = new URL(value, window.location.origin);
    const id = Number(/^\/repo\/([1-9]\d*)(?:\/|$)/.exec(url.pathname)?.[1]);
    return url.origin === window.location.origin && Number.isSafeInteger(id) ? id : undefined;
  } catch { return undefined; }
}

function checkedPortfolio(raw: unknown, definition: ProjectPortfolioRequest): ProjectPortfolio {
  const result = record(raw), coverage = record(result.coverage);
  const { windowStart, windowEnd, scale = 'week' } = definition;
  if (result.complete !== true || result.nonAtomic !== true ||
      result.windowStart !== definition.windowStart || result.windowEnd !== definition.windowEnd ||
      result.scale !== scale || !Array.isArray(result.groups) || result.groups.length !== definition.targets.length) {
    throw Error('未收到所选看板的完整路线图。');
  }
  const groups = result.groups.map((value, index) => {
    const group = record(value), repo = record(group.repository), target = definition.targets[index];
    if (repo.id !== target.repositoryId || group.projectId !== target.projectId || typeof repo.owner !== 'string' || typeof repo.name !== 'string') {
      throw Error('返回的仓库或看板与所选项不一致。');
    }
    const roadmap = checkedProjectRoadmap(group.roadmap, target.projectId,
      { windowStart, windowEnd, scale, source: target.source },
      { ...target.query, includeUnassigned: 'true' });
    return { repository: { id: target.repositoryId, owner: repo.owner, name: repo.name }, projectId: target.projectId, roadmap };
  });
  const totalCards = groups.reduce((n, group) => n + group.roadmap.view.coverage.totalCards, 0);
  const matchedCards = groups.reduce((n, group) => n + group.roadmap.view.coverage.matchedCards, 0);
  if (coverage.projects !== groups.length || coverage.totalCards !== totalCards || coverage.matchedCards !== matchedCards)
    throw Error('返回的路线图统计不完整。');
  return { windowStart, windowEnd, scale, groups, coverage: { projects: groups.length, totalCards, matchedCards }, complete: true, nonAtomic: true };
}

function TargetFields({ me, initialRepoId, number, onChange, remove }: {
  me: MeResponse; initialRepoId: number; number: number; onChange(value?: ProjectPortfolioTarget): void; remove(): void;
}) {
  const [address, setAddress] = useState('');
  const [selectedAddress, setSelectedAddress] = useState('');
  const [board, setBoard] = useState(0);
  const [dateType, setDateType] = useState('iteration');
  const [iteration, setIteration] = useState('');
  const [from, setFrom] = useState('');
  const [through, setThrough] = useState('');
  const repoId = selectedAddress ? parseRepo(selectedAddress) : initialRepoId;
  const catalog = useBoardRead(me, '/repos/' + repoId + '/projects', checkedProjectCatalog, !!repoId);
  const schema = useBoardRead(me, '/repos/' + repoId + '/projects/' + board + '/custom-fields', checkedSchema, !!repoId && !!board);
  const visible = schema.data?.fields.filter(field => !field.archived) ?? [];
  const dates = visible.filter(field => field.type === 'date');
  const iterations = visible.filter(field => field.type === 'iteration' || field.type === 'recurring_iteration');
  function update(kind: string, iter: string, first: string, last: string) {
    if (!repoId || !board) return;
    const source = kind === 'iteration' ? iter && { iterationFieldId: iter } : first && last && first !== last && { startFieldId: first, endFieldId: last };
    onChange(source ? { repositoryId: repoId, projectId: board, source, query: { includeUnassigned: 'true' } } : undefined);
  }
  return <fieldset className="project-query">
    <legend>附加看板 {number}</legend>
    <div className="project-query-grid">
      <label>站内仓库地址<input type="text" value={address} placeholder="留空使用当前仓库" onChange={event => {
        setAddress(event.target.value);
      }} onBlur={() => {
        if (address.trim() === selectedAddress) return;
        setSelectedAddress(address.trim()); setBoard(0); setDateType('iteration'); setIteration(''); setFrom(''); setThrough(''); onChange();
      }} /></label>
      <label>选择看板<CompactSelect label="选择看板" value={board ? String(board) : ''} disabled={!catalog.data} onChange={value => {
        setBoard(Number(value)); setDateType('iteration'); setIteration(''); setFrom(''); setThrough(''); onChange();
      }} options={[{ value: '', label: '请选择' }, ...(catalog.data?.projects ?? []).map(project => ({ value: String(project.id), label: project.title }))]} /></label>
      <label>日期来源<CompactSelect label="跨看板日期来源" value={dateType} disabled={!schema.data} onChange={value => { setDateType(value); update(value, iteration, from, through); }}
        options={[{ value: 'iteration', label: '迭代字段' }, { value: 'dates', label: '起止日期字段' }]} /></label>
      {dateType === 'iteration' ? <label>迭代字段<CompactSelect label="附加看板迭代字段" value={iteration} disabled={!schema.data}
        onChange={value => { setIteration(value); update(dateType, value, from, through); }}
        options={[{ value: '', label: '请选择' }, ...iterations.map(field => ({ value: field.id, label: field.name }))]} /></label> : <>
        <label>起始字段<CompactSelect label="附加看板起始字段" value={from} disabled={!schema.data}
          onChange={value => { setFrom(value); update(dateType, iteration, value, through); }}
          options={[{ value: '', label: '请选择' }, ...dates.map(field => ({ value: field.id, label: field.name, disabled: field.id === through }))]} /></label>
        <label>结束字段<CompactSelect label="附加看板结束字段" value={through} disabled={!schema.data}
          onChange={value => { setThrough(value); update(dateType, iteration, from, value); }}
          options={[{ value: '', label: '请选择' }, ...dates.map(field => ({ value: field.id, label: field.name, disabled: field.id === from }))]} /></label>
      </>}
      <div><button type="button" className="button secondary" onClick={remove}>移除此看板</button></div>
    </div>
    {!repoId && <p className="inline-error">请输入珞珈代码站内的仓库地址。</p>}
    {catalog.loading || schema.loading ? <p role="status">正在读取看板和字段…</p> : null}
    {catalog.error !== undefined && <p role="alert">无法读取该仓库的看板。 <button type="button" className="text-link" onClick={catalog.refresh}>重试</button></p>}
    {schema.error !== undefined && <p role="alert">无法读取该看板的日期字段。 <button type="button" className="text-link" onClick={schema.refresh}>重试</button></p>}
  </fieldset>;
}

export default function ProjectPortfolioPanel({ me, repo, projectId, scope, draftChange }: {
  me: MeResponse; repo: Repository; projectId: number; scope: RoadmapScope; draftChange?(draft?: ProjectSchedulingDefinition): void;
}) {
  const [targets, setTargets] = useState<Array<{ id: number; target?: ProjectPortfolioTarget }>>([]);
  const [definition, setDefinition] = useState<ProjectPortfolioRequest>();
  const [error, setError] = useState('');
  const nextId = useRef(0);
  const result = useQuery({
    queryKey: ['portfolio-roadmap', me.user!.id, me.csrfToken, definition],
    enabled: !!definition, retry: false, gcTime: 0, refetchOnWindowFocus: false,
    queryFn: async () => checkedPortfolio(await post(API + '/projects/roadmap/preview', me.csrfToken, definition), definition!),
  });
  function update(rows: typeof targets) {
    setTargets(rows); setDefinition(undefined); setError('');
  }
  const { selected, duplicate } = useMemo(() => {
    const anchor = { repositoryId: repo.id, projectId, source: scope.options.source, query: scope.filters };
    const all = [anchor, ...targets.flatMap(item => item.target ? [item.target] : [])];
    const duplicate = new Set(all.map(item => item.repositoryId + ':' + item.projectId)).size !== all.length;
    const { windowStart, windowEnd, scale } = scope.options;
    return { duplicate, selected: !duplicate && all.length === targets.length + 1
      ? { windowStart, windowEnd, scale, targets: all } : undefined };
  }, [repo.id, projectId, scope, targets]);
  function preview(event: FormEvent) {
    event.preventDefault();
    if (duplicate) setError('已选中相同的看板，请移除重复项。');
    if (!selected || !targets.length) return;
    const next = selected;
    if (JSON.stringify(next) === JSON.stringify(definition)) void result.refetch(); else setDefinition(next);
  }
  return <><section className="project-editor" aria-label="跨看板路线图">
    <div className="project-editor-heading"><h3>跨看板路线图</h3></div>
    <p className="project-hint">沿用当前路线图的日期窗口。可加入最多四个看板，分别选择日期字段或迭代。</p>
    <form className="project-portfolio-form" onSubmit={preview}>
      {targets.map((item, index) => <TargetFields key={item.id} me={me} initialRepoId={repo.id} number={index + 1}
        onChange={target => update(targets.map(row => row.id === item.id ? { ...row, target } : row))}
        remove={() => update(targets.filter(row => row.id !== item.id))} />)}
      <div className="collab-actions">
        <button type="button" className="button secondary" disabled={targets.length >= 4} onClick={() => update([...targets, { id: ++nextId.current }])}>加入看板</button>
        <button className="button primary" disabled={!targets.length || targets.some(item => !item.target) || result.isFetching}>查看跨看板路线图</button>
      </div>
    </form>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {definition && result.isFetching && <p role="status">正在核对所有看板…</p>}
    {definition && result.error && <p className="inline-error" role="alert">{result.error.message}</p>}
    {definition && result.data && !result.isFetching && !result.error && <div>
      <p className="project-hint">{result.data.coverage.projects} 个看板 · {result.data.coverage.matchedCards} 项符合条件</p>
      {result.data.groups.map(({ repository, projectId: id, roadmap }) => <section key={repository.id + ':' + id}>
        <h4>{repository.owner}/{repository.name} · {roadmap.view.project.title}</h4>
        <RoadmapTimeline repoId={repository.id} roadmap={roadmap} />
      </section>)}
    </div>}
  </section>
  {me.collaborationFeatures?.projectResourceScheduling && selected &&
    <ProjectResourceSchedulePanel key={JSON.stringify(selected)} me={me} definition={selected} draftChange={draftChange} />}
  </>;
}
