import type { ProjectCustomField, ProjectCustomState, ProjectFieldValue, ProjectFormula } from '../shared/project-custom-fields';
import { PortalError } from './domain';
import { metadataInput } from './issue-metadata';
import { projectFieldChanged, projectFieldId } from './project-custom-fields';

export const projectFormulaInvalid = () => new PortalError(400, 'INVALID_PROJECT_FORMULA', '公式需要有界数值表达式、活动数值字段引用及无环依赖。');
export const projectFormulaReadOnly = () => new PortalError(400, 'PROJECT_FORMULA_READ_ONLY', '公式值只可从当前源字段计算，不能直接赋值或清空。');
export const projectFormulasDisabled = () => new PortalError(503, 'PROJECT_FORMULAS_DISABLED', '当前环境未开放Projects公式字段，不会忽略已有公式或查询。');
export function projectFormulasGuard(state: ProjectCustomState, enabled: boolean) { if (!enabled && state.fields.some(f => f.type === 'formula' && !f.archived)) throw projectFormulasDisabled(); }
export function parseProjectFormula(raw: unknown): ProjectFormula {
  if (Buffer.byteLength(JSON.stringify(raw) ?? '') > 4096) throw projectFormulaInvalid(); let nodes = 0;
  const parse = (raw: unknown, depth: number): ProjectFormula => {
    if (++nodes > 50 || depth > 6) throw projectFormulaInvalid();
    if (typeof raw === 'number') { if (!Number.isFinite(raw) || Math.abs(raw) > Number.MAX_SAFE_INTEGER) throw projectFormulaInvalid(); return raw === 0 ? 0 : raw; }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw projectFormulaInvalid();
    const r = metadataInput(raw, ['fieldId', 'op', 'left', 'right']), keys = Object.keys(r);
    if (keys.length === 1 && r.fieldId !== undefined) return { fieldId: projectFieldId(r.fieldId) };
    if (keys.length !== 3 || !keys.every(k => ['op', 'left', 'right'].includes(k)) || !['add', 'subtract', 'multiply', 'divide'].includes(r.op as string)) throw projectFormulaInvalid();
    return { op: r.op as 'add' | 'subtract' | 'multiply' | 'divide', left: parse(r.left, depth + 1), right: parse(r.right, depth + 1) };
  }; return parse(raw, 1);
}
export function projectFormulaGraph(fields: ProjectCustomField[]): ProjectCustomField[] {
  const order: ProjectCustomField[] = [], visiting = new Set<string>(), done = new Set<string>();
  const visit = (field: ProjectCustomField) => {
    if (done.has(field.id)) return; if (visiting.has(field.id)) throw projectFormulaInvalid(); visiting.add(field.id);
    const formula = parseProjectFormula(field.formula);
    const walk = (expr: ProjectFormula) => {
      if (typeof expr === 'number') return;
      if ('fieldId' in expr) { const source = fields.find(f => f.id === expr.fieldId); if (!source || source.type !== 'number' && source.type !== 'formula') throw projectFormulaInvalid(); if (source.archived) throw projectFieldChanged(); if (source.type === 'formula') visit(source); }
      else { walk(expr.left); walk(expr.right); }
    }; walk(formula); visiting.delete(field.id); done.add(field.id); order.push({ ...field, formula });
  };
  for (const field of fields) if (field.type === 'formula' && !field.archived) visit(field); return order;
}
export function attachProjectFormulaValues(values: Record<string, ProjectFieldValue>, order: ProjectCustomField[]) {
  const evaluate = (expr: ProjectFormula): number | undefined => {
    if (typeof expr === 'number') return expr;
    if ('fieldId' in expr) return values[expr.fieldId] as number | undefined;
    const a = evaluate(expr.left), b = evaluate(expr.right); if (a === undefined || b === undefined) return undefined;
    const result = expr.op === 'add' ? a + b : expr.op === 'subtract' ? a - b : expr.op === 'multiply' ? a * b : a / b;
    if (expr.op === 'divide' && b === 0 || !Number.isFinite(result) || Math.abs(result) > Number.MAX_SAFE_INTEGER) throw new PortalError(409, 'PROJECT_FORMULA_VALUE_INVALID', '当前任务公式存在除零或结果超出数值范围，请修正源值或公式后重新读取。');
    return result === 0 ? 0 : result;
  };
  for (const field of order) { const result = evaluate(field.formula!); if (result !== undefined) values[field.id] = result; }
}
