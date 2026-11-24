import type { ProjectAutomationRecoveryInput, ProjectAutomationRecoveryStatus } from '../shared/project-automation-recovery';
import type { ProjectAutomationRecoveryWorker } from './project-automation-recovery-worker';
import { PortalError } from './domain';
import { isDeepStrictEqual } from 'node:util';
export async function controlProjectAutomationRecovery(worker: ProjectAutomationRecoveryWorker, actor: number, id: string | undefined, input?: ProjectAutomationRecoveryInput, audit?: (detail: { recoveryId: string; revision: number; status: string }) => void): Promise<ProjectAutomationRecoveryStatus> {
  const status = (value: Awaited<ReturnType<ProjectAutomationRecoveryWorker['status']>>): ProjectAutomationRecoveryStatus => ({ actorId: actor, ...value, workerManagedExternally: true });
  if (!input) return status(await worker.status(id!));
  let committed = false;
  try {
    const saved = input.action === 'prepare' ? await worker.prepare(input.fixedRevision, input.genericRevision, input.fieldRevision, input.target, input.reason, input.confirm)
      : input.action === 'review' ? await worker.review(id!, input.revision, input.fieldRevision, input.confirm)
      : input.action === 'cancel' ? await worker.cancel(id!, input.revision, input.fieldRevision, input.confirm)
      : input.action === 'resolve' ? await worker.resolve(id!, input.revision, input.fieldRevision, input.reviewId, input.pending, input.handoffs, input.reason, input.confirm)
      : await worker.accept(id!, input.revision, input.fieldRevision, input.reviewId, input.resolutionId, input.confirm, input.skipBacklog);
    committed = true; const recoveryId = 'recoveryId' in saved ? saved.recoveryId : saved.id, before = await worker.status(recoveryId);
    const observed = input.action === 'review' ? before.latestReview : input.action === 'resolve' ? before.latestResolution : input.action === 'accept' ? before.latestAcceptance : before.recovery;
    if (!isDeepStrictEqual(observed, saved) || before.currentFieldRevision !== input.fieldRevision || before.recovery.status !== (input.action === 'accept' ? 'accepted' : input.action === 'cancel' ? 'cancelled' : 'prepared') || 'reviewId' in saved && before.latestReview?.id !== saved.reviewId || 'resolutionId' in saved && before.latestResolution?.id !== saved.resolutionId) throw Error('Recovery changed');
    audit?.({ recoveryId, revision: before.recovery.revision, status: before.recovery.status });
    const after = await worker.status(recoveryId); if (!isDeepStrictEqual(before, after)) throw Error('Recovery changed'); return status(after);
  } catch (error) { if (committed) throw new PortalError(409, 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN', '恢复操作可能已保存，请恢复当前授权后读取恢复ID核对；不会回滚或自动重试。'); throw error; }
}
