import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { ProjectCustomField, ProjectFieldValue, ProjectRecurrence } from '../shared/project-custom-fields';
import { API, request } from './api';
import { checkedCalendar, fieldDate, recurringPeriod, type PeriodDraft } from './project-workspace-data';

export const emptyPeriod: PeriodDraft = { id: null, name: '', startDate: '', endDate: '', archived: false };
export const defaultRecurrence: ProjectRecurrence = { startDate: '', durationDays: 14, gapDays: 0 };
export type CalendarReader = { base: string; revision: number; session: string };

export function IterationDefinitions({ items, change }: { items: PeriodDraft[]; change(items: PeriodDraft[]): void }) {
  function update(index: number, values: Partial<PeriodDraft>) {
    change(items.map((item, i) => i === index ? { ...item, ...values } : item));
  }
  return <section className="iteration-definitions" aria-label="迭代日程">
    <h4>迭代日程</h4>
    <p className="project-hint">结束日可作为下一期的起始日。归档后仍可查看历史任务所属的迭代。</p>
    {items.map((item, index) => <div className="iteration-period-row" key={item.id ?? 'new-' + index}>
      <label>迭代名称 {index + 1}<input value={item.name} onChange={event => update(index, { name: event.target.value })} /></label>
      <label>起始日 {index + 1}<input type="date" value={item.startDate} onChange={event => update(index, { startDate: event.target.value })} /></label>
      <label>结束日 {index + 1}<input type="date" value={item.endDate} onChange={event => update(index, { endDate: event.target.value })} /></label>
      {item.id ? <label className="project-check"><input type="checkbox" checked={item.archived} onChange={event => update(index, { archived: event.target.checked })} />归档迭代 {index + 1}</label>
        : items.length > 1 && <button type="button" className="text-link" aria-label={`移除新迭代 ${index + 1}`} onClick={() => change(items.filter((_, i) => i !== index))}>移除</button>}
    </div>)}
    <button type="button" className="button secondary small" disabled={items.length >= 20} onClick={() => change([...items, { ...emptyPeriod }])}>
      <Plus size={14} />添加迭代
    </button>
  </section>;
}

export function RecurringDefinition({ value, change, existing }: { value: ProjectRecurrence; change(value: ProjectRecurrence): void; existing: boolean }) {
  return <section className="iteration-definitions" aria-label="循环规则">
    <h4>循环规则</h4>
    <div className="iteration-period-row">
      <label>首期起始日<input type="date" value={value.startDate} readOnly={existing} onChange={event => change({ ...value, startDate: event.target.value })} /></label>
      <label>每期持续天数<input type="number" min={1} max={366} value={Number.isNaN(value.durationDays) ? '' : value.durationDays} readOnly={existing}
        onChange={event => change({ ...value, durationDays: event.target.valueAsNumber })} /></label>
      <label>两期间隔天数<input type="number" min={0} max={366} value={Number.isNaN(value.gapDays) ? '' : value.gapDays} readOnly={existing}
        onChange={event => change({ ...value, gapDays: event.target.valueAsNumber })} /></label>
    </div>
    <p className="project-hint">{existing ? '为保留已分配任务的日期，循环规则在创建时固定。' : '间隔填 0 时，每期结束当天开始下一期。'}</p>
  </section>;
}

export function RecurringPeriodPicker({ field, value, change, calendar }: { field: ProjectCustomField; value?: ProjectFieldValue; change(value: number): void; calendar?: CalendarReader }) {
  const current = value !== undefined ? recurringPeriod(field, value) : undefined;
  const [date, setDate] = useState(() => current?.startDate ?? new Date().toISOString().slice(0, 10));
  const [submitted, setSubmitted] = useState('');
  let validDate = false;
  try { fieldDate(date); validDate = true; } catch {}
  const result = useQuery({
    queryKey: ['project-recurring-period', calendar?.session, calendar?.base, calendar?.revision, field.id, submitted],
    enabled: !!calendar && !!submitted, retry: false, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const response = await request(API + calendar!.base + '/custom-fields/' + field.id + '/periods?' + new URLSearchParams({ on: submitted }),
        signal, { cache: 'no-store' });
      return checkedCalendar(response, field, calendar!.revision, submitted);
    },
  });
  return <div className="recurring-period-picker">
    <p className="project-hint">{current ? `已选 ${current.name} · ${current.startDate} 至 ${current.endDate}` : '尚未选择循环迭代'}</p>
    {calendar && <>
      <div className="recurring-period-search">
        <label>按日期查找迭代<input type="date" value={date} onChange={event => { setDate(event.target.value); setSubmitted(''); }} /></label>
        <button type="button" className="button secondary small" disabled={!validDate || result.isFetching} onClick={() => {
          if (submitted === date) void result.refetch(); else setSubmitted(date);
        }}>查找该日迭代</button>
      </div>
      {result.error && <p role="alert" className="inline-error">{result.error.message}</p>}
      {result.isSuccess && !result.isFetching && (result.data ? <button className="text-link" type="button" onClick={() => change(result.data!.index)}>
        选用 {result.data.name}（{result.data.startDate} 至 {result.data.endDate}）</button>
        : <p role="status">这一天没有迭代。请选择其他日期。</p>)}
    </>}
  </div>;
}
