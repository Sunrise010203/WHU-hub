import type { IssueBatchChange, IssueBatchItem, IssueBatchPlanChange, IssueBatchPlanEdit, IssueBatchPlanPreview, IssueBatchPlanResult, IssueBatchPreview, IssueBatchResult } from '../shared/issue-batch';
import { API, request } from './api';

export type BatchStep = { numbers: number[]; change: IssueBatchPlanChange };
export type BatchInput =
  | { path: 'batch'; body: { numbers: number[]; change: IssueBatchChange } }
  | { path: 'batch-plan'; body: { edits: IssueBatchPlanEdit[] } };
export type BatchPreview = IssueBatchPreview | IssueBatchPlanPreview;
type BatchResult = IssueBatchResult | IssueBatchPlanResult;
type ChangePreview = IssueBatchPlanPreview['items'][number]['changes'][number];

const badPreview = () => Error('返回的批量变更与本次选择不一致。请重新核对。');
const positive = (id: number) => Number.isSafeInteger(id) && id > 0;
const signature = (change: IssueBatchPlanChange) => JSON.stringify(Object.entries(change).sort(([a], [b]) => a.localeCompare(b)));
const changeKey = (change: IssueBatchPlanChange) => change.kind === 'label' || change.kind === 'assignee' ? change.kind + ':' + change.id : change.kind;

export function batchInput(numbers: number[], steps: BatchStep[]): BatchInput {
  const edits = numbers.map(number => ({ number, changes: steps.filter(step => step.numbers.includes(number)).map(step => step.change) })).filter(item => item.changes.length > 0);
  if (!edits.length) throw Error('请先选择问题和要执行的操作。');
  if (edits.some(item => new Set(item.changes.map(changeKey)).size !== item.changes.length)) throw Error('同一问题存在重复操作。请移除冲突项后再核对。');
  if (edits.some(item => item.changes.length > 8) || edits.reduce((total, item) => total + item.changes.length, 0) > 40) throw Error('一次最多核对 40 项改动，每个问题最多 8 项。');
  const first = steps[0];
  if (steps.length === 1 && first.change.kind !== 'content') return { path: 'batch', body: { numbers: edits.map(item => item.number), change: first.change } };
  return { path: 'batch-plan', body: { edits } };
}

export function batchNumbers(input: BatchInput) {
  return input.path === 'batch' ? input.body.numbers : input.body.edits.map(item => item.number);
}

export function batchChanges(preview: BatchPreview, item: IssueBatchItem): ChangePreview[] {
  if ('change' in preview) return [{ change: preview.change, target: preview.target, willChange: item.willChange }];
  return (item as IssueBatchPlanPreview['items'][number]).changes;
}

function expectedChange(row: IssueBatchItem & { body?: string }, change: IssueBatchPlanChange) {
  switch (change.kind) {
    case 'state': return row.state !== change.state;
    case 'label': return row.labels.some(item => item.id === change.id) !== (change.action === 'add');
    case 'assignee': return row.assignees.some(item => item.id === change.id) !== (change.action === 'add');
    case 'milestone': return (row.milestone?.id ?? null) !== change.id;
    case 'content':
      if (typeof row.body !== 'string') throw badPreview();
      return (change.title !== undefined && row.title !== change.title) || (change.body !== undefined && row.body !== change.body);
  }
}

export function checkBatchPreview(value: BatchPreview, input: BatchInput): BatchPreview {
  const numbers = batchNumbers(input);
  if (!value || (input.path === 'batch') !== ('change' in value) || value.complete !== true || value.nonAtomic !== true || !/^[a-f0-9]{64}$/.test(value.revision) || !Array.isArray(value.items) || value.items.length !== numbers.length || new Set(value.items.map(item => item?.id)).size !== numbers.length) throw badPreview();
  value.items.forEach((row, index) => {
    if (!row || row.number !== numbers[index] || !positive(row.id) || typeof row.title !== 'string' || !['open', 'closed'].includes(row.state) || !Number.isFinite(Date.parse(row.updatedAt)) || !Array.isArray(row.labels) || !Array.isArray(row.assignees) || row.labels.some(label => !positive(label?.id) || typeof label.name !== 'string') || row.assignees.some(user => !positive(user?.id) || typeof user.login !== 'string') || (row.milestone !== null && (!positive(row.milestone?.id) || typeof row.milestone.title !== 'string' || !['open', 'closed'].includes(row.milestone.state)))) throw badPreview();
    const changes = input.path === 'batch' ? [input.body.change] : input.body.edits[index].changes;
    const observed = batchChanges(value, row);
    if (!Array.isArray(observed) || changes.length !== observed.length) throw badPreview();
    observed.forEach((step, i) => {
      const change = changes[i];
      if (!step?.change || signature(change) !== signature(step.change) || step.willChange !== expectedChange(row, change)) throw badPreview();
      const id = 'id' in change ? change.id : null;
      const needsTarget = id !== null && !(change.kind === 'assignee' && change.action === 'remove' && !step.willChange);
      if (step.target === null ? needsTarget : id === null || step.target?.id !== id || typeof step.target.display !== 'string') throw badPreview();
    });
    if (row.willChange !== observed.some(step => step.willChange)) throw badPreview();
  });
  return value;
}

export function checkBatchResult(value: BatchResult, input: BatchInput, before: BatchPreview) {
  if (!value || !Array.isArray(value.results)) return false;
  const after = checkBatchPreview(value.snapshot, input);
  const results = before.items.flatMap(row => batchChanges(before, row).map((step, index) => ({ number: row.number, index: input.path === 'batch-plan' ? index : undefined, status: step.willChange ? 'changed' : 'unchanged' })));
  return after.items.every((row, index) => row.id === before.items[index].id && !row.willChange) &&
    value.results.length === results.length && value.results.every((result, i) => result?.number === results[i].number && (!('index' in result) ? undefined : result.index) === results[i].index && result.status === results[i].status);
}

export const batchUrl = (repoId: number, input: BatchInput) => `/repos/${repoId}/issues/${input.path}`;
export async function previewBatch(repoId: number, input: BatchInput, csrfToken: string) {
  return checkBatchPreview(await request<BatchPreview>(API + batchUrl(repoId, input) + '/preview', undefined, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(input.body),
  }), input);
}

export function batchChangeLabel(change: IssueBatchPlanChange, display?: string) {
  switch (change.kind) {
    case 'state': return change.state === 'closed' ? '关闭问题' : '重新打开问题';
    case 'label': return (change.action === 'add' ? '添加标签 ' : '移除标签 ') + (display ?? '#' + change.id);
    case 'assignee': return (change.action === 'add' ? '分配负责人 ' : '移除负责人 ') + (display ? '@' + display : '#' + change.id);
    case 'milestone': return change.id === null ? '清空里程碑' : '设置里程碑 ' + (display ?? '#' + change.id);
    case 'content': return [change.title === undefined ? '' : '修改标题', change.body === undefined ? '' : '修改正文'].filter(Boolean).join('、');
  }
}
