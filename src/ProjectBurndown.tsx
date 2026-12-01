import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, Repository } from '../shared/contracts';
import type { ProjectFieldSchema } from '../shared/project-custom-fields';
import type { ProjectBurndown, ProjectBurndownPreview, ProjectBurndownRequest } from '../shared/project-burndown';
import { API, request } from './api';
import { CompactSelect } from './CompactSelect';
import { fieldDate, revision } from './project-workspace-data';

const day = 86_400_000, utcDate = (value: number) => new Date(value).toISOString().slice(0, 10);
const invalid = () => Error('燃尽返回的历史范围、来源或统计不一致。');
const epoch = (value: string) => typeof value === 'string' && /^[A-Z2-7]{26}$/.test(value);
const observed = (value: number) => Number.isSafeInteger(value) && value > 0 && Number.isFinite(new Date(value).getTime());
const count = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 1000;

function decimal(value: string) {
  if (typeof value !== 'string' || value.length > 350 || !/^(0|[1-9]\d*)(\.\d*[1-9])?$/.test(value) || !Number.isFinite(Number(value))) throw invalid();
  const [integer, fraction = ''] = value.split('.');
  return { units: BigInt(integer + fraction), scale: fraction.length };
}

function validate(raw: ProjectBurndownPreview, repoId: number, projectId: number, input: ProjectBurndownRequest): ProjectBurndown {
  const chart = raw?.chart, evidence = raw?.currentObservation, measure = chart?.metric;
  if (!chart || chart.repositoryId !== repoId || chart.projectId !== projectId || chart.from !== input.from || chart.to !== input.to ||
      measure?.type !== input.metric.type || measure.type === 'field' && (input.metric.type !== 'field' || measure.fieldId !== input.metric.fieldId) ||
      chart.timezone !== 'UTC' || chart.timeBasis !== 'independent-source-observation-days' ||
      chart.completion !== 'native-closed-including-closed-unmerged-pulls' || chart.completeWithinCoverage !== true ||
      chart.nonAtomic !== true || evidence?.nonAtomic !== true || evidence.native !== 'fresh-caught-up-feed-and-guarded-membership') throw invalid();
  const coverage = chart.coverage, fields = coverage?.fields, native = coverage?.native;
  if (coverage?.prehistoryCertified !== false || !native || !epoch(native.epoch) || !observed(native.observedUnixMs)) throw invalid();
  if (measure.type === 'field') {
    if (!fields || !epoch(fields.epoch) || !observed(fields.observedUnixMs) || revision(fields.fromRevision) > revision(evidence.fieldRevision)) throw invalid();
  } else if (fields || evidence.fieldRevision !== undefined) throw invalid();
  const starts = Math.max(native.observedUnixMs, fields?.observedUnixMs ?? 0), first = Date.parse(input.from);
  const days = (Date.parse(input.to) - first) / day + 1;
  if (starts !== coverage.startsObservedUnixMs || first < Math.floor(starts / day) * day ||
      !Array.isArray(chart.points) || chart.points.length !== days) throw invalid();
  chart.points.forEach((point, index) => {
    const midnight = first + index * day;
    if (point?.date !== utcDate(midnight) || !observed(point.throughObservedUnixMs) || point.throughObservedUnixMs < Math.max(starts, midnight) ||
        point.throughObservedUnixMs >= midnight + day || point.partialStart !== (starts > midnight) ||
        typeof point.partialEnd !== 'boolean' || !point.partialEnd && point.throughObservedUnixMs !== midnight + day - 1 ||
        !count(point.members) || !count(point.open) || !count(point.closed) || point.members !== point.open + point.closed) throw invalid();
    const [total, remaining, complete] = [point.total, point.remaining, point.completed].map(decimal);
    const scale = Math.max(total.scale, remaining.scale, complete.scale);
    const exact = (amount: typeof total) => amount.units * 10n ** BigInt(scale - amount.scale);
    if (exact(total) !== exact(remaining) + exact(complete) || measure.type === 'count' &&
        (point.total !== String(point.members) || point.remaining !== String(point.open))) throw invalid();
  });
  return chart;
}

