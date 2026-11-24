import type { GiteaAdapter } from './gitea';
import type { ProjectCustomFields } from './project-custom-fields';
import { consumeProjectEventPage, type ProjectEventAccess } from './project-event-consumer';
import type { ProjectAutomationRecovery, ProjectAutomationRecoveryReview, ProjectAutomationRecoveryResolution, ProjectAutomationRecoveryAcceptance } from '../shared/project-automation-recovery';
import type { ProjectEventStore, EventStream } from './project-event-store';
import { observeProjectRuleCurrent } from './project-field-rule-events';
import { projectRuleCurrentMatches } from './project-rule-current';
import { projectFieldRules } from './project-field-rules';
import type { ProjectAssignee } from '../shared/project-automation';
import { PortalError } from './domain';
import { metadataFlag, metadataUsers } from './issue-metadata';
import { openProjectAutomationSession } from './project-automation';
import { projectAssignee, projectAssigneeObservation } from './project-assignee-contract';
import { projectCustomView } from './project-custom-view';
import { projectViewQuery } from './project-view';
import { projectFieldId } from './project-custom-fields';
import { isDeepStrictEqual } from 'node:util';

export function projectAutomationRecoveryFeatures(env: NodeJS.ProcessEnv) {
  const enabled = metadataFlag(env, 'WEB_PROJECTS_AUTOMATION_RECOVERY_ENABLED');
  if (enabled && ['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP'].some(k => env['WEB_PROJECTS_' + k + '_ENABLED'] !== 'true')) throw Error('AUTOMATION_RECOVERY requires Projects read/view/logic/custom fields/membership');
  return { enabled, defaults: metadataFlag(env, 'WEB_PROJECTS_DEFAULTS_ENABLED'), nativeActions: metadataFlag(env, 'WEB_PROJECTS_FIELD_RULE_NATIVE_ACTIONS_ENABLED'), multiSelect: metadataFlag(env, 'WEB_PROJECTS_MULTI_SELECT_ENABLED'), iterations: metadataFlag(env, 'WEB_PROJECTS_ITERATIONS_ENABLED'), recurring: metadataFlag(env, 'WEB_PROJECTS_RECURRING_ENABLED'), formulas: metadataFlag(env, 'WEB_PROJECTS_FORMULAS_ENABLED'), required: metadataFlag(env, 'WEB_PROJECTS_REQUIRED_ENABLED') };
}
const changed = () => new PortalError(409, 'PROJECT_AUTOMATION_RECOVERY_CHANGED', '恢复身份、当前事实、权限或版本已变化；不会保存旧观察。');
const adminRequired = () => new PortalError(403, 'PROJECT_AUTOMATION_RECOVERY_ADMIN_REQUIRED', '恢复操作必须由明确的当前仓库管理员执行。');
export class ProjectAutomationRecoveryWorker {
  constructor(private adapter: GiteaAdapter, private fields: ProjectCustomFields, private repository: number, private project: number, private access: ProjectEventAccess, private features: ReturnType<typeof projectAutomationRecoveryFeatures>, private events?: ProjectEventStore) { this.features = Object.freeze({ ...features }); }
  private async session(admin = true, disabling = true) {
    if (!this.features.enabled) throw new PortalError(503, 'PROJECT_AUTOMATION_RECOVERY_DISABLED', '当前环境未开放显式管理员恢复。');
    const access: ProjectEventAccess = async id => { const current = await this.access(id); if (admin && !current.repo.permissions.admin) throw adminRequired(); return current; };
    return openProjectAutomationSession(this.adapter, this.repository, this.project, access, disabling);
  }
  private confirm(confirm: boolean) { if (confirm !== true) throw new PortalError(400, 'PROJECT_AUTOMATION_RECOVERY_CONFIRM_REQUIRED', '必须明确确认本次恢复操作；不会重放旧效果。'); }
  private async current(session: Awaited<ReturnType<ProjectAutomationRecoveryWorker['session']>>, contexts = [session.native]) {
    const final = (await session.s.observe(contexts.map(c => c.target_id))).contexts;
    if (!isDeepStrictEqual(final, contexts) || final.some(c => !c.projects_write)) throw changed();
    await session.c.refresh(); session.s.binding();
  }
  private async committed<T extends ProjectAutomationRecovery | ProjectAutomationRecoveryReview | ProjectAutomationRecoveryResolution | ProjectAutomationRecoveryAcceptance>(save: () => T, fieldRevision: number, postcheck?: () => Promise<void>): Promise<T> {
    let saved: T | undefined;
    try {
      saved = save(); const after = await this.status('recoveryId' in saved ? saved.recoveryId : saved.id), review = 'recoveryId' in saved, resolution = 'reviewId' in saved, acceptance = 'targetPolicies' in saved;
      if (after.currentFieldRevision !== fieldRevision || !isDeepStrictEqual(acceptance ? after.latestAcceptance : resolution ? after.latestResolution : review ? after.latestReview : after.recovery, saved) || 'recoveryId' in saved && (after.recovery.status !== (acceptance ? 'accepted' : 'prepared') || after.recovery.revision !== saved.recoveryRevision + (acceptance ? 1 : 0)) || 'reviewId' in saved && after.latestReview?.id !== saved.reviewId || 'targetPolicies' in saved && (after.recovery.resolution?.acceptanceId !== saved.id || after.latestResolution?.id !== saved.resolutionId)) throw changed();
      if (postcheck) await postcheck(); return saved;
    } catch (error) {
      if (saved) throw new PortalError(409, 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN', '恢复操作可能已保存，请恢复当前授权后读取状态核对；不会假回滚或自动重试。');
      if (error instanceof Error && ['project automation recovery changed', 'project automation recovery review changed', 'project automation recovery resolution changed', 'project automation recovery acceptance changed'].includes(error.message)) throw changed(); throw error;
    }
  }
  async status(id: string): Promise<{ recovery: ProjectAutomationRecovery; currentFieldRevision: number; latestReview?: ProjectAutomationRecoveryReview; latestResolution?: ProjectAutomationRecoveryResolution; latestAcceptance?: ProjectAutomationRecoveryAcceptance }> {
    const session = await this.session(false); projectFieldId(id); const { scope, s } = session, recovery = this.fields.automationRecovery(scope, id), actor = projectAssignee({ id: s.identity.user.id, login: s.identity.user.login }), repo = await s.fresh();
    if (!recovery || !isDeepStrictEqual(actor, recovery.target) && (!isDeepStrictEqual(actor, recovery.admin) || !repo.permissions.admin)) throw adminRequired();
    const currentFieldRevision = this.fields.revision(scope), latestReview = this.fields.latestAutomationRecoveryReview(scope, id), latestResolution = this.fields.latestAutomationRecoveryResolution(scope, id), latestAcceptance = this.fields.automationRecoveryAcceptance(scope, id); await this.current(session); session.s.binding();
    if (this.fields.revision(scope) !== currentFieldRevision || !isDeepStrictEqual(this.fields.automationRecovery(scope, id), recovery) || !isDeepStrictEqual(this.fields.latestAutomationRecoveryReview(scope, id), latestReview) || !isDeepStrictEqual(this.fields.latestAutomationRecoveryResolution(scope, id), latestResolution) || !isDeepStrictEqual(this.fields.automationRecoveryAcceptance(scope, id), latestAcceptance)) throw changed(); return { recovery, currentFieldRevision, ...(latestReview ? { latestReview } : {}), ...(latestResolution ? { latestResolution } : {}), ...(latestAcceptance ? { latestAcceptance } : {}) };
  }
  async prepare(fixedRevision: number, genericRevision: number, fieldRevision: number, target: ProjectAssignee, reason: string, confirm: boolean): Promise<ProjectAutomationRecovery> {
    const session = await this.session(); this.confirm(confirm); target = projectAssignee(target); const response = await this.adapter.request<any>('/api/v1/users/' + encodeURIComponent(target.login), session.s.identity);
    if (response.status !== 200 || response.data?.id !== target.id || response.data?.login !== target.login) throw changed(); await this.current(session); session.s.binding();
    return this.committed(() => this.fields.prepareAutomationRecovery(session.scope, fixedRevision, genericRevision, fieldRevision, { id: session.s.identity.user.id, login: session.s.identity.user.login }, target, reason, session.native.revision), fieldRevision);
  }
  async cancel(id: string, revision: number, fieldRevision: number, confirm: boolean): Promise<ProjectAutomationRecovery> {
    const session = await this.session(); this.confirm(confirm); await this.current(session); session.s.binding();
    return this.committed(() => this.fields.cancelAutomationRecovery(session.scope, id, revision, fieldRevision, { id: session.s.identity.user.id, login: session.s.identity.user.login }, session.native.revision), fieldRevision);
  }
  private async observation(session: Awaited<ReturnType<ProjectAutomationRecoveryWorker['session']>>, id: string, revision: number, fieldRevision: number, role: 'admin' | 'target' = 'admin', status: 'prepared' | 'accepted' = 'prepared'): Promise<Omit<ProjectAutomationRecoveryReview, 'id' | 'originalAuthorizationCertified' | 'repeatsEffect'>> {
    const { scope, s, c } = session, recovery = this.fields.automationRecovery(scope, id), actor = projectAssignee({ id: s.identity.user.id, login: s.identity.user.login });
    if (!recovery || recovery.status !== status || recovery.revision !== revision || !isDeepStrictEqual(actor, recovery[role]) || this.fields.revision(scope) !== fieldRevision) throw changed(); const fieldHead = this.fields.history(scope).head;
    const pending = (['fixed', 'generic'] as const).flatMap(engine => recovery.pending[engine].filter(r => r.assignment).map(receipt => ({ engine, receipt }))), targets = [0, ...new Set(pending.map(p => p.receipt.assignment!.target_id))].sort((a, b) => a - b), contexts = (await s.observe(targets)).contexts;
    if (!isDeepStrictEqual(contexts[0], session.native)) throw changed();
    const assignments = async () => { const result: ProjectAutomationRecoveryReview['assignments'] = []; for (const p of pending) { const intent = p.receipt.assignment!, context = contexts.find(c => c.target_id === intent.target_id)!; result.push({ engine: p.engine, key: p.receipt.key, observation: projectAssigneeObservation(await c.read('/issues/' + intent.number), intent, context) }); } return result; };
    const before = await assignments(), view = await projectCustomView(this.fields, false, true, this.features.multiSelect, this.features.iterations, this.features.recurring, this.features.formulas, this.features.required)(c, this.project, { ...projectViewQuery({}), includeUnassigned: true });
    if (view.cards.length !== session.native.members.length || view.cards.some(card => !session.native.members.some(m => m.issue_id === card.id) || !session.native.issues.some(i => i.issue.id === card.id && i.issue.number === card.number && i.issue.kind === card.kind && i.issue.state === card.state))) throw changed();
    await this.current(session, contexts); const after = await assignments(); if (!isDeepStrictEqual(before, after)) throw changed(); await this.current(session, contexts);
    if (!isDeepStrictEqual(this.fields.history(scope).head, fieldHead) || !isDeepStrictEqual(this.fields.automationRecovery(scope, id), recovery)) throw changed();
    return { recoveryId: id, recoveryRevision: revision, admin: recovery.admin, fieldRevision, fieldHead, contexts, assignments: after };
  }
  async review(id: string, revision: number, fieldRevision: number, confirm: boolean): Promise<ProjectAutomationRecoveryReview> {
    const session = await this.session(); this.confirm(confirm); const input = await this.observation(session, id, revision, fieldRevision); session.s.binding();
    return this.committed(() => this.fields.saveAutomationRecoveryReview(session.scope, input), fieldRevision);
  }
  async resolve(id: string, revision: number, fieldRevision: number, reviewId: string, pending: ProjectAutomationRecoveryResolution['pending'], handoffs: ProjectAutomationRecoveryResolution['handoffs'], reason: string, confirm: boolean): Promise<ProjectAutomationRecoveryResolution> {
    const session = await this.session(); this.confirm(confirm); projectFieldId(reviewId); const review = this.fields.latestAutomationRecoveryReview(session.scope, id); if (!review || review.id !== reviewId) throw changed();
    const current = await this.observation(session, id, revision, fieldRevision), { id: _id, originalAuthorizationCertified: _auth, repeatsEffect: _repeat, ...observed } = review;
    session.s.binding(); if (!isDeepStrictEqual(current, observed)) throw changed();
    return this.committed(() => this.fields.saveAutomationRecoveryResolution(session.scope, { recoveryId: id, recoveryRevision: revision, reviewId, admin: current.admin, fieldRevision, fieldHead: current.fieldHead, pending, handoffs, reason }), fieldRevision);
  }
  private async drain(session: Awaited<ReturnType<ProjectAutomationRecoveryWorker['session']>>, stream: EventStream) {
    const access: ProjectEventAccess = async () => ({ identity: session.s.identity, repo: await session.s.fresh() });
    for (let page = 0; page < 100; page++) { const next = await consumeProjectEventPage(this.adapter, this.repository, access, this.events!); if (next.caughtUp) return this.events!.history(stream, next.version); }
    throw new PortalError(413, 'PROJECT_AUTOMATION_RECOVERY_CATCHUP_LIMIT', '指定目标尚未完整追平；不会接管部分历史或重新基线。');
  }
  private async semantics(session: Awaited<ReturnType<ProjectAutomationRecoveryWorker['session']>>, recovery: ProjectAutomationRecovery) {
    const { fixed, generic } = recovery.pausedPolicies, state = this.fields.get(session.scope);
    if (fixed?.defaults && !this.features.defaults) throw new PortalError(503, 'PROJECT_AUTOMATION_DISABLED', '当前环境未开放原策略的默认补缺。');
    for (const id of fixed?.iterations ?? []) { const field = state.fields.find(f => f.id === id); if (!field || field.archived || !['iteration', 'recurring_iteration'].includes(field.type) || field.type === 'iteration' && !this.features.iterations || field.type === 'recurring_iteration' && !this.features.recurring) throw changed(); }
    const rules = generic ? projectFieldRules(generic.rules, state) : [];
    if (rules.some(r => r.assignee) && !this.features.nativeActions) throw new PortalError(503, 'PROJECT_FIELD_RULE_NATIVE_ACTIONS_DISABLED', '当前环境未开放原通用策略的原生条件分配。');
    const assignees = [...(fixed?.assignee ? [fixed.assignee] : []), ...rules.flatMap(r => r.assignee ? [r.assignee] : [])];
    if (assignees.length) { const available = metadataUsers(await session.c.read('/assignees'), 500); if (assignees.some(a => !available.some(u => u.id === a.id && u.login === a.login))) throw new PortalError(422, 'PROJECT_AUTOMATION_ASSIGNEE_UNAVAILABLE', '原策略的负责人当前不可分配；不会忽略该动作。'); }
  }
  async accept(id: string, revision: number, fieldRevision: number, reviewId: string, resolutionId: string, confirm: boolean, skipBacklog: boolean): Promise<ProjectAutomationRecoveryAcceptance> {
    if (!this.features.enabled) throw new PortalError(503, 'PROJECT_AUTOMATION_RECOVERY_DISABLED', '当前环境未开放显式管理员恢复。');
    if (!this.events) throw new PortalError(503, 'PROJECT_AUTOMATION_RECOVERY_EVENTS_REQUIRED', '恢复接受需要显式提供指定目标的可靠事件持久库。');
    this.confirm(confirm); this.confirm(skipBacklog); for (const value of [id, reviewId, resolutionId]) projectFieldId(value);
    const session = await this.session(false, false), { scope, s, c, stream, native } = session, recovery = this.fields.automationRecovery(scope, id), review = this.fields.latestAutomationRecoveryReview(scope, id), resolution = this.fields.latestAutomationRecoveryResolution(scope, id), actor = projectAssignee({ id: s.identity.user.id, login: s.identity.user.login });
    if (!recovery || recovery.status !== 'prepared' || recovery.revision !== revision || !isDeepStrictEqual(actor, recovery.target) || !review || review.id !== reviewId || !resolution || resolution.id !== resolutionId || resolution.reviewId !== reviewId || this.fields.revision(scope) !== fieldRevision) throw changed();
    await this.semantics(session, recovery); await this.drain(session, stream); const history = await this.drain(session, stream);
    if ([recovery.pausedPolicies.fixed, recovery.pausedPolicies.generic].some(p => p && p.epoch !== history.checkpoint.epoch) || !projectRuleCurrentMatches(observeProjectRuleCurrent(history, this.project), native)) throw changed();
    const observed = await this.observation(session, id, revision, fieldRevision, 'target'), { id: _id, originalAuthorizationCertified: _auth, repeatsEffect: _repeat, ...expected } = review;
    // Native revisions bind the observing actor; only this cross-actor comparison uses full facts instead.
    const facts = (value: typeof observed) => ({ ...value, contexts: value.contexts.map(({ revision: _revision, ...context }) => context) });
    if (!isDeepStrictEqual(facts(observed), facts(expected))) throw changed(); await this.semantics(session, recovery);
    const final = await this.drain(session, stream); if (!isDeepStrictEqual(final.head, history.head)) throw changed(); await s.writable(observed.contexts, 'attach'); await c.refresh(true);
    const check = () => {
      if (!isDeepStrictEqual(this.events!.history(stream, final.checkpoint.version).head, history.head) || !isDeepStrictEqual(this.fields.history(scope).head, observed.fieldHead) || !isDeepStrictEqual(this.fields.latestAutomationRecoveryReview(scope, id), review) || !isDeepStrictEqual(this.fields.latestAutomationRecoveryResolution(scope, id), resolution)) throw changed(); s.binding();
    };
    check();
    return this.committed(() => this.fields.acceptAutomationRecovery(scope, { recoveryId: id, recoveryRevision: revision, reviewId, resolutionId, target: actor, fieldRevision, fieldHead: observed.fieldHead, stream: stream.id, epoch: history.checkpoint.epoch, after: history.head.ordinal, nativeRevision: review.contexts[0].revision, skipBacklog: true }), fieldRevision, async () => {
      const after = await this.observation(session, id, revision + 1, fieldRevision, 'target', 'accepted'); if (!isDeepStrictEqual(after, { ...observed, recoveryRevision: revision + 1 })) throw changed(); await this.semantics(session, recovery);
      const a = this.fields.automationRecoveryAcceptance(scope, id); if (!a || !isDeepStrictEqual(a.targetPolicies, { fixed: this.fields.automation(scope) ?? null, generic: this.fields.fieldRulePolicy(scope) ?? null })) throw changed(); check();
    });
  }
}
