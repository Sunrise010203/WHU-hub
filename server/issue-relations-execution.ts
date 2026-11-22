import type { RelationPreview, RelationEdit, RelationContext, RelationEdge } from '../shared/issue-relations';
import type { GiteaAdapter } from './gitea';
import { relationHash, relationChanged, openRelationSession, type RelationAccess } from './issue-relations';
import { IssueRelationStore, relationOperation } from './issue-relations-store';
import { missing, PortalError } from './domain';
import { parseRelationContext } from './issue-relations-contract';

export type RelationAudit = (event: string, repository: number, actor: number, detail: string) => void;
export const invalidRelationInput = () => new PortalError(400, 'INVALID_ISSUE_RELATIONS', '请核对明确结构化关系选择、操作编号、完整预览版本与确认。');
const unknown = () => new PortalError(503, 'ISSUE_RELATIONS_OUTCOME_UNKNOWN', '批次已停止，可能已有操作生效；请只读核对原操作，不要重发、续跑或补偿。');
function fields(raw: any, keys: string[]): Record<string, any> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || keys.some(k => !Object.hasOwn(raw, k))) throw invalidRelationInput(); return raw;
}
export function relationUUID(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(raw)) throw invalidRelationInput(); return raw;
}
function edits(raw: unknown): RelationEdit[] {
  if (!Array.isArray(raw) || !raw.length) throw invalidRelationInput();
  if (raw.length > 20) throw new PortalError(413, 'ISSUE_RELATIONS_LIMIT', '每批最多20条明确且唯一的结构化关系选择，不会截断执行。');
  const values = raw.map(v => {
    const e = fields(v, ['kind', 'number', 'targetId', 'type', 'operation']);
    if (!['parent', 'duplicate', 'related'].includes(e.type) || !['issue', 'pull'].includes(e.kind) || !['add', 'remove'].includes(e.operation) || [e.number, e.targetId].some(n => typeof n !== 'number' || !Number.isSafeInteger(n) || n <= 0)) throw invalidRelationInput();
    return { kind: e.kind, number: e.number, targetId: e.targetId, type: e.type, operation: e.operation } as RelationEdit;
  });
  if (new Set(values.map(e => `${e.kind}:${e.number}:${e.type}:${e.targetId}`)).size !== values.length) throw invalidRelationInput(); return values;
}
const content = (contexts: RelationContext[]) => relationHash(contexts.map(c => ({ ...c, revision: '' })));
function edgeFor(context: RelationContext, edit: RelationEdit): RelationEdge {
  const edge = { type: edit.type, source: context.issue, target: context.target };
  if (edge.type === 'related' && edge.source.id > edge.target.id) [edge.source, edge.target] = [edge.target, edge.source];
  return edge;
}
const edgeKey = (edge: RelationEdge) => `${edge.type}:${edge.source.id}:${edge.target.id}`;
function advance(contexts: RelationContext[], index: number, edit: RelationEdit) {
  const edge = edgeFor(contexts[index], edit), key = edgeKey(edge);
  for (const c of contexts) if (c.issue.id === edge.source.id || c.issue.id === edge.target.id) {
    c.relations = c.relations.filter(e => edgeKey(e) !== key);
    if (edit.operation === 'add') c.relations.push(edge);
    c.relations.sort((a, b) => a.type === b.type ? a.source.id - b.source.id || a.target.id - b.target.id : a.type < b.type ? -1 : 1);
    c.children = { open: 0, closed: 0, total: 0 };
    for (const e of c.relations) if (e.type === 'parent' && e.target.id === c.issue.id) { c.children.total++; c.children[e.source.state]++; }
  }
}

