import { setTimeout as delay } from 'node:timers/promises';
import { PortalError } from './domain';
import type { GiteaAdapter } from './gitea';
import type { ProjectCustomFields } from './project-custom-fields';
import type { ProjectEventStore } from './project-event-store';
import { consumeProjectEventPage, projectEventStream, type ProjectEventAccess } from './project-event-consumer';
import { storedProjectEvent, type MemberFact } from './project-event-contract';
import { openMembershipSession } from './project-membership-reliable';
import { MetadataContext } from './issue-metadata';
import { projectFieldScope, projectCustomView } from './project-custom-view';
import { projectViewBudget, projectViewQuery } from './project-view';
import { attachProjectFields } from './project-field-projection';
import { automaticProjectFieldPatch } from './project-automation-fields';
import { metadataFlag, metadataUsers } from './issue-metadata';
import { parseProjectAssigneeResult, projectAssignee, projectAssigneeObservation, type ProjectAssignee, type ProjectAssigneeIntent, type ProjectAssigneeObservation, type ProjectAssigneeProof } from './project-assignee-contract';
import type { NativeMembershipContext } from '../shared/project-membership';
export function projectAutomationFeatures(env: NodeJS.ProcessEnv) {
  const enabled = metadataFlag(env, 'WEB_PROJECTS_AUTOMATION_ENABLED');
  if (enabled && ['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP'].some(key => env['WEB_PROJECTS_' + key + '_ENABLED'] !== 'true')) throw Error('WEB_PROJECTS_AUTOMATION_ENABLED requires Projects read/view/logic/custom fields/membership');
  return { enabled, defaults: metadataFlag(env, 'WEB_PROJECTS_DEFAULTS_ENABLED'), multiSelect: metadataFlag(env, 'WEB_PROJECTS_MULTI_SELECT_ENABLED'), iterations: metadataFlag(env, 'WEB_PROJECTS_ITERATIONS_ENABLED'), recurring: metadataFlag(env, 'WEB_PROJECTS_RECURRING_ENABLED'), formulas: metadataFlag(env, 'WEB_PROJECTS_FORMULAS_ENABLED'), required: metadataFlag(env, 'WEB_PROJECTS_REQUIRED_ENABLED') };
}

export async function openProjectAutomationSession(adapter: GiteaAdapter, repository: number, project: number, access: ProjectEventAccess, disabling = false) {
    const s = await openMembershipSession(adapter, repository, project, access), native = (await s.observe([0])).contexts[0];
    if (!native.projects_write || !native.exists || !disabling && (native.repository_archived || native.project!.is_closed)) throw new PortalError(409, 'PROJECT_AUTOMATION_NOT_WRITABLE', '自动规则需要当前开放项目及Projects写权限。');
    const guardedAccess: ProjectEventAccess = async id => { await s.fresh(); const current = await access(id); if (!current.repo.permissions.write || !disabling && current.repo.archived) throw new PortalError(403, 'PROJECT_AUTOMATION_NOT_WRITABLE', '自动字段规则需要当前字段写入权限。'); return current; };
    const c = await MetadataContext.open(adapter, repository, guardedAccess, () => {}, !disabling), scope = await projectFieldScope(c, project), current = await s.fresh();
    return { s, native, c, scope, stream: projectEventStream(adapter.config.giteaUrl, current, s.identity.user.id) };
  }

