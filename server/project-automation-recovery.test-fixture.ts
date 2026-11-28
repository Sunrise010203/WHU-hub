import { fieldRuleWorkerFixture, fieldRuleFlags } from './project-field-rule-worker.test-fixture';
import { ProjectAutomationRecoveryWorker, projectAutomationRecoveryFeatures } from './project-automation-recovery-worker';
import type { ProjectAssigneeIntent } from '../shared/project-automation';
export const recoveryAdmin = { id: 9, login: 'administrator' }, recoveryTarget = { id: 8, login: 'target' };
export const recoveryFlags = { ...fieldRuleFlags, WEB_PROJECTS_AUTOMATION_RECOVERY_ENABLED: 'true' };
export function automationRecoveryFixture(t: { after(fn: () => void): void }) {
  const f = fieldRuleWorkerFixture(t), features = projectAutomationRecoveryFeatures(recoveryFlags);
  f.fields.configureAutomation(f.scope, 0, 1, { actor: 4, stream: 'b'.repeat(64), epoch: 'A'.repeat(26), after: 3, enabled: true, defaults: true, iterations: [] });
  f.state.respond = u => {
    if (u.pathname === '/api/v1/users/target') return Response.json(recoveryTarget);
    if (u.pathname.endsWith('/membership/reliable')) return Response.json({ ...f.native, target_id: Number(u.searchParams.get('target_id')) }, { headers: { 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private' } });
    return undefined;
  };
  const worker = () => new ProjectAutomationRecoveryWorker(f.adapter, f.fields, 1, 2, f.access, features);
  const pending = (native = false) => {
    let policy = f.fields.automation(f.scope)!; let assignment: ProjectAssigneeIntent | undefined;
    if (native) { policy = f.fields.configureAutomation(f.scope, policy.revision, 1, { ...policy, assignee: { id: 12, login: 'assignee' } }); assignment = { expected_revision: f.native.revision, member_id: 7, target_id: 10, assignee_id: 12, assignee_login: 'assignee', number: 3, kind: 'issue' }; }
    const receipt = f.fields.applyAutomationEvent(f.scope, policy, 1, { key: 'e'.repeat(64), ordinal: 4, nativeRevision: f.native.revision, ...(assignment ? { assignment } : {}) }, { id: 10, number: 3, kind: 'issue' }, () => ({ [f.id]: 5 }), () => {}).receipt;
    f.fields.finishAutomation(f.scope, receipt, false); return f.fields.pendingAutomation(f.scope)!;
  };
  const admin = () => { f.identity.user.id = recoveryAdmin.id; f.identity.user.login = recoveryAdmin.login; f.identity.accessToken = 'ADMIN-PRIVATE-CREDENTIAL'; f.repo.permissions.admin = true; };
  return { ...f, features, worker, pending, admin, prepare: () => worker().prepare(f.fields.automation(f.scope)!.revision, f.fields.fieldRulePolicy(f.scope)?.revision ?? 0, f.fields.revision(f.scope), recoveryTarget, 'Operator unavailable', true) };
}