type Session = Awaited<ReturnType<typeof openRelationSession>>;
export class IssueRelations {
  constructor(readonly adapter: GiteaAdapter, readonly store: IssueRelationStore, readonly id: number, readonly access: RelationAccess, readonly audit: RelationAudit = () => {}) {}
  private async prepare(s: Session, selected: RelationEdit[]) {
    const observation = await s.observe(selected); await s.writable(observation.contexts, selected);
    const items = observation.contexts.map((context, i) => {
      const edit = selected[i], exists = context.relations.some(e => edgeKey(e) === edgeKey(edgeFor(context, edit))), willChange = edit.operation === 'add' ? !exists : exists;

      if (willChange && edit.operation === 'add' && context.issue.id === context.target.id) throw relationChanged();
      return { edit, context, willChange };
    });
    if (new Set(items.map(x => edgeKey(edgeFor(x.context, x.edit)))).size !== items.length) throw invalidRelationInput();
    const preview: RelationPreview = { items, revision: relationHash([observation.binding, selected, observation.contexts]), complete: true, nonAtomic: true };
    return { ...observation, preview };
  }
  async preview(raw: unknown): Promise<RelationPreview> {
    const selected = edits(fields(raw, ['edits']).edits), s = await openRelationSession(this.adapter, this.id, this.access);
    return (await this.prepare(s, selected)).preview;
  }
  async operation(id: string) {
    const record = this.store.get(relationUUID(id)), s = await openRelationSession(this.adapter, this.id, this.access);
    if (!record || record.actor !== s.identity.user.id || record.repository !== this.id || record.origin !== relationHash(this.adapter.config.giteaUrl)) throw missing();
    const current = (await s.observe(record.steps)).contexts;
    if (current.some((c, i) => c.issue.id !== record.steps[i].issueId || c.target.repository_id !== record.steps[i].targetRepositoryId)) throw missing();
    return { operation: relationOperation(record), current, nonAtomic: true as const };
  }
  async apply(raw: unknown) {
    const v = fields(raw, ['operationId', 'edits', 'expectedRevision', 'confirm', 'nonAtomic']), operationId = relationUUID(v.operationId), selected = edits(v.edits);
    if (v.confirm !== true || v.nonAtomic !== true || typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision)) throw invalidRelationInput();
    const s = await openRelationSession(this.adapter, this.id, this.access), origin = relationHash(this.adapter.config.giteaUrl), actor = s.identity.user.id;
    const digest = relationHash([actor, this.id, origin, selected, v.expectedRevision]), existing = this.store.get(operationId);
    if (existing) {
      if (existing.actor !== actor || existing.repository !== this.id || existing.origin !== origin) throw missing();
      if (existing.digest !== digest) throw new PortalError(409, 'ISSUE_RELATION_OPERATION_CONFLICT', '操作编号已绑定其它确认，请只读核对原操作。');
      return (await this.operation(operationId)).operation;
    }
    const initial = await this.prepare(s, selected);
    if (initial.preview.revision !== v.expectedRevision) throw relationChanged();
    if (!initial.preview.items.some(x => x.willChange)) throw new PortalError(422, 'ISSUE_RELATIONS_NO_CHANGE', '所有选择均已处于目标状态，没有派发操作。');
    const fresh = this.store.start({ operationId, actor, repository: this.id, origin, digest, steps: initial.preview.items.map(x => ({ ...x.edit, issueId: x.context.issue.id, targetRepositoryId: x.context.target.repository_id, status: 'not_dispatched' })) });
    if (!fresh) return (await this.operation(operationId)).operation;
    const expected = structuredClone(initial.contexts); let inFlight: number | undefined, dispatched = false;
    const check = async () => {
      const observation = await s.observe(selected); await s.writable(observation.contexts, selected);
      if (observation.binding !== initial.binding || content(observation.contexts) !== content(expected)) throw relationChanged(); return observation;
    };
    try {
      for (let i = 0; i < selected.length; i++) {
        const edit = selected[i]; this.audit('relation.step.started', this.id, actor, `${operationId}:${i}`);
        const current = await check();
        if (!initial.preview.items[i].willChange) { this.store.unchanged(operationId, i); continue; }
        this.store.dispatch(operationId, i); inFlight = i; dispatched = true;
        await s.writable(current.contexts, selected); if (s.binding() !== initial.binding) throw relationChanged();
        const before = current.contexts[i], response = await this.adapter.request(s.root + `/issues/${edit.number}/relations/reliable`, s.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target_id: edit.targetId, type: edit.type, operation: edit.operation, expected_revision: before.revision }) }, 'bytes');
        const result = parseRelationContext(response, { repositoryId: this.id, owner: before.issue.owner, repository: before.issue.repository, number: edit.number, kind: edit.kind, targetId: edit.targetId });
        advance(expected, i, edit);
        if (content([result]) !== content([expected[i]])) throw relationChanged();
        const after = await check(); if (result.revision !== after.contexts[i].revision) throw relationChanged();
        this.audit('relation.step.observed', this.id, actor, `${operationId}:${i}`); await check();
        this.store.verified(operationId, i); inFlight = undefined;
      }
      this.audit('relation.operation.observed', this.id, actor, operationId); await check(); this.store.finish(operationId, 'completed');
      return relationOperation(this.store.get(operationId)!);
    } catch (e) {
      try { if (inFlight !== undefined) this.store.unknown(operationId, inFlight); else this.store.finish(operationId, 'stopped'); } catch { throw unknown(); }
      if (dispatched) throw unknown(); throw e;
    }
  }
}