export default function ProjectBurndown({ me, repo, projectId, schema }: {
  me: MeResponse; repo: Repository; projectId: number; schema?: ProjectFieldSchema;
}) {
  const [from, setFrom] = useState(() => utcDate(Date.now() - 13 * day)), [to, setTo] = useState(() => utcDate(Date.now()));
  const [metric, setMetric] = useState('count'), [selected, setSelected] = useState('');
  const [input, setInput] = useState<ProjectBurndownRequest>(), [error, setError] = useState('');
  const fields = schema?.fields.filter(field => !field.archived && (field.type === 'number' || field.type === 'formula')) ?? [];
  const result = useQuery({
    queryKey: ['project-burndown', me.user!.id, me.user!.login, me.csrfToken, repo.id, projectId, input],
    enabled: !!input, retry: false, gcTime: 0, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => validate(await request<ProjectBurndownPreview>(
      API + `/repos/${repo.id}/projects/${projectId}/burndown/preview`, signal, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify(input),
      }), repo.id, projectId, input!),
  });
  function reset() { setInput(undefined); setError(''); }
  function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    try {
      const first = Date.parse(fieldDate(from)), last = Date.parse(fieldDate(to));
      if (last < first || last > Date.parse(utcDate(Date.now())) || (last - first) / day >= 366) throw Error('请选择截至今天的连续 1 至 366 个 UTC 日。');
      if (metric === 'field' && !fields.some(field => field.id === selected)) throw Error('请选择数字或公式字段。');
      const next: ProjectBurndownRequest = { from, to, metric: metric === 'field' ? { type: 'field', fieldId: selected }
        : { type: metric === 'native-estimate' ? 'native-estimate' : 'count' } };
      if (JSON.stringify(next) === JSON.stringify(input)) void result.refetch(); else setInput(next);
    } catch (failure) { setError(failure instanceof Error ? failure.message : '请核对日期和统计口径。'); }
  }
  const chart = input && !result.isFetching && !result.error ? result.data : undefined;
  const limit = chart ? Math.max(1, ...chart.points.map(point => Number(point.total))) : 1;
  return <section aria-label="项目燃尽">
    <form className="project-editor" onSubmit={submit} aria-label="燃尽条件">
      <div className="project-editor-heading"><h3>燃尽预览</h3></div>
      <p className="project-hint">以 UTC 日统计真实历史，关闭的修改审核计入已完成。覆盖不足时会提示可用性。</p>
      <fieldset disabled={result.isFetching}>
        <div className="project-query-grid">
          <label>燃尽开始日<input type="date" value={from} onChange={event => { setFrom(event.target.value); reset(); }} /></label>
          <label>燃尽结束日<input type="date" value={to} onChange={event => { setTo(event.target.value); reset(); }} /></label>
          <label>统计口径<CompactSelect label="燃尽统计口径" value={metric}
            options={[{ value: 'count', label: '任务数量' }, { value: 'native-estimate', label: '原生估算（秒）' }, { value: 'field', label: '数字或公式字段', disabled: !fields.length }]}
            onChange={value => { setMetric(value); reset(); }} /></label>
          {metric === 'field' && <label>估算字段<CompactSelect label="燃尽估算字段" value={selected}
            options={[{ value: '', label: '选择字段' }, ...fields.map(field => ({ value: field.id, label: field.name }))]}
            onChange={value => { setSelected(value); reset(); }} /></label>}
        </div>
        <button type="submit" className="button primary">读取燃尽预览</button>
      </fieldset>
    </form>
    {error && <p role="alert" className="inline-error">{error}</p>}
    {result.isFetching && <p role="status">正在核对原生历史覆盖…</p>}
    {input && result.error && <p role="alert" className="inline-error">{result.error.message}</p>}
    {chart && <div className="project-burndown-result">
      <p className="project-hint">历史覆盖自 {new Date(chart.coverage.startsObservedUnixMs).toISOString().slice(0, 16).replace('T', ' ')} UTC。</p>
      <div className="project-table-scroll" role="region" tabIndex={0} aria-label="每日燃尽明细">
        <table className="project-task-table project-burndown-table"><thead><tr><th>UTC 日期</th><th>剩余 / 总量</th><th>已完成</th></tr></thead>
          <tbody>{chart.points.map(point => <tr key={point.date}>
            <th scope="row">{point.date}{(point.partialStart || point.partialEnd) && <small>部分日覆盖</small>}</th>
            <td><span>{point.remaining} / {point.total}</span><div className="project-burndown-meter" aria-hidden="true">
              <span style={{ width: `${Number(point.remaining) / limit * 100}%` }} />
            </div></td><td>{point.completed}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>}
  </section>;
}
