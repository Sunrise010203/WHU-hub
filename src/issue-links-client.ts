import type { Repository } from '../shared/contracts';
import type { DependencyContext, DependencyEdit, DependencyNode, DependencyOperation } from '../shared/issue-dependencies';
import type { RelationContext, RelationEdit, RelationOperation, RelationType } from '../shared/issue-relations';
import type { IssueRelations } from '../shared/issue-governance';
import { API, request } from './api';
import { contentDigest } from './discussion-content-client';
import { validKeyword, validSearchId, workspaceSearch } from './search-workspace-api';
import type { WorkflowTarget } from './workflow-write';

export type GraphMode = 'relations' | 'dependencies';
export type GraphSubject = { repo: Repository; number: number; kind: 'issue' | 'pull' };
export type LinkChoice = { target: DependencyNode; action: 'add' | 'remove'; type?: RelationType };
export type GraphContext = { mode: 'relations'; data: RelationContext } | { mode: 'dependencies'; data: DependencyContext };
export type GraphPlan = { revision: string; items: { choice: LinkChoice; context: GraphContext; willChange: boolean }[] };
export type GraphEntry = NonNullable<WorkflowTarget['graphEdits']>[number];
type WireEdit = RelationEdit | DependencyEdit;
export type GraphOperation = RelationOperation | DependencyOperation;

export const relationNames = { parent: '设为上级', duplicate: '标记为重复', related: '关联' };
export const graphNames = { relations: '关系', dependencies: '依赖' };
export const uuid = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s);
const bad = () => Error('服务未返回完整、匹配的讨论关系数据。');
const object = (v: unknown) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad();
  return v;
};
const knownType = (v: unknown) => v === 'parent' || v === 'duplicate' || v === 'related';
export const nodeName = (v: DependencyNode) => v.owner + '/' + v.repository + ' #' + v.number + ' ' + v.title;
export const nodeLink = (v: DependencyNode) => '/repo/' + v.repository_id + '/' + (v.kind === 'issue' ? 'issues' : 'pulls') + '/' + v.number;
export const chooseKey = (v: LinkChoice) => [v.target.id, v.type].join(':');