export class ProjectAutomation {
  constructor(private adapter: GiteaAdapter, private events: ProjectEventStore, private fields: ProjectCustomFields, private repository: number, private project: number, private access: ProjectEventAccess, private features: ReturnType<typeof projectAutomationFeatures>) { this.features = Object.freeze({ ...features }); }
  private session(disabling = false) { return openProjectAutomationSession(this.adapter, this.repository, this.project, this.access, disabling); }
  async configure(revision: number, defaults: boolean, iterations: string[], enabled: boolean, assignee?: ProjectAssignee, expectedFieldRevision?: number) {
    if (!this.features.enabled || enabled && defaults && !this.features.defaults) throw new PortalError(503, 'PROJECT_AUTOMATION_DISABLED', '当前环境未开放此自动规则。');
    const { s, native, c, scope, stream } = await this.session(!enabled), old = this.fields.automation(scope);
    if (enabled) {
      let page = await consumeProjectEventPage(this.adapter, this.repository, this.access, this.events);
      for (let pages = 1; !old && !page.caughtUp && pages < 100; pages++) page = await consumeProjectEventPage(this.adapter, this.repository, this.access, this.events);
      if (!old && !page.caughtUp) throw new PortalError(413, 'PROJECT_AUTOMATION_ACTIVATION_LIMIT', '首次启用尚未完整追平，不建立规则；可继续当前只读消费位置。');
      await s.writable([native], 'attach');
    }
    const tip = old ? { epoch: old.epoch, after: old.after } : this.events.tip(stream);
    for (const id of enabled ? iterations : []) { const field = this.fields.get(scope).fields.find(f => f.id === id); if (!field || field.type === 'iteration' && !this.features.iterations || field.type === 'recurring_iteration' && !this.features.recurring) throw new PortalError(503, 'PROJECT_AUTOMATION_DISABLED', '当前环境未开放此迭代规则。'); }
    if (assignee !== undefined) { assignee = projectAssignee(assignee); if (enabled && !metadataUsers(await c.read('/assignees'), 500).some(user => user.id === assignee!.id && user.login === assignee!.login)) throw new PortalError(422, 'PROJECT_AUTOMATION_ASSIGNEE_UNAVAILABLE', '当前目标不可分配。'); }
    await c.refresh(enabled);
    return this.fields.configureAutomation(scope, revision, expectedFieldRevision ?? this.fields.revision(scope), { ...tip, actor: s.identity.user.id, stream: stream.id, defaults, iterations, enabled, ...(assignee ? { assignee } : {}) });
  }
  async status() {
    const { scope, s, stream } = await this.session(true), policy = this.fields.automation(scope);
    if (policy && (policy.actor !== s.identity.user.id || policy.stream !== stream.id)) throw new PortalError(409, 'PROJECT_AUTOMATION_BINDING_CHANGED', '自动规则身份不匹配。');
    return { policy, pending: this.fields.pendingAutomation(scope), currentFieldRevision: this.fields.revision(scope) };
  }
  async acknowledge(eventKey: string, fieldRevision: number, ruleRevision: number, confirm: boolean) {
    if (!this.features.enabled || confirm !== true) throw new PortalError(400, 'PROJECT_AUTOMATION_CONFIRM_REQUIRED', '确认只读核对当前状态，不重放原效果。');
    const { scope, native, s, c, stream } = await this.session(), policy = this.fields.automation(scope);
    if (!policy || policy.actor !== s.identity.user.id || policy.stream !== stream.id) throw new PortalError(409, 'PROJECT_AUTOMATION_BINDING_CHANGED', '自动规则身份不匹配。');
    await projectCustomView(this.fields, false, true, this.features.multiSelect, this.features.iterations, this.features.recurring, this.features.formulas, this.features.required)(c, this.project, { ...projectViewQuery({}), includeUnassigned: true });
    const pending = this.fields.pendingAutomation(scope); let context = native, assignment: ProjectAssigneeObservation | undefined;
    if (pending?.assignment) {
      context = (await s.observe([pending.assignment.target_id])).contexts[0];
      assignment = projectAssigneeObservation(await c.read('/issues/' + pending.assignment.number), pending.assignment, context);
    }
    await s.writable([context], 'attach'); await c.refresh(true);
    return this.fields.acknowledgeAutomation(scope, eventKey, fieldRevision, ruleRevision, context.revision, assignment);
  }
  async tick() {
    if (!this.features.enabled) return { state: 'disabled' as const };
    const { s, native, c, scope, stream } = await this.session(), rule = this.fields.automation(scope);
    if (!rule?.enabled) return { state: 'disabled' as const };
    if (rule.defaults && !this.features.defaults) throw new PortalError(503, 'PROJECT_AUTOMATION_DISABLED', '当前环境未开放默认补缺。');
    if (rule.actor !== s.identity.user.id || rule.stream !== stream.id) throw new PortalError(409, 'PROJECT_AUTOMATION_BINDING_CHANGED', '自动规则执行身份或来源不匹配。');
    const pending = this.fields.pendingAutomation(scope); if (pending) return { state: 'unknown' as const, eventKey: pending.key };
    await consumeProjectEventPage(this.adapter, this.repository, this.access, this.events);
    const row = this.events.next(stream, rule.epoch, rule.after); if (!row) return { state: 'idle' as const };
    const event = storedProjectEvent(row.payload, this.repository); if (event.key !== row.key) throw new PortalError(409, 'PROJECT_AUTOMATION_EVENT_CHANGED', '持久事件身份不一致。');
    let target: 'ignored' | 'stale' | { id: number; number: number; kind: 'issue' | 'pull' } = 'ignored';
    if (event.kind === 'membership.created' && event.project_id === this.project) {
      const fact = event.after as MemberFact, member = native.members.find(m => m.id === fact.id && m.issue_id === fact.issue_id), issue = native.issues.find(i => i.issue.id === fact.issue_id)?.issue;
      target = !member ? 'stale' : issue && issue.number === fact.issue_index && (issue.kind === 'pull') === fact.is_pull ? { id: issue.id, number: issue.number, kind: issue.kind } : 'stale';
    }
    const view = await projectCustomView(this.fields, false, true, this.features.multiSelect, this.features.iterations, this.features.recurring, this.features.formulas, this.features.required)(c, this.project, { ...projectViewQuery({}), includeUnassigned: true });
    if (typeof target !== 'string' && !view.cards.some(card => card.id === target.id && card.number === target.number && card.kind === target.kind)) throw new PortalError(409, 'PROJECT_AUTOMATION_MEMBER_CHANGED', '成员观察已变化。');
    let assignment: ProjectAssigneeIntent | undefined, assignmentContext: NativeMembershipContext | undefined;
    if (rule.assignee && typeof target !== 'string') {
      const assignee = projectAssignee(rule.assignee);
      if (!metadataUsers(await c.read('/assignees'), 500).some(u => u.id === assignee.id && u.login === assignee.login)) throw new PortalError(422, 'PROJECT_AUTOMATION_ASSIGNEE_UNAVAILABLE', '当前目标不可分配。');
      assignmentContext = (await s.observe([target.id])).contexts[0];
      const member = assignmentContext.members.find(m => m.issue_id === target.id);
      if (!member || member.id !== (event.after as MemberFact).id) throw new PortalError(409, 'PROJECT_AUTOMATION_MEMBER_CHANGED', '原始触发成员已变化。');
      assignment = { expected_revision: assignmentContext.revision, member_id: member.id, target_id: target.id, assignee_id: assignee.id, assignee_login: assignee.login, number: target.number, kind: target.kind };
    }
    await s.writable([native], 'attach'); await c.refresh(true);
    const selected = target, result = this.fields.applyAutomationEvent(scope, rule, view.customFields!.revision, { ...row, nativeRevision: native.revision, ...(assignment ? { assignment } : {}) }, target, state => typeof selected === 'string' ? {} : automaticProjectFieldPatch(state, selected, rule.defaults, rule.iterations, event.observed_unix), state => { const candidate = structuredClone(view); attachProjectFields(candidate, state); projectViewBudget(candidate); });
    if (result.receipt.status === 'applied') {
      let proof: ProjectAssigneeProof | undefined;
      try {
        if (assignment && assignmentContext) {
          await s.writable([assignmentContext], 'attach'); await c.refresh(true);
          if (JSON.stringify(this.fields.automation(scope)) !== JSON.stringify({ ...rule, after: row.ordinal }) || this.fields.revision(scope) !== result.receipt.fieldRevision) throw new PortalError(409, 'PROJECT_AUTOMATION_POLICY_CHANGED', '派发意图建立后配置或字段已变化。');
          const { number, kind, ...request } = assignment, repo = await s.fresh();
          const response = await this.adapter.request(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/projects/${this.project}/assignee/reliable`, s.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) }, 'bytes');
          const value = parseProjectAssigneeResult(response, assignmentContext, assignment);
          proof = { applied: value.applied, assigneeIds: value.assignee_ids, nativeRevision: value.membership.revision };
          await s.writable([value.membership], 'attach');
          const current = projectAssigneeObservation(await c.read('/issues/' + number), assignment, value.membership);
          if (JSON.stringify(current.assigneeIds) !== JSON.stringify(value.assignee_ids)) throw new PortalError(409, 'PROJECT_AUTOMATION_ASSIGNMENT_CHANGED', '原生分配后的当前观察已变化。');
          await s.writable([value.membership], 'attach');
        } else await s.writable([native], 'attach');
        await c.refresh(true); this.fields.finishAutomation(scope, result.receipt, true, proof);
      }
      catch { this.fields.finishAutomation(scope, result.receipt, false, proof); return { state: 'unknown' as const, eventKey: event.key }; }
    }
    return { state: 'processed' as const, eventKey: event.key, effect: result.receipt.status === 'applied' ? 'verified' : result.receipt.status };
  }
}
export async function runProjectAutomation(worker: Pick<ProjectAutomation, 'tick'>, signal: AbortSignal, report: (result: Awaited<ReturnType<ProjectAutomation['tick']>> | { state: 'failed' }) => void, interval = 1000) {
  if (!Number.isSafeInteger(interval) || interval < 100 || interval > 60000) throw Error('Invalid automation polling interval');
  while (!signal.aborted) {
    try { report(await worker.tick()); } catch { report({ state: 'failed' }); }
    try { await delay(interval, undefined, { signal }); } catch { if (!signal.aborted) throw Error('Automation polling interrupted'); }
  }
}
