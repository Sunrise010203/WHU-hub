import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { MeResponse } from '../shared/contracts';
import type { ProjectPortfolioRequest } from '../shared/project-portfolio';
import type { ProjectRecursivePlanning } from '../shared/project-recursive-planning';
import type { ProjectResourceSchedule, ProjectResourceSchedulingInput, ProjectResourceSchedulingPreview } from '../shared/project-resource-scheduling';
import type { ProjectSchedulingDefinition } from '../shared/project-scheduling-config';
import { API, post, request } from './api';

const calendarId = 'team';
const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
const reasonLabels = {
  boundary: '依赖任务不在所选看板中，请加入对应看板。',
  missing_schedule: '任务尚未设置所选日期或迭代。',
  conflicting_schedule: '同一任务在所选看板中的日期不一致。',
  cycle: '任务之间存在循环依赖，请先解除。',
  date_overflow: '依赖关系推算出的日期超出支持范围。',
  priority_search_exhausted: '当前计算顺序和约束下无法安排这些任务，请检查排程窗口、工作日与资源容量。',
};

export default function ProjectResourceSchedulePanel({ me, definition, draftChange }: {
  me: MeResponse; definition: ProjectPortfolioRequest; draftChange?(draft?: ProjectSchedulingDefinition): void;
}) {
  const [resources, setResources] = useState<Array<{ id: number; name: string }>>([]);
  const [exceptions, setExceptions] = useState<number[]>([]);
  const [inputError, setInputError] = useState('');
  const nextRow = useRef(0);
  const planning = useQuery({
    queryKey: ['project-resources-graph', me.user?.id, me.csrfToken, definition],
    enabled: false, retry: false, gcTime: 0,
    queryFn: async ({ signal }) => {
      const data = await request<ProjectRecursivePlanning>(API + '/projects/planning/recursive-preview', signal, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken },
        body: JSON.stringify(definition),
      });
      if (data?.complete !== true || data.graph?.scope !== 'selected-project-members-and-recursive-relations')
        throw Error('未收到完整的任务依赖。');
      return data;
    },
  });
  const schedule = useMutation({
    mutationFn: async (input: ProjectResourceSchedulingInput) => {
      const snapshot = planning.data!.graph;
      const response = await post<ProjectResourceSchedulingPreview>(API + '/projects/planning/resource-preview', me.csrfToken,
        { planning: definition, scheduling: input });
      if (response?.complete !== true || JSON.stringify(response.planning?.graph) !== JSON.stringify(snapshot))
        throw Error('任务、依赖或日期已变化，请重新读取排程任务。');
      return response.schedule;
    },
  });
  useEffect(() => {
    const input = schedule.data && schedule.variables;
    draftChange?.(input ? { planning: definition, scheduling: input } : undefined);
  }, [definition, draftChange, schedule.data, schedule.variables]);
  useEffect(() => () => draftChange?.(undefined), [draftChange]);
  const snapshot = planning.isError ? undefined : planning.data;
  const nodes = snapshot?.graph.nodes ?? [];
  const repositories = new Map(snapshot?.portfolio.groups.map(({ repository }) => [repository.id, repository.name]));
  const title = (key: string) => {
    const node = nodes.find(node => node.key === key);
    return node ? `${repositories.get(node.repositoryId) ?? '关联仓库'} #${node.number} ${node.title}` : key;
  };
  function clearResult() {
    schedule.reset();
    setInputError('');
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!snapshot || planning.isFetching || schedule.isPending) return;
    clearResult();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '');
    const horizonStart = value('start'), horizonEnd = value('end');
    const workingWeekdays = form.getAll('weekday').map(Number);
    const specialDays = exceptions.map(id => ({ date: value('exception-' + id), working: value('working-' + id) === 'on' }));
    if (horizonStart >= horizonEnd) return setInputError('排程截止日必须晚于起始日。');
    if (!workingWeekdays.length && !specialDays.some(day => day.working)) return setInputError('请至少设置一个工作日。');
    if (new Set(specialDays.map(day => day.date)).size !== specialDays.length) return setInputError('同一天只能设置一次日历例外。');
    const capacities = resources.map(({ id }) => ({ id: 'resource-' + id, calendarId, capacity: Number(value('capacity-' + id)) }));
    const tasks = nodes.map(node => {
      const notBefore = value('not-before-' + node.key), startOn = value('fixed-' + node.key), finishBy = value('by-' + node.key);
      return {
        key: node.key, calendarId, workDays: Number(value('days-' + node.key)),
        demands: capacities.flatMap(resource => {
          const units = Number(value(resource.id + '-' + node.key));
          return units ? [{ resourceId: resource.id, units }] : [];
        }),
        ...(notBefore && { notBefore }), ...(startOn && { startOn }), ...(finishBy && { finishBy }),
      };
    });
    const invalidTask = tasks.find(task => task.demands.some(demand => demand.units > capacities.find(resource => resource.id === demand.resourceId)!.capacity));
    if (invalidTask) return setInputError(`${title(invalidTask.key)}的需求超过资源容量。`);
    schedule.mutate({ horizonStart, horizonEnd, calendars: [{ id: calendarId, workingWeekdays, exceptions: specialDays }], resources: capacities, tasks });
  }
  return <section className="project-editor project-resource-schedule" aria-label="资源排程">
    <div className="project-editor-heading"><h3>资源排程</h3></div>
    <p className="project-hint">读取所选看板的全部任务和依赖。设置工作日、共享容量和任务工期后，可预览排期。</p>
    <button type="button" className="button secondary" disabled={planning.isFetching || schedule.isPending}
      onClick={() => { clearResult(); void planning.refetch(); }}>
      {planning.data ? '重新读取排程任务' : '读取排程任务'}
    </button>
    {planning.isFetching && <p role="status">正在核对看板任务与依赖…</p>}
    {planning.error && <p className="inline-error" role="alert">{planning.error.message}</p>}
    {snapshot?.analysis.status === 'empty' && <p role="status">所选看板暂无可排程的任务。</p>}
    {snapshot?.analysis.status === 'unavailable' && snapshot.analysis.reasons.some(reason => reason.code !== 'date_overflow') &&
      <ScheduleReasons reasons={snapshot.analysis.reasons.filter(reason => reason.code !== 'date_overflow')} title={title} />}
    {snapshot && nodes.length > 0 && (snapshot.analysis.status === 'ready' ||
        (snapshot.analysis.status === 'unavailable' && snapshot.analysis.reasons.every(reason => reason.code === 'date_overflow'))) &&
      <form aria-label="排程配置" onSubmit={submit} onChange={clearResult}
        onInvalid={event => event.target instanceof HTMLInputElement && event.target.closest('details')?.setAttribute('open', '')}>
        <fieldset disabled={planning.isFetching || schedule.isPending}>
          <div className="project-query-grid">
            <label>排程起始日<input name="start" type="date" defaultValue={definition.windowStart} required /></label>
            <label>排程截止日（不含）<input name="end" type="date" defaultValue={definition.windowEnd} required /></label>
          </div>
          <fieldset className="project-schedule-week">
            <legend>每周工作日</legend>
            {weekdays.map((label, day) => <label key={day} className="project-check">
              <input type="checkbox" name="weekday" value={day} defaultChecked={day >= 1 && day <= 5} />周{label}</label>)}
          </fieldset>
          {exceptions.map(id => <div className="project-query-grid" key={id}>
            <label>日历例外日期<input name={'exception-' + id} type="date" required /></label>
            <label className="project-check"><input name={'working-' + id} type="checkbox" />这一天工作</label>
            <button type="button" className="text-link" onClick={() => { clearResult(); setExceptions(exceptions.filter(row => row !== id)); }}>移除此日期</button>
          </div>)}
          <button type="button" className="button secondary small" disabled={exceptions.length >= 30}
            onClick={() => { clearResult(); setExceptions([...exceptions, ++nextRow.current]); }}>添加日历例外</button>
          <div className="project-schedule-group">
            <h4>共享资源</h4>
            <p className="project-hint">例如为同一设备设置容量 1。两项都需要它的任务会分开安排。</p>
            {resources.map(({ id, name }, index) => <div className="project-query-grid" key={id}>
              <label>资源 {index + 1} 名称<input value={name} maxLength={60} placeholder="例如录音室"
                onChange={event => setResources(resources.map(row => row.id === id ? { ...row, name: event.target.value } : row))} /></label>
              <label>{name.trim() || `资源 ${index + 1}`}每日容量<input name={'capacity-' + id} type="number" min="1" max="1000000" defaultValue="1" required /></label>
              <button type="button" className="text-link" aria-label={`移除${name.trim() || `资源 ${index + 1}`}`}
                onClick={() => { clearResult(); setResources(resources.filter(row => row.id !== id)); }}>移除资源</button>
            </div>)}
            <button type="button" className="button secondary small" disabled={resources.length >= 20}
              onClick={() => { clearResult(); setResources([...resources, { id: ++nextRow.current, name: '' }]); }}>添加共享资源</button>
          </div>
          <div className="project-schedule-group">
            <h4>任务工期 <small>· {nodes.length} 项</small></h4>
            {nodes.map(node => <details className="project-schedule-task" key={node.key}>
              <summary>{title(node.key)}</summary>
              <div className="project-query-grid">
                <label>所需工作日<input name={'days-' + node.key} type="number" min="1" max="3660" defaultValue="1" required /></label>
                <label>最早开工（可选）<input name={'not-before-' + node.key} type="date" /></label>
                <label>固定开工（可选）<input name={'fixed-' + node.key} type="date" /></label>
                <label>最晚截止（可选）<input name={'by-' + node.key} type="date" /></label>
                {resources.map(({ id, name }, index) => <label key={id}>{name.trim() || `资源 ${index + 1}`}每日需求<input name={`resource-${id}-${node.key}`}
                  type="number" min="0" max="1000000" defaultValue="0" /></label>)}
              </div>
            </details>)}
          </div>
          <button type="submit" className="button primary">预览资源排程</button>
        </fieldset>
      </form>}
    {inputError && <p role="alert" className="inline-error">{inputError}</p>}
    {schedule.isPending && <p role="status">正在复核任务并计算排期…</p>}
    {schedule.error && <p role="alert" className="inline-error">{schedule.error.message}</p>}
    {schedule.data && <ScheduleResult schedule={schedule.data} title={title} />}
  </section>;
}

