import type { GiteaAdapter } from './gitea';
import type { ProjectCustomFields } from './project-custom-fields';
import type { ProjectEventStore } from './project-event-store';
import type { ProjectEventAccess } from './project-event-consumer';
import { projectAutomationFeatures, openProjectAutomationSession } from './project-automation';
import { metadataFlag, metadataUsers } from './issue-metadata';
import type { ProjectFieldRulePolicy, ProjectFieldRuleReceipt } from '../shared/project-field-rules';
import type { ProjectAutomation } from './project-automation';
import { consumeProjectEventPage } from './project-event-consumer';
import type { EventStream } from './project-event-store';
import { observeProjectRuleEvent, observeProjectRuleCurrent, type ProjectRuleEventObservation } from './project-field-rule-events';
import { projectCustomView } from './project-custom-view';
import { projectViewBudget, projectViewQuery } from './project-view';
import { attachProjectFields } from './project-field-projection';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import type { NativeMembershipContext } from '../shared/project-membership';
import { PortalError } from './domain';
import { automaticProjectRulePatch, projectFieldRules } from './project-field-rules';
import { parseProjectAssigneeResult, projectAssignee, projectAssigneeObservation, type ProjectAssigneeIntent, type ProjectAssigneeProof, type ProjectAssigneeObservation } from './project-assignee-contract';
import { proveProjectRuleAssignmentHistory } from './project-rule-native-history';
import type { ProjectAssignee } from '../shared/project-automation';
import type { ProjectRuleHandoff } from '../shared/project-rule-handoff';

