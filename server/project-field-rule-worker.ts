import type { GiteaAdapter } from './gitea';
import type { ProjectCustomFields } from './project-custom-fields';
import type { ProjectEventStore } from './project-event-store';
import type { ProjectEventAccess } from './project-event-consumer';
import { projectAutomationFeatures, openProjectAutomationSession } from './project-automation';
import { metadataFlag } from './issue-metadata';
import type { ProjectFieldRulePolicy, ProjectFieldRuleReceipt } from '../shared/project-field-rules';
import type { ProjectAutomation } from './project-automation';
import { consumeProjectEventPage } from './project-event-consumer';
import type { EventStream } from './project-event-store';
import { observeProjectRuleEvent, type ProjectRuleEventObservation } from './project-field-rule-events';
import { projectCustomView } from './project-custom-view';
import { projectViewBudget, projectViewQuery } from './project-view';
import { attachProjectFields } from './project-field-projection';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import type { NativeMembershipContext } from '../shared/project-membership';
import { PortalError } from './domain';

export function projectFieldRuleFeatures(env: NodeJS.ProcessEnv) {
  const enabled = metadataFlag(env, 'WEB_PROJECTS_FIELD_RULES_ENABLED');
  if (enabled && ['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP'].some(k => env['WEB_PROJECTS_' + k + '_ENABLED'] !== 'true')) throw Error('WEB_PROJECTS_FIELD_RULES_ENABLED requires Projects read/view/logic/custom fields/membership');
  return { ...projectAutomationFeatures({ ...env, WEB_PROJECTS_AUTOMATION_ENABLED: 'false' }), enabled };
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
  private async drain(stream: EventStream) {
    for (let page = 0; page < 100; page++) { const next = await consumeProjectEventPage(this.adapter, this.repository, this.access, this.events); if (next.caughtUp) return this.events.history(stream, next.version); }
    throw new PortalError(413, 'PROJECT_FIELD_RULE_CATCHUP_LIMIT', '规则尚未完整追平，未派发部分历史或重新基线。');
  }
  private view(c: Awaited<ReturnType<ProjectFieldRuleWorker['session']>>['c']) { return projectCustomView(this.fields, false, true, this.features.multiSelect, this.features.iterations, this.features.recurring, this.features.formulas, this.features.required)(c, this.project, { ...projectViewQuery({}), includeUnassigned: true }); }
  async configure(revision: number, fieldRevision: number, rules: unknown, enabled: boolean): Promise<ProjectFieldRulePolicy> {
    if (!this.features.enabled) throw disabled(); if (typeof enabled !== 'boolean') throw changed();
    const { s, native, c, scope, stream } = await this.session(!enabled), old = this.fields.fieldRulePolicy(scope); this.binding(old, stream);
    if (!old && !enabled) throw changed();
    let tip = old ? { epoch: old.epoch, after: old.after } : undefined;
    if (enabled) {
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
    await this.view(c); const current = (await s.observe([0])).contexts[0]; if (!isDeepStrictEqual(current, native) || !current.projects_write) throw changed(); await c.refresh();
    return this.fields.acknowledgeFieldRule(scope, eventKey, fieldRevision, ruleRevision, current.revision);
  }
  async tick(): Promise<Awaited<ReturnType<ProjectAutomation['tick']>>> {
    if (!this.features.enabled) return { state: 'disabled' };
    const { s, native, c, scope, stream } = await this.session(true), policy = this.fields.fieldRulePolicy(scope); this.binding(policy, stream);
    if (!policy?.enabled) return { state: 'disabled' };
    if (native.repository_archived || native.project!.is_closed) throw changed();
    const pending = this.fields.pendingFieldRule(scope); if (pending) return { state: 'unknown', eventKey: pending.key };
    await this.drain(stream); const history = await this.drain(stream); if (policy.epoch !== history.checkpoint.epoch || policy.after > history.head.ordinal) throw changed();
    const row = history.events[policy.after]; if (!row) return { state: 'idle' };
    const observation = observeProjectRuleEvent(history, this.project, row.ordinal); currentMatches(observation.current, native);
    const view = await this.view(c), target = observation.target;
    if (typeof target !== 'string' && !view.cards.some(card => card.id === target.id && card.number === target.number && card.kind === target.kind)) throw changed();
    const final = await this.drain(stream); if (!isDeepStrictEqual(final.head, history.head)) throw changed();
    await s.writable([native], 'attach'); await c.refresh(true);
    if (!isDeepStrictEqual(this.events.history(stream, final.checkpoint.version).head, history.head)) throw changed();
    const result = this.fields.applyFieldRuleEvent(scope, policy, view.customFields!.revision, { key: row.event.key, ordinal: row.ordinal, nativeRevision: native.revision }, target, observation.triggers, state => { const candidate = structuredClone(view); attachProjectFields(candidate, state); projectViewBudget(candidate); });
    if (result.receipt.status === 'applied') {
      try {
        const after = await this.drain(stream); if (!isDeepStrictEqual(after.head, history.head)) throw changed();
        await s.writable([native], 'attach'); await c.refresh(true);
        if (!isDeepStrictEqual(this.events.history(stream, after.checkpoint.version).head, history.head)) throw changed();
        this.fields.finishFieldRule(scope, result.receipt, true);
      } catch { this.fields.finishFieldRule(scope, result.receipt, false); return { state: 'unknown', eventKey: row.event.key }; }
    }
    return { state: 'processed', eventKey: row.event.key, effect: result.receipt.status === 'applied' ? 'verified' : result.receipt.status };
  }
}