export function validNode(v: unknown): DependencyNode {
  const n = object(v) as DependencyNode;
  if (![n.id, n.repository_id, n.number].every(validSearchId) || typeof n.owner !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(n.owner) ||
      typeof n.repository !== 'string' || !n.repository || n.repository.length > 255 || /[\\/?#\x00-\x1f\x7f-\x9f]/.test(n.repository) ||
      n.repository === '.' || n.repository === '..' || typeof n.title !== 'string' || n.title.length > 4096 ||
      !['issue', 'pull'].includes(n.kind) || !['open', 'closed'].includes(n.state)) throw bad();
  return n;
}
const sameNode = (a: DependencyNode, b: DependencyNode) => a.id === b.id && a.repository_id === b.repository_id &&
  a.owner === b.owner && a.repository === b.repository && a.number === b.number && a.kind === b.kind;
function checkedContext(raw: unknown, mode: GraphMode, subject: GraphSubject, selected: DependencyNode): GraphContext {
  const c = object(raw) as RelationContext | DependencyContext;
  const current = validNode(c.issue);
  if (current.number !== subject.number || current.kind !== subject.kind || current.repository_id !== subject.repo.id ||
      current.repository !== subject.repo.name || current.owner !== subject.repo.owner || c.complete !== true || !contentDigest(c.revision) ||
      typeof c.repository_archived !== 'boolean') throw bad();
  if (mode === 'relations') {
    if (c.capability !== 'issue-relations-guarded-v1' || !sameNode(validNode(c.target), selected) || typeof c.target_repository_archived !== 'boolean' ||
        !Array.isArray(c.relations) || c.relations.length > 500) throw bad();
    const children = { open: 0, closed: 0, total: 0 };
    const keys = new Set();
    for (const edge of c.relations) {
      if (!edge || !knownType(edge.type)) throw bad();
      const from = validNode(edge.source), to = validNode(edge.target), key = [edge.type, from.id, to.id].join(':');
      if (!sameNode(current, from) && !sameNode(current, to) || keys.has(key) || edge.type === 'related' && from.id > to.id) throw bad();
      keys.add(key);
      if (edge.type === 'parent' && sameNode(current, to)) { children[from.state]++; children.total++; }
    }
    if (!c.children || Object.entries(children).some(([key, value]) => c.children[key as keyof typeof children] !== value)) throw bad();
    return { mode, data: c };
  }
  if (c.capability !== 'issue-dependencies-guarded-v1' || !sameNode(validNode(c.dependency), selected) ||
      typeof c.dependencies_enabled !== 'boolean' || typeof c.cross_repository_enabled !== 'boolean' ||
      !Array.isArray(c.dependencies) || !Array.isArray(c.blocks) || c.dependencies.length + c.blocks.length > 501) throw bad();
  for (const list of [c.dependencies, c.blocks]) {
    list.forEach(validNode);
    if (new Set(list.map(node => node.id)).size !== list.length) throw bad();
  }
  return { mode, data: c };
}

export const subjectPath = (s: GraphSubject) => '/repos/' + s.repo.id + '/' + (s.kind === 'issue' ? 'issues' : 'pulls') + '/' + s.number;
export const writeRoot = (s: GraphSubject, mode: GraphMode) => '/repos/' + s.repo.id + '/issue-' + mode;

export async function readGraph(s: GraphSubject, mode: GraphMode, target: DependencyNode, signal?: AbortSignal) {
  const params = new URLSearchParams({ [mode === 'relations' ? 'targetId' : 'dependencyId']: String(target.id) });
  const value = await request<{ context: unknown; revision: string; complete: boolean; nonAtomic: boolean }>(
    API + subjectPath(s) + '/' + mode + '/reliable?' + params, signal, { cache: 'no-store' });
  if (value?.complete !== true || value.nonAtomic !== true || !contentDigest(value.revision)) throw bad();
  return checkedContext(value.context, mode, s, target);
}

export function graphEdits(s: GraphSubject, choices: LinkChoice[]): WireEdit[] {
  return choices.map(v => {
    const keys = { kind: s.kind, number: s.number, operation: v.action };
    return v.type ? { ...keys, targetId: v.target.id, type: v.type } : { ...keys, dependencyId: v.target.id };
  });
}
function sameEdit(raw: unknown, e: WireEdit) {
  return raw && typeof raw === 'object' && Object.keys(raw).length === Object.keys(e).length &&
    Object.keys(e).every(k => (raw as Record<string, unknown>)[k] === (e as unknown as Record<string, unknown>)[k]);
}
export function checkPlan(raw: unknown, s: GraphSubject, mode: GraphMode, choices: LinkChoice[]): GraphPlan {
  const value = object(raw) as { items: Array<{ edit: unknown; context: unknown; willChange: boolean }>; revision: string; complete: boolean; nonAtomic: boolean };
  if (value.complete !== true || value.nonAtomic !== true || !contentDigest(value.revision) || !Array.isArray(value.items) ||
      value.items.length !== choices.length) throw bad();
  const edits = graphEdits(s, choices);
  const items = value.items.map((item, index) => {
    if (!item || !sameEdit(item.edit, edits[index]) || typeof item.willChange !== 'boolean') throw bad();
    const choice = choices[index], context = checkedContext(item.context, mode, s, choice.target);
    if (context.data.issue.id === choice.target.id || context.data.repository_archived ||
        context.mode === 'relations' && context.data.target_repository_archived ||
        context.mode === 'dependencies' && item.willChange && (!context.data.dependencies_enabled ||
          choice.action === 'add' && choice.target.repository_id !== s.repo.id && !context.data.cross_repository_enabled)) throw bad();
    const exists = context.mode === 'dependencies' ? context.data.dependencies.some(node => node.id === choice.target.id) :
      context.data.relations.some(edge => edge.type === choice.type && (edge.source.id === context.data.issue.id && edge.target.id === choice.target.id ||
        edge.type === 'related' && edge.target.id === context.data.issue.id && edge.source.id === choice.target.id));
    if (item.willChange !== (choice.action === 'add' ? !exists : exists)) throw bad();
    return { choice, context, willChange: item.willChange };
  });
  if (items.some(item => item.context.data.issue.id !== items[0].context.data.issue.id)) throw bad();
  return { revision: value.revision, items };
}
export const recordedEdits = (plan: GraphPlan): GraphEntry[] => plan.items.map(({ choice, willChange }) => ({
  targetId: choice.target.id, repoId: choice.target.repository_id, action: choice.action, ...(choice.type ? { type: choice.type } : {}), willChange,
}));

export function checkOperation(value: unknown, id: string, subject: GraphSubject, mode: GraphMode, issueId: number, entries: GraphEntry[]): GraphOperation {
  const op = object(value) as GraphOperation;
  if (!uuid(id) || !validSearchId(issueId) || !Array.isArray(entries) || !entries.length || entries.length > 20 ||
      op.operationId !== id || !['completed', 'stopped', 'unknown'].includes(op.state) || typeof op.createdAt !== 'string' || !Number.isFinite(Date.parse(op.createdAt)) ||
      !Array.isArray(op.steps) || op.steps.length !== entries.length) throw bad();
  for (let pos = 0; pos < entries.length; pos++) {
    const step = op.steps[pos], e = entries[pos];
    if (!step || !e || !validSearchId(e.targetId) || !validSearchId(e.repoId) || !['add', 'remove'].includes(e.action) ||
        typeof e.willChange !== 'boolean' || step.kind !== subject.kind || step.number !== subject.number ||
        step.issueId !== issueId || e.action !== step.operation || !['verified', 'unchanged', 'unknown', 'not_dispatched'].includes(step.status) ||
        step.status === 'verified' && !e.willChange || step.status === 'unchanged' && e.willChange ||
        op.state === 'completed' && !['verified', 'unchanged'].includes(step.status)) throw bad();
    if (mode === 'relations') {
      if (!('targetId' in step) || !knownType(e.type) || step.targetId !== e.targetId || e.type !== step.type || step.targetRepositoryId !== e.repoId) throw bad();
    } else if (!('dependencyId' in step) || e.type !== undefined || step.dependencyId !== e.targetId || step.dependencyRepositoryId !== e.repoId) throw bad();
  }
  return op;
}

export function checkGraphRecovery(raw: unknown, id: string, subject: GraphSubject, mode: GraphMode, issueId: number, entries: GraphEntry[]) {
  const result = object(raw) as { operation: unknown; current: unknown[]; nonAtomic: boolean };
  const operation = checkOperation(result.operation, id, subject, mode, issueId, entries);
  if (result.nonAtomic !== true || !Array.isArray(result.current) || result.current.length !== entries.length) throw bad();
  const targets: DependencyNode[] = [];
  for (let index = 0; index < entries.length; index++) {
    const row = object(result.current[index]) as RelationContext | DependencyContext;
    const target = validNode(mode === 'relations' ? (row as RelationContext).target : (row as DependencyContext).dependency);
    if (target.id !== entries[index].targetId || target.repository_id !== entries[index].repoId ||
        checkedContext(row, mode, subject, target).data.issue.id !== issueId) throw bad();
    targets.push(target);
  }
  return { operation, targets };
}

export async function readLegacyDependencies(s: GraphSubject, signal?: AbortSignal) {
  const result = await request<IssueRelations>(API + subjectPath(s) + '/relations', signal, { cache: 'no-store' });
  const read = (list: IssueRelations['dependencies']) => {
    if (!Array.isArray(list) || list.length > 100 || list.some(v => !v || !validSearchId(v.id) || !validSearchId(v.number) ||
        typeof v.title !== 'string' || !['open', 'closed'].includes(v.state)) || new Set(list.map(v => v.id)).size !== list.length) throw bad();
    return list.map(row => validNode({ ...row, kind: 'issue', repository_id: s.repo.id, owner: s.repo.owner, repository: s.repo.name }));
  };
  if (result?.complete !== true || result.nonAtomic !== true || result.issue?.number !== s.number || !validSearchId(result.issue.id)) throw bad();
  return { issueId: result.issue.id, depends: read(result.dependencies), blocks: read(result.blocks) };
}

export async function searchLinkTargets(kind: GraphSubject['kind'], q: string, page: number, signal: AbortSignal) {
  const result = await workspaceSearch({ kind: kind === 'issue' ? 'issues' : 'pulls', q, page, state: 'all', filters: {} }, signal);
  if (result.kind !== 'issues' && result.kind !== 'pulls') throw bad();
  const rows = (result.kind === 'issues' ? result.data.issues : result.data.pulls).map(hit => validNode({
    id: hit.id, repository_id: hit.repository.id, owner: hit.repository.owner, repository: hit.repository.name,
    number: hit.number, kind, title: hit.title, state: hit.state,
  }));
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw bad();
  return { rows, next: result.data.hasMore && page < 10000 };
}
export async function findGraphSubject(s: GraphSubject, title: string, signal: AbortSignal) {
  let query = title.trim();
  while (query && !validKeyword(query)) query = Array.from(query).slice(0, -1).join('');
  if (!query) return;
  for (let page = 1; page <= 5; page++) {
    const hits = await searchLinkTargets(s.kind, query, page, signal);
    const result = hits.rows.find(node => node.repository_id === s.repo.id && node.owner === s.repo.owner &&
      node.repository === s.repo.name && node.number === s.number);
    if (result || !hits.next) return result;
  }
}