export function projectFieldRuleFeatures(env: NodeJS.ProcessEnv) {
  const enabled = metadataFlag(env, 'WEB_PROJECTS_FIELD_RULES_ENABLED');
  const nativeActions = metadataFlag(env, 'WEB_PROJECTS_FIELD_RULE_NATIVE_ACTIONS_ENABLED');
  const handoff = metadataFlag(env, 'WEB_PROJECTS_FIELD_RULE_HANDOFF_ENABLED');
  if (handoff && !enabled) throw Error('WEB_PROJECTS_FIELD_RULE_HANDOFF_ENABLED requires FIELD_RULES');
  if (nativeActions && !enabled) throw Error('WEB_PROJECTS_FIELD_RULE_NATIVE_ACTIONS_ENABLED requires FIELD_RULES');
  if (enabled && ['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP'].some(k => env['WEB_PROJECTS_' + k + '_ENABLED'] !== 'true')) throw Error('WEB_PROJECTS_FIELD_RULES_ENABLED requires Projects read/view/logic/custom fields/membership');
  return { ...projectAutomationFeatures({ ...env, WEB_PROJECTS_AUTOMATION_ENABLED: 'false' }), enabled, nativeActions, handoff };
}
const changed = () => new PortalError(409, 'PROJECT_FIELD_RULE_OBSERVATION_CHANGED', '字段规则的原生事实、成员、执行身份或消费位置已变化；不会派发旧效果。');
const disabled = () => new PortalError(503, 'PROJECT_FIELD_RULES_DISABLED', '当前环境未开放通用事件字段规则。');
function currentMatches(current: ProjectRuleEventObservation['current'], native: NativeMembershipContext) {
  const p = current.project, n = native.project;
  if (!p || !n || !native.exists || !isDeepStrictEqual([p.id, p.repo_id, p.title, p.description_sha256, p.creator_id, p.is_closed, p.template_type, p.card_type], [n.id, n.repository_id, n.title, createHash('sha256').update(n.description).digest('hex'), n.creator_id, n.is_closed, n.template_type, n.card_type]) || !isDeepStrictEqual(current.members.map(m => [m.id, m.issue_id, m.project_id, m.column_id, m.sorting, m.unassigned]), native.members.map(m => [m.id, m.issue_id, m.project_id, m.stored_column_id, m.sorting, m.unassigned])) || !isDeepStrictEqual(current.issues.map(i => [i.id, i.index, i.is_pull, i.is_closed]), native.issues.map(i => [i.issue.id, i.issue.number, i.issue.kind === 'pull', i.issue.state === 'closed']))) throw changed();
}
export class ProjectFieldRuleWorker {
  constructor(private adapter: GiteaAdapter, private events: ProjectEventStore, private fields: ProjectCustomFields, private repository: number, private project: number, private access: ProjectEventAccess, private features: ReturnType<typeof projectFieldRuleFeatures>) { this.features = Object.freeze({ ...features }); }
  private session(disabling = false) { return openProjectAutomationSession(this.adapter, this.repository, this.project, this.access, disabling); }
  private binding(policy: ProjectFieldRulePolicy | undefined, stream: EventStream) { if (policy && (policy.actor !== stream.actor || policy.stream !== stream.id)) throw changed(); }
  private nativeRules(rules: ProjectFieldRulePolicy['rules']) { if (!this.features.nativeActions && rules.some(r => r.assignee)) throw new PortalError(503, 'PROJECT_FIELD_RULE_NATIVE_ACTIONS_DISABLED', '当前环境未开放通用规则的原生条件分配；不会静默跳过。'); }
  private async drain(stream: EventStream) {
    for (let page = 0; page < 100; page++) { const next = await consumeProjectEventPage(this.adapter, this.repository, this.access, this.events); if (next.caughtUp) return this.events.history(stream, next.version); }
    throw new PortalError(413, 'PROJECT_FIELD_RULE_CATCHUP_LIMIT', '规则尚未完整追平，未派发部分历史或重新基线。');
  }
  private view(c: Awaited<ReturnType<ProjectFieldRuleWorker['session']>>['c']) { return projectCustomView(this.fields, false, true, this.features.multiSelect, this.features.iterations, this.features.recurring, this.features.formulas, this.features.required)(c, this.project, { ...projectViewQuery({}), includeUnassigned: true }); }
  private handoffEnabled() { if (!this.features.enabled || !this.features.handoff) throw new PortalError(503, 'PROJECT_RULE_HANDOFF_DISABLED', '当前环境未开放规则执行身份双确认交接。'); }
  private handoffConfirm(confirm: boolean) { if (confirm !== true) throw new PortalError(400, 'PROJECT_RULE_HANDOFF_CONFIRM_REQUIRED', '必须明确确认本次交接操作；接受时需另行确认跳过旧积压。'); }
  private async handoffObservation(session: Awaited<ReturnType<ProjectFieldRuleWorker['session']>>) {
    const current = (await session.s.observe([0])).contexts[0]; if (!isDeepStrictEqual(current, session.native) || !current.projects_write) throw changed(); await session.c.refresh(); return current;
  }
  async handoffStatus(id: string): Promise<{ handoff: ProjectRuleHandoff; currentFieldRevision: number }> {
    this.handoffEnabled(); const session = await this.session(true), handoff = this.fields.fieldRuleHandoff(session.scope, id), actor = projectAssignee({ id: session.s.identity.user.id, login: session.s.identity.user.login });
    if (!handoff || ![handoff.from, handoff.to].some(a => isDeepStrictEqual(a, actor))) throw changed();
    await this.handoffObservation(session); if (!isDeepStrictEqual(this.fields.fieldRuleHandoff(session.scope, id), handoff)) throw changed(); return { handoff, currentFieldRevision: this.fields.revision(session.scope) };
  }
  async offerHandoff(revision: number, fieldRevision: number, to: ProjectAssignee, confirm: boolean): Promise<ProjectRuleHandoff> {
    this.handoffEnabled(); this.handoffConfirm(confirm); to = projectAssignee(to);
    const session = await this.session(), { s, scope, stream } = session, policy = this.fields.fieldRulePolicy(scope); this.binding(policy, stream);
    const response = await this.adapter.request<any>('/api/v1/users/' + encodeURIComponent(to.login), s.identity);
    if (response.status !== 200 || response.data?.id !== to.id || response.data?.login !== to.login) throw changed();
    const native = await this.handoffObservation(session); await session.c.refresh(true);
    return this.fields.offerFieldRuleHandoff(scope, revision, fieldRevision, { id: s.identity.user.id, login: s.identity.user.login }, to, native.revision);
  }
  async cancelHandoff(id: string, revision: number, fieldRevision: number, confirm: boolean): Promise<ProjectRuleHandoff> {
    this.handoffEnabled(); this.handoffConfirm(confirm); const session = await this.session(true), { s, scope, stream } = session; this.binding(this.fields.fieldRulePolicy(scope), stream);
    const native = await this.handoffObservation(session);
    return this.fields.cancelFieldRuleHandoff(scope, id, revision, fieldRevision, { id: s.identity.user.id, login: s.identity.user.login }, native.revision);
  }
  async acceptHandoff(id: string, revision: number, fieldRevision: number, confirm: boolean, skipBacklog: boolean): Promise<ProjectRuleHandoff> {
    this.handoffEnabled(); this.handoffConfirm(confirm); this.handoffConfirm(skipBacklog);
    const session = await this.session(), { s, c, scope, stream, native } = session, handoff = this.fields.fieldRuleHandoff(scope, id), actor = projectAssignee({ id: s.identity.user.id, login: s.identity.user.login });
    if (!handoff || handoff.status !== 'offered' || handoff.revision !== revision || !isDeepStrictEqual(handoff.to, actor) || !isDeepStrictEqual(this.fields.fieldRulePolicy(scope), handoff.sourcePolicy) || this.fields.revision(scope) !== fieldRevision) throw changed();
    this.nativeRules(projectFieldRules(handoff.sourcePolicy.rules, this.fields.get(scope)));
    await this.drain(stream); const history = await this.drain(stream); if (handoff.sourcePolicy.epoch !== history.checkpoint.epoch) throw changed(); currentMatches(observeProjectRuleCurrent(history, this.project), native);
    await this.view(c); const final = await this.drain(stream); if (!isDeepStrictEqual(final.head, history.head)) throw changed();
    await s.writable([native], 'attach'); await c.refresh(true);
    if (!isDeepStrictEqual(this.events.history(stream, final.checkpoint.version).head, history.head)) throw changed();
    return this.fields.acceptFieldRuleHandoff(scope, id, revision, fieldRevision, actor, { stream: stream.id, epoch: history.checkpoint.epoch, after: history.head.ordinal, nativeRevision: native.revision });
  }
  async configure(revision: number, fieldRevision: number, rules: unknown, enabled: boolean): Promise<ProjectFieldRulePolicy> {
    if (!this.features.enabled) throw disabled(); if (typeof enabled !== 'boolean') throw changed();
    const { s, native, c, scope, stream } = await this.session(!enabled), old = this.fields.fieldRulePolicy(scope); this.binding(old, stream);
    if (!old && !enabled) throw changed();
    let tip = old ? { epoch: old.epoch, after: old.after } : undefined;
    if (enabled) {
      rules = projectFieldRules(rules, this.fields.get(scope)); this.nativeRules(rules as ProjectFieldRulePolicy['rules']);
      await this.drain(stream); const history = await this.drain(stream); if (old && old.epoch !== history.checkpoint.epoch) throw changed();
      tip ??= { epoch: history.checkpoint.epoch, after: history.head.ordinal }; await this.view(c); await s.writable([native], 'attach');
    }
    await c.refresh(enabled);
    return this.fields.configureFieldRules(scope, revision, fieldRevision, { ...tip!, actor: s.identity.user.id, stream: stream.id, rules: rules as ProjectFieldRulePolicy['rules'], enabled });
  }
  async status() {
    const { scope, stream, c } = await this.session(true), policy = this.fields.fieldRulePolicy(scope); this.binding(policy, stream); await c.refresh();
    return { policy, pending: this.fields.pendingFieldRule(scope), currentFieldRevision: this.fields.revision(scope) };
  }
  async acknowledge(eventKey: string, fieldRevision: number, ruleRevision: number, confirm: boolean): Promise<ProjectFieldRuleReceipt> {
    if (!this.features.enabled) throw disabled(); if (confirm !== true) throw new PortalError(400, 'PROJECT_FIELD_RULE_CONFIRM_REQUIRED', '确认只读核对当前状态，不重放原效果。');
    const { s, native, c, scope, stream } = await this.session(true), policy = this.fields.fieldRulePolicy(scope); this.binding(policy, stream); if (!policy) throw changed();
    await this.view(c); const pending = this.fields.pendingFieldRule(scope); let context = native, assignment: ProjectAssigneeObservation | undefined;
    if (pending?.assignment) {
      context = (await s.observe([pending.assignment.target_id])).contexts[0];
      assignment = projectAssigneeObservation(await c.read('/issues/' + pending.assignment.number), pending.assignment, context);
    }
    const current = (await s.observe([context.target_id])).contexts[0]; if (!isDeepStrictEqual(current, context) || !current.projects_write) throw changed(); await c.refresh();
    return this.fields.acknowledgeFieldRule(scope, eventKey, fieldRevision, ruleRevision, current.revision, assignment);
  }
  async tick(): Promise<Awaited<ReturnType<ProjectAutomation['tick']>>> {
    if (!this.features.enabled) return { state: 'disabled' };
    const { s, native, c, scope, stream } = await this.session(true), policy = this.fields.fieldRulePolicy(scope); this.binding(policy, stream);
    if (!policy?.enabled) return { state: 'disabled' };
    if (native.repository_archived || native.project!.is_closed) throw changed();
    const pending = this.fields.pendingFieldRule(scope); if (pending) return { state: 'unknown', eventKey: pending.key };
    this.nativeRules(policy.rules);
    await this.drain(stream); const history = await this.drain(stream); if (policy.epoch !== history.checkpoint.epoch || policy.after > history.head.ordinal) throw changed();
    const row = history.events[policy.after]; if (!row) return { state: 'idle' };
    const observation = observeProjectRuleEvent(history, this.project, row.ordinal); currentMatches(observation.current, native);
    const view = await this.view(c), target = observation.target;
    if (typeof target !== 'string' && !view.cards.some(card => card.id === target.id && card.number === target.number && card.kind === target.kind)) throw changed();
    let assignment: ProjectAssigneeIntent | undefined, assignmentContext: NativeMembershipContext | undefined;
    const assignee = typeof target !== 'string' && observation.triggers.length ? automaticProjectRulePatch(this.fields.get(scope), target, policy.rules, observation.triggers).assignee : undefined;
    if (assignee && typeof target !== 'string') {
      if (!metadataUsers(await c.read('/assignees'), 500).some(u => u.id === assignee.id && u.login === assignee.login)) throw new PortalError(422, 'PROJECT_AUTOMATION_ASSIGNEE_UNAVAILABLE', '当前目标不可分配。');
      assignmentContext = (await s.observe([target.id])).contexts[0]; currentMatches(observation.current, assignmentContext);
      const member = assignmentContext.members.find(m => m.issue_id === target.id), issue = assignmentContext.issues.find(i => i.issue.id === target.id)?.issue;
      if (!member || !issue || issue.number !== target.number || issue.kind !== target.kind) throw changed();
      assignment = { expected_revision: assignmentContext.revision, member_id: member.id, target_id: target.id, assignee_id: assignee.id, assignee_login: assignee.login, number: target.number, kind: target.kind };
    }
    const final = await this.drain(stream); if (!isDeepStrictEqual(final.head, history.head)) throw changed();
    await s.writable([assignmentContext ?? native], 'attach'); await c.refresh(true);
    if (!isDeepStrictEqual(this.events.history(stream, final.checkpoint.version).head, history.head)) throw changed();
    const result = this.fields.applyFieldRuleEvent(scope, policy, view.customFields!.revision, { key: row.event.key, ordinal: row.ordinal, nativeRevision: native.revision, ...(assignment ? { assignment } : {}) }, target, observation.triggers, state => { const candidate = structuredClone(view); attachProjectFields(candidate, state); projectViewBudget(candidate); });
    if (result.receipt.status === 'applied') {
      let proof: ProjectAssigneeProof | undefined;
      try {
        let context = native;
        if (assignment && assignmentContext) {
          const ready = await this.drain(stream); if (!isDeepStrictEqual(ready.head, history.head)) throw changed();
          await s.writable([assignmentContext], 'attach'); await c.refresh(true); const repo = await s.fresh();
          if (!isDeepStrictEqual(this.fields.fieldRulePolicy(scope), { ...policy, after: row.ordinal }) || this.fields.revision(scope) !== result.receipt.fieldRevision || !isDeepStrictEqual(this.fields.pendingFieldRule(scope), result.receipt) || !isDeepStrictEqual(this.events.history(stream, ready.checkpoint.version).head, history.head)) throw changed();
          const { number, kind, ...request } = assignment;
          const response = await this.adapter.request(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/projects/${this.project}/assignee/reliable`, s.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) }, 'bytes');
          const value = parseProjectAssigneeResult(response, assignmentContext, assignment); context = value.membership;
          proof = { applied: value.applied, assigneeIds: value.assignee_ids, nativeRevision: context.revision };
          await s.writable([context], 'attach');
          const current = projectAssigneeObservation(await c.read('/issues/' + number), assignment, context);
          if (!current.memberPresent || !isDeepStrictEqual(current.assigneeIds, proof.assigneeIds)) throw changed();
        }
        const after = await this.drain(stream);
        if (assignment && proof) {
          proveProjectRuleAssignmentHistory(history, after, observation.current.issues.find(i => i.id === assignment.target_id), assignment, proof);
          currentMatches(observeProjectRuleEvent(after, this.project, row.ordinal).current, context);
        } else if (!isDeepStrictEqual(after.head, history.head)) throw changed();
        await s.writable([context], 'attach'); await c.refresh(true);
        if (!isDeepStrictEqual(this.events.history(stream, after.checkpoint.version).head, after.head)) throw changed();
        this.fields.finishFieldRule(scope, result.receipt, true, proof);
      } catch { this.fields.finishFieldRule(scope, result.receipt, false, proof); return { state: 'unknown', eventKey: row.event.key }; }
    }
    return { state: 'processed', eventKey: row.event.key, effect: result.receipt.status === 'applied' ? 'verified' : result.receipt.status };
  }
}
