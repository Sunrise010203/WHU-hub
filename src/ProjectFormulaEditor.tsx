import type { ProjectCustomField, ProjectFormula } from '../shared/project-custom-fields';
import { CompactSelect } from './CompactSelect';
import { checkedFormula } from './project-workspace-data';

type Operator = Extract<ProjectFormula, { op: unknown }>['op'];
export type DraftFormula = { kind: 'number'; value: string } | { kind: 'field'; fieldId: string } |
  { kind: 'operation'; op: Operator; left: DraftFormula; right: DraftFormula };
const operators: Record<Operator, string> = { add: '+', subtract: '−', multiply: '×', divide: '÷' };
const options = [
  { value: 'number', label: '常量' }, { value: 'field', label: '引用字段' },
  { value: 'add', label: '相加' }, { value: 'subtract', label: '相减' },
  { value: 'multiply', label: '相乘' }, { value: 'divide', label: '相除' },
];
const numberDraft = (): DraftFormula => ({ kind: 'number', value: '' });

export function toDraftFormula(value?: ProjectFormula): DraftFormula {
  if (value === undefined) return numberDraft();
  if (typeof value === 'number') return { kind: 'number', value: String(value) };
  if ('fieldId' in value) return { kind: 'field', fieldId: value.fieldId };
  return { kind: 'operation', op: value.op, left: toDraftFormula(value.left), right: toDraftFormula(value.right) };
}

export function formulaSources(fields: ProjectCustomField[], targetId?: string) {
  const byId = new Map(fields.map(field => [field.id, field]));
  function cycles(value: ProjectFormula | undefined, path: Set<string>): boolean {
    if (value === undefined || typeof value === 'number') return false;
    if ('op' in value) return cycles(value.left, path) || cycles(value.right, path);
    if (path.has(value.fieldId)) return true;
    return cycles(byId.get(value.fieldId)?.formula, new Set([...path, value.fieldId]));
  }
  const path = new Set(targetId ? [targetId] : []);
  return fields.filter(field => !field.archived && field.id !== targetId && (
    field.type === 'number' || field.type === 'formula' && !cycles(field.formula, path)));
}

export function defineFormula(draft: DraftFormula, sources: ProjectCustomField[]) {
  function convert(node: DraftFormula): ProjectFormula {
    if (node.kind === 'number') {
      if (!node.value.trim() || !Number.isFinite(Number(node.value))) throw Error('请填写有效的数值常量。');
      return Number(node.value);
    }
    if (node.kind === 'field') {
      if (!sources.some(field => field.id === node.fieldId)) throw Error('请选择可引用的数字或公式字段。');
      return { fieldId: node.fieldId };
    }
    const left = convert(node.left), right = convert(node.right);
    if (node.op === 'divide' && right === 0) throw Error('除数不能为 0。');
    return { op: node.op, left, right };
  }
  return checkedFormula(convert(draft));
}

export function describeFormula(formula: ProjectFormula, fields: ProjectCustomField[]): string {
  if (typeof formula === 'number') return String(formula);
  if ('fieldId' in formula) return fields.find(field => field.id === formula.fieldId)?.name ?? '字段已归档';
  return `(${describeFormula(formula.left, fields)} ${operators[formula.op]} ${describeFormula(formula.right, fields)})`;
}

export function FormulaDefinition({ value, change, sources }: { value: DraftFormula; change(next: DraftFormula): void; sources: ProjectCustomField[] }) {
  return <section className="formula-definition" aria-label="公式表达式">
    <h4>公式表达式</h4>
    <FormulaExpression value={value} change={change} sources={sources} label="结果" depth={1} />
  </section>;
}

function FormulaExpression({ value, change, sources, label, depth }: {
  value: DraftFormula; change(next: DraftFormula): void; sources: ProjectCustomField[]; label: string; depth: number;
}) {
  return <div className="formula-expression">
    <label>{label}<CompactSelect label={`${label}的表达式类型`} value={value.kind === 'operation' ? value.op : value.kind}
      options={options.slice(0, depth === 6 ? 2 : undefined).map(option => ({ ...option, disabled: option.value === 'field' && !sources.length }))}
      onChange={type => {
        if (type === 'number') change(numberDraft());
        else if (type === 'field') change({ kind: type, fieldId: '' });
        else change({ kind: 'operation', op: type as Operator, left: value.kind === 'operation' ? value.left : value, right: value.kind === 'operation' ? value.right : numberDraft() });
      }} /></label>
    {value.kind === 'number' && <label>{label}常量<input type="text" inputMode="decimal" value={value.value}
      onChange={event => change({ kind: 'number', value: event.target.value })} /></label>}
    {value.kind === 'field' && <label>{label}引用<CompactSelect label={`${label}引用字段`} value={value.fieldId}
      options={[{ value: '', label: '选择字段' }, ...sources.map(field => ({ value: field.id, label: field.name }))]}
      onChange={fieldId => change({ kind: 'field', fieldId })} /></label>}
    {value.kind === 'operation' && <div className="formula-operands">
      <FormulaExpression value={value.left} change={next => change({ ...value, left: next })} sources={sources} label={label + '左项'} depth={depth+1} />
      <FormulaExpression value={value.right} change={next => change({ ...value, right: next })} sources={sources} label={label + '右项'} depth={depth+1} />
    </div>}
  </div>;
}
