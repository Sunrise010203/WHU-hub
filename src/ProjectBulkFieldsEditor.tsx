import { useState } from 'react';
import type { ProjectFieldSchema, ProjectFieldValue } from '../shared/project-custom-fields';
import type { ProjectViewCard } from '../shared/project-view';
import { CompactSelect } from './CompactSelect';
import { FieldValueControl } from './ProjectFieldEditor';
import type { CalendarReader } from './ProjectIterationEditor';
import { fieldAssignment, sameFieldValue, valueLabel } from './project-workspace-data';

export type FieldPatch = Record<string, ProjectFieldValue | null>;
export type BulkTask = Pick<ProjectViewCard, 'id' | 'number' | 'kind'>;
export type BulkChange = { card: BulkTask; values: FieldPatch };

export function ProjectBulkFieldsEditor({ schema, cards, calendar, blocked, save, close }: {
  schema: ProjectFieldSchema; cards: ProjectViewCard[]; calendar: CalendarReader; blocked: boolean;
  save(changes: BulkChange[]): void; close(): void;
}) {
  const [selected, setSelected] = useState<number[]>([]), [changes, setChanges] = useState<Record<number, FieldPatch>>({});
  const [fieldId, setFieldId] = useState(''), [action, setAction] = useState('set'), [value, setValue] = useState<ProjectFieldValue>();
  const [confirmed, setConfirmed] = useState(false), [error, setError] = useState('');
  const fields = schema.fields.filter(field => !field.archived && field.type !== 'formula');
  const field = fields.find(item => item.id === fieldId);
  const added = cards.filter(card => Object.hasOwn(changes, card.number));
  const total = new Set([...added.map(card => card.number), ...selected]).size;
  const name = (card: ProjectViewCard) => `${card.kind === 'pull' ? '修改审核' : '问题'} #${card.number} ${card.title}`;
  function clearConfirmation() { setError(''); setConfirmed(false); }
  function stage() {
    if (!field || !selected.length || blocked) return;
    try {
      if (action === 'clear' && field.required) throw Error('必填字段不能清空。');
      if (action === 'set' && value === undefined) throw Error('请先填写字段值。');
      const assignment = fieldAssignment(field, action === 'clear' ? null : value!);
      if (assignment === null && action !== 'clear') throw Error('请选择要设置的值。');
      const next = { ...changes };
      for (const number of selected) {
        const card = cards.find(item => item.number === number)!;
        const edits = { ...next[number] };
        if (sameFieldValue(card.customValues?.[field.id], assignment ?? undefined)) delete edits[field.id];
        else edits[field.id] = assignment;
        if (Object.keys(edits).length) next[number] = edits; else delete next[number];
      }
      setChanges(next); setSelected([]); clearConfirmation();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '字段值无效。');
    }
  }
  function submit() {
    if (!confirmed || blocked || !added.length) return;
    const missing = added.some(card => fields.some(field => field.required && (Object.hasOwn(changes[card.number], field.id)
      ? changes[card.number][field.id] === null : card.customValues?.[field.id] === undefined)));
    if (missing) { setError('计划中有任务仍缺少必填值。请把对应字段纳入这次修改。'); setConfirmed(false); return; }
    setConfirmed(false);
    save(added.map(({ id, number, kind }) => ({ card: { id, number, kind }, values: changes[number] })));
  }
  return <form className="project-editor" aria-label="批量编辑任务字段" onSubmit={event => { event.preventDefault(); submit(); }}>
    <div className="project-editor-heading"><h3>批量编辑任务字段</h3><button type="button" className="text-link" onClick={close}>关闭编辑</button></div>
    <p className="project-hint">从当前表格选择任务。同一计划最多 20 项任务，可以分次添加不同字段或不同值。</p>
    <fieldset disabled={blocked}>
      <div className="project-bulk-targets" role="group" aria-label="选择批量任务">
        {cards.map(card => <label className="project-check" key={card.id}>
          <input type="checkbox" checked={selected.includes(card.number)}
            disabled={total >= 20 && !selected.includes(card.number) && !Object.hasOwn(changes, card.number)}
            onChange={event => { setSelected(items => event.target.checked ? [...items, card.number] : items.filter(number => number !== card.number)); clearConfirmation(); }} />
          {name(card)}
        </label>)}
      </div>
      <p className="project-hint">本次已选 {selected.length} 项 · 计划已包含 {added.length} 项</p>
      <div className="project-bulk-controls">
        <CompactSelect label="要修改的字段" value={fieldId} options={[{ value: '', label: '选择字段' }, ...fields.map(item => ({ value: item.id, label: item.name }))]}
          onChange={id => { setFieldId(id); setAction('set'); setValue(undefined); clearConfirmation(); }} />
        {field && <CompactSelect label="批量字段操作" value={action}
          options={[{ value: 'set', label: '设置为同一个值' }, { value: 'clear', label: '清空此字段', disabled: !!field.required }]}
          onChange={next => { setAction(next); clearConfirmation(); }} />}
      </div>
      {field && action === 'set' && <FieldValueControl key={field.id} field={field} value={value} calendar={calendar} assignment
        onChange={next => { setValue(next ?? undefined); clearConfirmation(); }} />}
      <button type="button" className="button secondary small" disabled={!field || !selected.length} onClick={stage}>加入修改计划</button>
      {!!added.length && <section className="project-bulk-preview" aria-label="批量修改预览">
        <h4>修改预览 · {added.length} 项任务</h4>
        <ul>{added.map(card => <li key={card.id}>
          <div><strong>{name(card)}</strong><ul>{Object.entries(changes[card.number]).map(([id, value]) => {
            const item = fields.find(field => field.id === id)!;
            return <li key={id}>{item.name}　{valueLabel(item, card.customValues?.[id])} → {value === null ? '清空' : valueLabel(item, value)}</li>;
          })}</ul></div>
          <button className="text-link" type="button" aria-label={`撤销任务 #${card.number} 的批量修改`} onClick={() => {
            setChanges(previous => { const next = { ...previous }; delete next[card.number]; return next; }); clearConfirmation();
          }}>撤销</button>
        </li>)}</ul>
      </section>}
      <label className="project-check"><input type="checkbox" checked={confirmed} disabled={!added.length || !!selected.length}
        onChange={event => setConfirmed(event.target.checked)} />我已核对所有任务及其字段修改</label>
      <button className="button primary" disabled={!confirmed || !added.length || !!selected.length}>应用批量修改</button>
    </fieldset>
    {error && <p className="inline-error" role="alert">{error}</p>}
  </form>;
}
