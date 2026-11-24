import type { GiteaAdapter } from './gitea';
import type { ProjectCustomFields } from './project-custom-fields';
import type { ProjectEventAccess } from './project-event-consumer';
import type { ProjectAutomationRecovery, ProjectAutomationRecoveryReview, ProjectAutomationRecoveryResolution } from '../shared/project-automation-recovery';
import type { ProjectAssignee } from '../shared/project-automation';
import { PortalError } from './domain';
import { metadataFlag } from './issue-metadata';
import { openProjectAutomationSession } from './project-automation';
import { projectAssignee, projectAssigneeObservation } from './project-assignee-contract';
import { projectCustomView } from './project-custom-view';
import { projectViewQuery } from './project-view';
import { projectFieldId } from './project-custom-fields';
import { isDeepStrictEqual } from 'node:util';

export function projectAutomationRecoveryFeatures(env: NodeJS.ProcessEnv) {
  const enabled = metadataFlag(env, 'WEB_PROJECTS_AUTOMATION_RECOVERY_ENABLED');
  if (enabled && ['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP'].some(k => env['WEB_PROJECTS_' + k + '_ENABLED'] !== 'true')) throw Error('AUTOMATION_RECOVERY requires Projects read/view/logic/custom fields/membership');
  return { enabled, multiSelect: metadataFlag(env, 'WEB_PROJECTS_MULTI_SELECT_ENABLED'), iterations: metadataFlag(env, 'WEB_PROJECTS_ITERATIONS_ENABLED'), recurring: metadataFlag(env, 'WEB_PROJECTS_RECURRING_ENABLED'), formulas: metadataFlag(env, 'WEB_PROJECTS_FORMULAS_ENABLED'), required: metadataFlag(env, 'WEB_PROJECTS_REQUIRED_ENABLED') };
}
const changed = () => new PortalError(409, 'PROJECT_AUTOMATION_RECOVERY_CHANGED', '恢复身份、当前事实、权限或版本已变化；不会保存旧观察。');
const adminRequired = () => new PortalError(403, 'PROJECT_AUTOMATION_RECOVERY_ADMIN_REQUIRED', '恢复操作必须由明确的当前仓库管理员执行。');
export class ProjectAutomationRecoveryWorker {
  constructor(private adapter: GiteaAdapter, private fields: ProjectCustomFields, private repository: number, private project: number, private access: ProjectEventAccess, private features: ReturnType<typeof projectAutomationRecoveryFeatures>) { this.features = Object.freeze({ ...features }); }
  private async session(admin = true) {
    if (!this.features.enabled) throw new PortalError(503, 'PROJECT_AUTOMATION_RECOVERY_DISABLED', '当前环境未开放显式管理员恢复。');
    const access: ProjectEventAccess = async id => { const current = await this.access(id); if (admin && !current.repo.permissions.admin) throw adminRequired(); return current; };
    return openProjectAutomationSession(this.adapter, this.repository, this.project, access, true);
  }
  private confirm(confirm: boolean) { if (confirm !== true) throw new PortalError(400, 'PROJECT_AUTOMATION_RECOVERY_CONFIRM_REQUIRED', '必须明确确认本次恢复操作；不会重放旧效果。'); }
  private async current(session: Awaited<ReturnType<ProjectAutomationRecoveryWorker['session']>>, contexts = [session.native]) {
    const final = (await session.s.observe(contexts.map(c => c.target_id))).contexts;
    if (!isDeepStrictEqual(final, contexts) || final.some(c => !c.projects_write)) throw changed();
    await session.c.refresh(); session.s.binding();
  }
  private async committed<T extends ProjectAutomationRecovery | ProjectAutomationRecoveryReview | ProjectAutomationRecoveryResolution>(save: () => T, fieldRevision: number): Promise<T> {
    let saved: T | undefined;
    try {
      saved = save(); const after = await this.status('recoveryId' in saved ? saved.recoveryId : saved.id), review = 'recoveryId' in saved, resolution = 'reviewId' in saved;
      if (after.currentFieldRevision !== fieldRevision || !isDeepStrictEqual(resolution ? after.latestResolution : review ? after.latestReview : after.recovery, saved) || 'recoveryId' in saved && (after.recovery.status !== 'prepared' || after.recovery.revision !== saved.recoveryRevision) || 'reviewId' in saved && after.latestReview?.id !== saved.reviewId) throw changed(); return saved;
    } catch (error) {
      if (saved) throw new PortalError(409, 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN', '恢复操作可能已保存，请恢复当前授权后读取状态核对；不会假回滚或自动重试。');
      if (error instanceof Error && ['project automation recovery changed', 'project automation recovery review changed', 'project automation recovery resolution changed'].includes(error.message)) throw changed(); throw error;
    }
  }
  async status(id: string): Promise<{ recovery: ProjectAutomationRecovery; currentFieldRevision: number; latestReview?: ProjectAutomationRecoveryReview; latestResolution?: ProjectAutomationRecoveryResolution }> {
    const session = await this.session(false); projectFieldId(id); const { scope, s } = session, recovery = this.fields.automationRecovery(scope, id), actor = projectAssignee({ id: s.identity.user.id, login: s.identity.user.login }), repo = await s.fresh();
    if (!recovery || !isDeepStrictEqual(actor, recovery.target) && (!isDeepStrictEqual(actor, recovery.admin) || !repo.permissions.admin)) throw adminRequired();
    const currentFieldRevision = this.fields.revision(scope), latestReview = this.fields.latestAutomationRecoveryReview(scope, id), latestResolution = this.fields.latestAutomationRecoveryResolution(scope, id); await this.current(session); session.s.binding();
    if (this.fields.revision(scope) !== currentFieldRevision || !isDeepStrictEqual(this.fields.automationRecovery(scope, id), recovery) || !isDeepStrictEqual(this.fields.latestAutomationRecoveryReview(scope, id), latestReview) || !isDeepStrictEqual(this.fields.latestAutomationRecoveryResolution(scope, id), latestResolution)) throw changed(); return { recovery, currentFieldRevision, ...(latestReview ? { latestReview } : {}), ...(latestResolution ? { latestResolution } : {}) };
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
  private async observation(session: Awaited<ReturnType<ProjectAutomationRecoveryWorker['session']>>, id: string, revision: number, fieldRevision: number): Promise<Omit<ProjectAutomationRecoveryReview, 'id' | 'originalAuthorizationCertified' | 'repeatsEffect'>> {
    const { scope, s, c } = session, recovery = this.fields.automationRecovery(scope, id), actor = projectAssignee({ id: s.identity.user.id, login: s.identity.user.login });
    if (!recovery || recovery.status !== 'prepared' || recovery.revision !== revision || !isDeepStrictEqual(actor, recovery.admin) || this.fields.revision(scope) !== fieldRevision) throw changed(); const fieldHead = this.fields.history(scope).head;
    const pending = (['fixed', 'generic'] as const).flatMap(engine => recovery.pending[engine].filter(r => r.assignment).map(receipt => ({ engine, receipt }))), targets = [0, ...new Set(pending.map(p => p.receipt.assignment!.target_id))].sort((a, b) => a - b), contexts = (await s.observe(targets)).contexts;
    if (!isDeepStrictEqual(contexts[0], session.native)) throw changed();
    const assignments = async () => { const result: ProjectAutomationRecoveryReview['assignments'] = []; for (const p of pending) { const intent = p.receipt.assignment!, context = contexts.find(c => c.target_id === intent.target_id)!; result.push({ engine: p.engine, key: p.receipt.key, observation: projectAssigneeObservation(await c.read('/issues/' + intent.number), intent, context) }); } return result; };
    const before = await assignments(), view = await projectCustomView(this.fields, false, true, this.features.multiSelect, this.features.iterations, this.features.recurring, this.features.formulas, this.features.required)(c, this.project, { ...projectViewQuery({}), includeUnassigned: true });
    if (view.cards.length !== session.native.members.length || view.cards.some(card => !session.native.members.some(m => m.issue_id === card.id) || !session.native.issues.some(i => i.issue.id === card.id && i.issue.number === card.number && i.issue.kind === card.kind && i.issue.state === card.state))) throw changed();
    await this.current(session, contexts); const after = await assignments(); if (!isDeepStrictEqual(before, after)) throw changed(); await this.current(session, contexts);
    if (!isDeepStrictEqual(this.fields.history(scope).head, fieldHead) || !isDeepStrictEqual(this.fields.automationRecovery(scope, id), recovery)) throw changed();
    return { recoveryId: id, recoveryRevision: revision, admin: actor, fieldRevision, fieldHead, contexts, assignments: after };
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
}
