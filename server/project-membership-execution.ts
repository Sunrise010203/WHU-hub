import { isDeepStrictEqual } from 'node:util';
import type { MembershipEdit, MembershipPreview } from '../shared/project-membership';
import type { GiteaAdapter } from './gitea';
import { membershipHash, membershipChanged, openMembershipSession, type MembershipAccess } from './project-membership-reliable';
import { membershipOperation, type ProjectMembershipStore, type MembershipRecord } from './project-membership-store';
import { invalidMembershipInput, membershipFields, membershipEdits, membershipTarget, membershipSnapshot, advanceMembership, acceptMembershipResult, type MembershipSnapshot } from './project-membership-plan';
import { parseMembershipContext } from './project-membership-contract';
import { missing, PortalError } from './domain';

export type MembershipAudit = (event: string, repository: number, actor: number, detail: string) => void;
type Session = Awaited<ReturnType<typeof openMembershipSession>>;
const unknown = () => new PortalError(503, 'PROJECT_MEMBERSHIP_OUTCOME_UNKNOWN', '批次已停止，可能已有操作生效；请只读核对原操作，不要重发、续跑或补偿。');
export function membershipUUID(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(raw)) throw invalidMembershipInput(); return raw;
}
const targets = (edits: MembershipEdit[]) => [...new Set(edits.map(membershipTarget))];
function nativeMutation(edit: MembershipEdit, revision: string) {
  return { operation: edit.operation, ...('targetId' in edit ? { target_id: edit.targetId } : {}), ...('columnId' in edit ? { column_id: edit.columnId } : {}), ...('position' in edit ? { position: { unassigned: edit.position.unassigned, column_id: edit.position.columnId } } : {}), ...('issueIds' in edit ? { issue_ids: edit.issueIds } : {}), expected_revision: revision };
}
export class ProjectMembership {
  constructor(readonly adapter: GiteaAdapter, readonly store: ProjectMembershipStore, readonly id: number, readonly projectId: number, readonly access: MembershipAccess, readonly audit: MembershipAudit = () => {}) {}
  private open() { return openMembershipSession(this.adapter, this.id, this.projectId, this.access); }
  private async prepare(s: Session, edits: MembershipEdit[]) {
    const read = await s.observe(targets(edits)); await s.writable(read.contexts, edits.every(e => e.operation === 'delete-project') ? 'delete-project' : 'attach');
    const state = membershipSnapshot(read.contexts), willChange: boolean[] = []; let predicted = state;
    for (const edit of edits) { const next = advanceMembership(predicted, edit); willChange.push(next.willChange); predicted = next.state; }
    const preview: MembershipPreview = { edits, contexts: read.contexts, willChange, revision: membershipHash([read.binding, edits, state]), complete: true, nonAtomic: true };
    return { state, binding: read.binding, preview };
  }
  async preview(raw: unknown): Promise<MembershipPreview> {
    const edits = membershipEdits(membershipFields(raw, ['edits']).edits); return (await this.prepare(await this.open(), edits)).preview;
  }
  private owns(record: MembershipRecord, s: Session) {
    if (record.actor !== s.identity.user.id || record.repository !== this.id || record.project !== this.projectId || record.origin !== membershipHash(this.adapter.config.giteaUrl)) throw missing();
  }
  async operation(id: string) {
    const record = this.store.get(membershipUUID(id)), s = await this.open(); if (!record) throw missing(); this.owns(record, s);
    const current = (await s.observe(targets(record.steps.map(s => s.edit)))).contexts;
    return { operation: membershipOperation(record), current, nonAtomic: true as const };
  }
  private async check(s: Session, edits: MembershipEdit[], expected: MembershipSnapshot, bound: string, write: boolean) {
    const read = await s.observe(targets(edits)), contexts = [...read.contexts];
    const seen = new Set(contexts.flatMap(c => c.issues.map(e => e.issue.id))), missingIds = expected.endpoints.map(e => e.issue.issue.id).filter(id => !seen.has(id));
    for (let i = 0; i < missingIds.length; i += 20) contexts.push(...(await s.observe(missingIds.slice(i, i + 20))).contexts);
    if (read.binding !== bound || !isDeepStrictEqual(membershipSnapshot(contexts), expected)) throw membershipChanged();
    if (write) await s.writable(read.contexts, edits.every(e => e.operation === 'delete-project') ? 'delete-project' : 'attach');
    await s.fresh(); if (s.binding() !== bound) throw membershipChanged(); return read;
  }
  async apply(raw: unknown) {
    const v = membershipFields(raw, ['operationId', 'edits', 'expectedRevision', 'confirm', 'nonAtomic']), operationId = membershipUUID(v.operationId), edits = membershipEdits(v.edits);
    if (v.confirm !== true || v.nonAtomic !== true || typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision)) throw invalidMembershipInput();
    const s = await this.open(), origin = membershipHash(this.adapter.config.giteaUrl), actor = s.identity.user.id, digest = membershipHash([actor, this.id, this.projectId, origin, edits, v.expectedRevision]), existing = this.store.get(operationId);
    if (existing) {
      this.owns(existing, s); if (existing.digest !== digest) throw new PortalError(409, 'PROJECT_MEMBERSHIP_OPERATION_CONFLICT', '操作编号已绑定其它确认，请只读核对原操作。');
      return (await this.operation(operationId)).operation;
    }
    const initial = await this.prepare(s, edits); if (initial.preview.revision !== v.expectedRevision) throw membershipChanged();
    if (!initial.preview.willChange.some(Boolean)) throw new PortalError(422, 'PROJECT_MEMBERSHIP_NO_CHANGE', '所有选择均已处于明确目标状态，没有派发操作。');
    if (!this.store.start({ operationId, actor, repository: this.id, project: this.projectId, origin, digest, steps: edits.map(edit => ({ edit, status: 'not_dispatched' })) })) return (await this.operation(operationId)).operation;
    let expected = initial.state, inFlight: number | undefined, dispatched = false;
    try {
      for (const [i, edit] of edits.entries()) {
        this.audit('membership.step.started', this.id, actor, `${operationId}:${i}`);
        const current = await this.check(s, edits, expected, initial.binding, true), prediction = advanceMembership(expected, edit);
        if (prediction.willChange !== initial.preview.willChange[i]) throw membershipChanged();
        if (!prediction.willChange) { this.store.unchanged(operationId, i); continue; }
        const before = current.contexts.find(c => c.target_id === membershipTarget(edit))!;
        this.store.dispatch(operationId, i); inFlight = i; dispatched = true;
        this.audit('membership.step.dispatching', this.id, actor, `${operationId}:${i}`); if (s.binding() !== initial.binding) throw membershipChanged();
        const response = await this.adapter.request(s.root, s.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(nativeMutation(edit, before.revision)) }, 'bytes');
        const result = parseMembershipContext(response, { repositoryId: this.id, owner: before.owner, repository: before.repository, projectId: this.projectId, targetId: membershipTarget(edit) });
        expected = acceptMembershipResult(expected, prediction.state, result, edit);
        const after = await this.check(s, edits, expected, initial.binding, false);
        if (after.contexts.find(c => c.target_id === membershipTarget(edit))!.revision !== result.revision) throw membershipChanged();
        this.audit('membership.step.observed', this.id, actor, `${operationId}:${i}`); await this.check(s, edits, expected, initial.binding, false);
        this.store.verified(operationId, i); inFlight = undefined;
      }
      this.audit('membership.operation.observed', this.id, actor, operationId); await this.check(s, edits, expected, initial.binding, false); this.store.finish(operationId, 'completed');
      return membershipOperation(this.store.get(operationId)!);
    } catch (e) {
      try { if (inFlight !== undefined) this.store.unknown(operationId, inFlight); else this.store.finish(operationId, 'stopped'); } catch { throw unknown(); }
      if (dispatched) throw unknown(); throw e;
    }
  }
}
