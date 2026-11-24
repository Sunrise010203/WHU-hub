import type { ProjectAutomationRecoveryInput, ProjectAutomationRecoveryResolution } from '../shared/project-automation-recovery';
import { metadataInput, metadataInvalid, metadataBodyId } from './issue-metadata';
import { projectFieldId, projectFieldRevision, projectFieldText } from './project-custom-fields';
import { projectAssignee } from './project-assignee-contract';
import { PortalError } from './domain';
export function projectAutomationRecoveryInput(raw: unknown, actor: number, action: ProjectAutomationRecoveryInput['action']): ProjectAutomationRecoveryInput {
  const v = metadataInput(raw, ['actorId', 'confirm', 'fieldRevision', ...(action === 'prepare' ? ['fixedRevision', 'genericRevision', 'target', 'reason'] : ['revision']), ...(action === 'resolve' ? ['reviewId', 'pending', 'handoffs', 'reason'] : action === 'accept' ? ['reviewId', 'resolutionId', 'skipBacklog'] : [])]);
  if (v.confirm !== true) throw metadataInvalid(); if (metadataBodyId(v.actorId) !== actor) throw new PortalError(403, 'PROJECT_AUTOMATION_ACTOR_MISMATCH', '恢复确认必须由当前登录者本人提交。');
  const common = { actorId: actor, confirm: true as const, fieldRevision: projectFieldRevision(v.fieldRevision) };
  if (action === 'prepare') return { ...common, action, fixedRevision: projectFieldRevision(v.fixedRevision), genericRevision: projectFieldRevision(v.genericRevision), target: projectAssignee(v.target), reason: projectFieldText(v.reason, 500) };
  const revision = projectFieldRevision(v.revision);
  if (action === 'review' || action === 'cancel') return { ...common, action, revision };
  if (action === 'accept') { if (v.skipBacklog !== true) throw metadataInvalid(); return { ...common, action, revision, reviewId: projectFieldId(v.reviewId), resolutionId: projectFieldId(v.resolutionId), skipBacklog: true }; }
  if (!Array.isArray(v.pending) || !Array.isArray(v.handoffs)) throw metadataInvalid();
  const pending = v.pending.map((raw): ProjectAutomationRecoveryResolution['pending'][number] => { const p = metadataInput(raw, ['engine', 'key', 'action']); if (p.engine !== 'fixed' && p.engine !== 'generic' || typeof p.key !== 'string' || !/^[a-f0-9]{64}$/.test(p.key) || p.action !== 'preserve-current-no-replay') throw metadataInvalid(); return { engine: p.engine, key: p.key, action: p.action }; });
  const handoffs = v.handoffs.map((raw): ProjectAutomationRecoveryResolution['handoffs'][number] => { const h = metadataInput(raw, ['engine', 'id', 'revision', 'action']); if (h.engine !== 'fixed' && h.engine !== 'generic' || h.action !== 'supersede-for-recovery') throw metadataInvalid(); return { engine: h.engine, id: projectFieldId(h.id), revision: projectFieldRevision(h.revision), action: h.action }; });
  if (new Set(pending.map(p => p.engine + ':' + p.key)).size !== pending.length || new Set(handoffs.map(h => h.engine + ':' + h.id)).size !== handoffs.length) throw metadataInvalid();
  return { ...common, action, revision, reviewId: projectFieldId(v.reviewId), pending, handoffs, reason: projectFieldText(v.reason, 500) };
}
