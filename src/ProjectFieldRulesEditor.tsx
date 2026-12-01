import { useState } from 'react';
import type { ProjectCustomField, ProjectFieldSchema, ProjectFieldValue } from '../shared/project-custom-fields';
import { CompactSelect } from './CompactSelect';
import { FieldValueControl } from './ProjectFieldEditor';
import type { CalendarReader } from './ProjectIterationEditor';
import { availableDefaults, fieldAssignment, sameFieldValue, valueLabel } from './project-workspace-data';

export type FieldRule = { kind: 'required'; required: boolean } | { kind: 'default'; defaultValue: ProjectFieldValue | null };

export function ProjectFieldRulesEditor({ field, schema, calendar, blocked, save, close }: {
  field: ProjectCustomField; schema: ProjectFieldSchema; calendar: CalendarReader; blocked: boolean;
  save(rule: FieldRule): void; close(): void;
}) {
  const [action, setAction] = useState<'default' | 'required'>('default');
  const [value, setValue] = useState<ProjectFieldValue | null>(field.defaultValue ?? null);
  const [confirmed, setConfirmed] = useState(false), [error, setError] = useState('');
  function submit() {
    if (!confirmed || blocked) return;
    try {
      if (action === 'required') {
        save({ kind: 'required', required: !field.required });
      } else {
        const defaultValue = fieldAssignment(field, value);
        if (sameFieldValue(field.defaultValue, defaultValue ?? undefined)) throw Error('默认值没有变化。');
        save({ kind: 'default', defaultValue });
      }
      setConfirmed(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '请核对规则。');
    }
  }
  return <form className="project-editor" aria-label="设置字段规则" onSubmit={event => { event.preventDefault(); submit(); }}>
    <div className="project-editor-heading"><h3>{field.name} · 字段规则</h3><button type="button" className="text-link" onClick={close}>关闭编辑</button></div>
    <p className="project-hint">定义版本 {schema.revision} · {field.required ? '必填' : '选填'} · 当前默认值 {valueLabel(field, field.defaultValue)}</p>
    <fieldset disabled={blocked}>
      <CompactSelect label="规则操作" value={action} options={[{ value: 'default', label: '更改默认值' }, { value: 'required', label: field.required ? '改为选填' : '设为必填' }]}
        onChange={next => { setAction(next as typeof action); setConfirmed(false); setError(''); }} />
      {action === 'default' ? <>
        <FieldValueControl field={field} value={value ?? undefined} assignment calendar={calendar}
          onChange={next => { setValue(next); setConfirmed(false); setError(''); }} />
        <button type="button" className="text-link" onClick={() => { setValue(null); setConfirmed(false); setError(''); }}>移除默认值</button>
        {value === null && <p className="project-hint">未设置默认值。</p>}
        <p className="project-hint">任务已有的值会保留。可在任务编辑处明确应用默认值，填入目前为空的字段。</p>
      </> : <p className="project-hint">{field.required ? '改为选填后，允许任务清空这个字段。'
        : '所有看板成员的任务都需要已有实际值才能设为必填。可以先补齐缺失值。'}</p>}
      <label className="project-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />我已核对并确认字段规则</label>
      <button className="button primary" disabled={!confirmed}>{action === 'required' ? field.required ? '取消必填' : '确认设为必填' : '保存默认值'}</button>
    </fieldset>
    {error && <p role="alert" className="inline-error">{error}</p>}
  </form>;
}

export function ApplyProjectDefaults({ schema, values, blocked, apply }: {
  schema: ProjectFieldSchema; values: Record<string, ProjectFieldValue>; blocked: boolean; apply(): void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const defaults = availableDefaults(schema, values);
  if (!defaults.length) return null;
  const cannotFill = schema.fields.some(field => !field.archived && field.required && values[field.id] === undefined && field.defaultValue === undefined);
  return <details className="project-default-preview">
    <summary>给 {defaults.length} 个空字段填入默认值</summary>
    <ul>{defaults.map(field => <li key={field.id}><strong>{field.name}</strong> {valueLabel(field, field.defaultValue)}</li>)}</ul>
    {cannotFill && <p className="project-hint">此任务还有必填字段没有值。请先完成这些字段。</p>}
    <label className="project-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />我已核对要填入的默认值</label>
    <button type="button" className="button secondary small" disabled={blocked || cannotFill || !confirmed}
      onClick={() => { setConfirmed(false); apply(); }}>应用默认值</button>
  </details>;
}