export function ScheduleResult({ schedule, title }: { schedule: ProjectResourceSchedule; title(key: string): string }) {
  if (schedule.status === 'unavailable') return <ScheduleReasons reasons={schedule.reasons} title={title} />;
  if (schedule.status === 'empty') return <p role="status">所选看板暂无可排程的任务。</p>;
  return <div className="project-schedule-group">
      <h4>排程建议</h4>
      <p className="project-hint" role="status">预计在 {schedule.finishDate} 前完成。结果按固定顺序计算，仅供预览。</p>
      <div className="project-table-scroll" role="region" tabIndex={0} aria-label="任务排程明细">
        <table className="project-task-table project-schedule-table">
          <thead><tr><th scope="col">任务</th><th scope="col">开工</th><th scope="col">最后工作日</th><th scope="col">工作日数</th></tr></thead>
          <tbody>{schedule.tasks.map(task => <tr key={task.key}>
            <th scope="row">{title(task.key)}</th><td>{task.startDate}</td><td>{task.workDates.at(-1)}</td><td>{task.workDates.length}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>;
}

function ScheduleReasons({ reasons, title }: { reasons: Array<{ code: keyof typeof reasonLabels; nodeKeys: string[] }>; title(key: string): string }) {
  return <div className="project-conflict" role="status"><strong>当前无法排程</strong>
    <ul>{reasons.map(reason => <li key={reason.code}>{reasonLabels[reason.code]} {reason.nodeKeys.map(title).join('、')}</li>)}</ul>
  </div>;
}
