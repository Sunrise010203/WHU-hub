import type { IssueLabel } from '../shared/contracts';
import type { IssueLabelChangePreview, IssueLabelChangeResult } from '../shared/issue-advanced-labels';
import { validLabel } from './metadata-management-client';

export type LabelBindingOperation = 'add' | 'remove';
export type LabelBinding = { label: IssueLabel; operation: LabelBindingOperation };
export type LabelBindingPlan = { preview: IssueLabelChangePreview; removed: IssueLabel[]; result: IssueLabel[] };
const bad = () => Error('标签预览与所选操作不一致。请刷新目录后重试。');
const scope = (label: IssueLabel) => {
  const cut = label.name.lastIndexOf('/');
  return label.exclusive && cut > 0 && cut < label.name.length - 1 ? label.name.slice(0, cut) : '';
};
const ids = (list: IssueLabel[]) => list.map(item => item.id);
const sameIds = (before: number[], after: number[]) => before.length === after.length && before.every((id, index) => id === after[index]);
const sameLabel = (a: IssueLabel, b: IssueLabel) => a.id === b.id && a.name === b.name && a.color === b.color
  && a.description === b.description && a.exclusive === b.exclusive && a.archived === b.archived;

export function validBoundLabels(list: IssueLabel[]) {
  return Array.isArray(list) && list.length <= 200 && list.every(validLabel) && new Set(ids(list)).size === list.length;
}

export function checkBindingPlan(preview: IssueLabelChangePreview, target: LabelBinding): LabelBindingPlan {
  const { label, operation } = target;
  if (!preview || !validLabel(preview.label) || !sameLabel(preview.label, label) || preview.operation !== operation
    || preview.nonAtomic !== true || !/^[a-f0-9]{64}$/.test(preview.revision) || !validBoundLabels(preview.labels)
    || !Array.isArray(preview.removedLabelIds) || !Array.isArray(preview.resultingLabelIds) || operation === 'add' && label.archived) throw bad();
  const present = preview.labels.find(item => item.id === label.id), exclusive = scope(label);
  if (present && !sameLabel(present, preview.label)) throw bad();
  const removed = operation === 'remove' ? preview.labels.filter(item => item.id === label.id)
    : present || !exclusive ? [] : preview.labels.filter(item => scope(item) === exclusive);
  const result = preview.labels.filter(item => !removed.some(row => row.id === item.id));
  if (operation === 'add' && !present) result.push(label);
  result.sort((a, b) => a.id - b.id);
  if (result.length > 200 || !sameIds(ids(removed), preview.removedLabelIds) || !sameIds(ids(result), preview.resultingLabelIds)) throw bad();
  return { preview, removed, result };
}

export function checkBindingResult(value: IssueLabelChangeResult, plan: LabelBindingPlan) {
  return value?.nonAtomic === true && validBoundLabels(value.labels) && value.labels.length === plan.result.length
    && value.labels.every((label, i) => sameLabel(label, plan.result[i]));
}
