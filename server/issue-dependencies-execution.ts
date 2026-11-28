import type { DependencyPreview, DependencyEdit, DependencyContext } from '../shared/issue-dependencies';
import type { GiteaAdapter } from './gitea';
import { dependencyHash, dependencyChanged, openDependencySession, type DependencyAccess } from './issue-dependencies';
import { IssueDependencyStore, dependencyOperation } from './issue-dependencies-store';
import { missing, PortalError } from './domain';
import { parseDependencyContext } from './issue-dependencies-contract';

export type DependencyAudit = (event: string, repository: number, actor: number, detail: string) => void;
export const invalidDependencyInput = () => new PortalError(400, 'INVALID_ISSUE_DEPENDENCIES', '请核对明确依赖选择、操作编号、完整预览版本与确认。');
const unknown = () => new PortalError(503, 'ISSUE_DEPENDENCIES_OUTCOME_UNKNOWN', '批次已停止，可能已有操作生效；请只读核对原操作，不要重发、续跑或补偿。');
function fields(raw: any, keys: string[]): Record<string, any> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || keys.some(k => !Object.hasOwn(raw, k))) throw invalidDependencyInput(); return raw;
}
export function dependencyUUID(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(raw)) throw invalidDependencyInput(); return raw;
}
function edits(raw: unknown): DependencyEdit[] {
  if (!Array.isArray(raw) || !raw.length) throw invalidDependencyInput();
  if (raw.length > 20) throw new PortalError(413, 'ISSUE_DEPENDENCIES_LIMIT', '每批最多20条明确且唯一的依赖选择，不会截断执行。');
  const values = raw.map(v => {
    const e = fields(v, ['kind', 'number', 'dependencyId', 'operation']);
    if (!['issue', 'pull'].includes(e.kind) || !['add', 'remove'].includes(e.operation) || [e.number, e.dependencyId].some(n => typeof n !== 'number' || !Number.isSafeInteger(n) || n <= 0)) throw invalidDependencyInput();
    return { kind: e.kind, number: e.number, dependencyId: e.dependencyId, operation: e.operation } as DependencyEdit;
  });
  if (new Set(values.map(e => `${e.kind}:${e.number}:${e.dependencyId}`)).size !== values.length) throw invalidDependencyInput(); return values;
}
const content = (contexts: DependencyContext[]) => dependencyHash(contexts.map(c => ({ ...c, revision: '' })));
function advance(contexts: DependencyContext[], index: number, edit: DependencyEdit) {
  const { issue, dependency } = contexts[index];
  for (const c of contexts) {
    if (c.issue.id === issue.id) { c.dependencies = c.dependencies.filter(n => n.id !== dependency.id); if (edit.operation === 'add') c.dependencies.push(dependency); c.dependencies.sort((a, b) => a.id - b.id); }
    if (c.issue.id === dependency.id) { c.blocks = c.blocks.filter(n => n.id !== issue.id); if (edit.operation === 'add') c.blocks.push(issue); c.blocks.sort((a, b) => a.id - b.id); }
  }
}
type Session = Awaited<ReturnType<typeof openDependencySession>>;
export class IssueDependencies {
  constructor(readonly adapter: GiteaAdapter, readonly store: IssueDependencyStore, readonly id: number, readonly access: DependencyAccess, readonly audit: DependencyAudit = () => {}) {}
  private async prepare(s: Session, selected: DependencyEdit[]) {
    const observation = await s.observe(selected); await s.fresh(true);
    const items = observation.contexts.map((context, i) => {
      const edit = selected[i], exists = context.dependencies.some(n => n.id === edit.dependencyId), willChange = edit.operation === 'add' ? !exists : exists;
      if (willChange && (!context.dependencies_enabled || edit.operation === 'add' && context.issue.repository_id !== context.dependency.repository_id && !context.cross_repository_enabled)) throw new PortalError(422, 'ISSUE_DEPENDENCIES_POLICY', '当前依赖功能或跨仓政策不允许此操作。');
      if (willChange && edit.operation === 'add' && context.issue.id === context.dependency.id) throw dependencyChanged();
      return { edit, context, willChange };
    });
    const preview: DependencyPreview = { items, revision: dependencyHash([observation.binding, selected, observation.contexts]), complete: true, nonAtomic: true };
    return { ...observation, preview };
  }
  async preview(raw: unknown): Promise<DependencyPreview> {
    const selected = edits(fields(raw, ['edits']).edits), s = await openDependencySession(this.adapter, this.id, this.access);
    return (await this.prepare(s, selected)).preview;
  }
  async operation(id: string) {
    const record = this.store.get(dependencyUUID(id)), s = await openDependencySession(this.adapter, this.id, this.access);
    if (!record || record.actor !== s.identity.user.id || record.repository !== this.id || record.origin !== dependencyHash(this.adapter.config.giteaUrl)) throw missing();
    const current = (await s.observe(record.steps)).contexts;
    if (current.some((c, i) => c.issue.id !== record.steps[i].issueId || c.dependency.repository_id !== record.steps[i].dependencyRepositoryId)) throw missing();
    return { operation: dependencyOperation(record), current, nonAtomic: true as const };
  }
  async apply(raw: unknown) {
    const v = fields(raw, ['operationId', 'edits', 'expectedRevision', 'confirm', 'nonAtomic']), operationId = dependencyUUID(v.operationId), selected = edits(v.edits);
    if (v.confirm !== true || v.nonAtomic !== true || typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision)) throw invalidDependencyInput();
    const s = await openDependencySession(this.adapter, this.id, this.access), origin = dependencyHash(this.adapter.config.giteaUrl), actor = s.identity.user.id;
    const digest = dependencyHash([actor, this.id, origin, selected, v.expectedRevision]), existing = this.store.get(operationId);
    if (existing) {
      if (existing.actor !== actor || existing.repository !== this.id || existing.origin !== origin) throw missing();
      if (existing.digest !== digest) throw new PortalError(409, 'ISSUE_DEPENDENCY_OPERATION_CONFLICT', '操作编号已绑定其它确认，请只读核对原操作。');
      return (await this.operation(operationId)).operation;
    }
    const initial = await this.prepare(s, selected);
    if (initial.preview.revision !== v.expectedRevision) throw dependencyChanged();
    if (!initial.preview.items.some(x => x.willChange)) throw new PortalError(422, 'ISSUE_DEPENDENCIES_NO_CHANGE', '所有选择均已处于目标状态，没有派发操作。');
    const fresh = this.store.start({ operationId, actor, repository: this.id, origin, digest, steps: initial.preview.items.map(x => ({ ...x.edit, issueId: x.context.issue.id, dependencyRepositoryId: x.context.dependency.repository_id, status: 'not_dispatched' })) });
    if (!fresh) return (await this.operation(operationId)).operation;
    const expected = structuredClone(initial.contexts); let inFlight: number | undefined, dispatched = false;
    const check = async () => {
      const observation = await s.observe(selected); await s.fresh(true);
      if (observation.binding !== initial.binding || content(observation.contexts) !== content(expected)) throw dependencyChanged(); return observation;
    };
    try {
      for (let i = 0; i < selected.length; i++) {
        const edit = selected[i]; this.audit('dependency.step.started', this.id, actor, `${operationId}:${i}`);
        const current = await check();
        if (!initial.preview.items[i].willChange) { this.store.unchanged(operationId, i); continue; }
        this.store.dispatch(operationId, i); inFlight = i; dispatched = true;
        await s.fresh(true); if (s.binding() !== initial.binding) throw dependencyChanged();
        const before = current.contexts[i], response = await this.adapter.request(s.root + `/issues/${edit.number}/dependencies/reliable`, s.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dependency_id: edit.dependencyId, operation: edit.operation, expected_revision: before.revision }) }, 'bytes');
        const result = parseDependencyContext(response, { repositoryId: this.id, owner: before.issue.owner, repository: before.issue.repository, number: edit.number, kind: edit.kind, dependencyId: edit.dependencyId });
        advance(expected, i, edit);
        if (content([result]) !== content([expected[i]])) throw dependencyChanged();
        const after = await check(); if (result.revision !== after.contexts[i].revision) throw dependencyChanged();
        this.audit('dependency.step.observed', this.id, actor, `${operationId}:${i}`); await check();
        this.store.verified(operationId, i); inFlight = undefined;
      }
      this.audit('dependency.operation.observed', this.id, actor, operationId); await check(); this.store.finish(operationId, 'completed');
      return dependencyOperation(this.store.get(operationId)!);
    } catch (e) {
      try { if (inFlight !== undefined) this.store.unknown(operationId, inFlight); else this.store.finish(operationId, 'stopped'); } catch { throw unknown(); }
      if (dispatched) throw unknown(); throw e;
    }
  }
}
