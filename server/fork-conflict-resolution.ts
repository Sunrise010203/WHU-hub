import { createHash } from 'node:crypto';
import type { ForkConflict, ForkConflictPlan, ForkConflictPlanRequest, ForkConflictRead, ForkConflictResult } from '../shared/fork-conflict-resolution';
import type { ForkSyncWritePlan } from '../shared/fork-sync-write';
import type { GiteaAdapter } from './gitea';
import type { Repository } from '../shared/contracts';
import { PortalError, type Identity } from './domain';
import type { ForkAudit } from './forks';
import { writeFlag } from './management-auth';
import { withBareGit } from './git-process';
import { inspectForkConflicts, resolveForkConflicts, validateForkConflictChoices } from './fork-conflict-git';
import { forkSyncWriteConfig, readForkSyncPlan, writeForkSync, validateForkSyncSelection, type ForkSyncRuntime } from './fork-sync-write';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export interface ForkConflictRuntime { withGit: typeof withBareGit; inspect: typeof inspectForkConflicts; resolve: typeof resolveForkConflicts }
const runtime: ForkConflictRuntime = { withGit: withBareGit, inspect: inspectForkConflicts, resolve: resolveForkConflicts };
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const invalid = () => new PortalError(400, 'INVALID_FORK_CONFLICT_REQUEST', '请提供准确双版本、完整冲突决策和明确确认。');
const changed = () => new PortalError(409, 'FORK_CONFLICT_CHANGED', '冲突选择、版本或授权已变化，请重新计算并核对。');
export function forkConflictConfig(env: NodeJS.ProcessEnv) { return { enabled: writeFlag(env, 'WEB_FORK_CONFLICT_RESOLUTION_ENABLED'), executable: forkSyncWriteConfig(env).executable }; }
const selectionKeys = ['upstreamBranch', 'upstream', 'forkBranch', 'fork'];
function request(raw: unknown, write: boolean) {
  const keys = [...selectionKeys, 'resolutions', ...(write ? ['expectedRevision', 'confirm', 'nonAtomic', 'confirmHistoryRetained', 'confirmPullPublication'] : [])];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || Object.keys(raw).some(k => !keys.includes(k))) throw invalid();
  const v = raw as Record<string, unknown>, selected = validateForkSyncSelection(Object.fromEntries(selectionKeys.map(k => [k, v[k]])));
  const input: ForkConflictPlanRequest = { ...selected, resolutions: validateForkConflictChoices(v.resolutions) };
  if (write && (typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true || v.confirmHistoryRetained !== true || v.confirmPullPublication !== true)) throw invalid();
  return { selected, input, expectedRevision: v.expectedRevision as string | undefined };
}
const engineFor = (engine: ForkConflictRuntime, input: ForkConflictPlanRequest): ForkSyncRuntime => ({ withGit: engine.withGit, prepare: async (git, upstream, fork) => ({ state: 'merge', ...(await engine.resolve(git, upstream, fork, input.resolutions)) }) });
function candidate(base: ForkSyncWritePlan, input: ForkConflictPlanRequest): ForkConflictPlan {
  const resolutionHash = hash(input.resolutions);
  return { ...base, operation: 'conflict-resolution', resolutionHash, revision: hash(['fork-conflict-resolution-v1', base.revision, resolutionHash]) };
}
export async function readForkConflict(adapter: GiteaAdapter, id: number, forkId: number, raw: unknown, access: Access, config: { executable: string }, engine: ForkConflictRuntime = runtime): Promise<ForkConflictRead> {
  const selected = validateForkSyncSelection(raw); let conflicts: ForkConflict[] = [];
  const plan = await readForkSyncPlan(adapter, id, forkId, selected, access, { ...config, allowSameRepository: true }, { withGit: engine.withGit, prepare: async (git, upstream, fork) => { conflicts = (await engine.inspect(git, upstream, fork)).conflicts; return { state: 'conflict' }; } });
  return { ...plan, conflicts };
}
export async function planForkConflict(adapter: GiteaAdapter, id: number, forkId: number, raw: unknown, access: Access, config: { executable: string }, engine: ForkConflictRuntime = runtime): Promise<ForkConflictPlan> {
  const { selected, input } = request(raw, false);
  return candidate(await readForkSyncPlan(adapter, id, forkId, selected, access, { ...config, allowSameRepository: true }, engineFor(engine, input)), input);
}
export async function writeForkConflict(adapter: GiteaAdapter, id: number, forkId: number, raw: unknown, access: Access, config: { executable: string }, audit: ForkAudit, engine: ForkConflictRuntime = runtime): Promise<ForkConflictResult> {
  const { selected, input, expectedRevision } = request(raw, true), sync = engineFor(engine, input);
  try {
    // A separate read-only recomputation binds exact user intent. The reused publisher
    // recomputes again and compares its own full authorization/tree revision at dispatch.
    const base = await readForkSyncPlan(adapter, id, forkId, selected, access, { ...config, allowSameRepository: true }, sync), plan = candidate(base, input);
    if (plan.revision !== expectedRevision) throw changed();
    const conflictAudit: ForkAudit = (event, repo, actor, sha, detail) => audit(event.replace(/^fork\.sync\./, 'fork.conflict.'), repo, actor, sha, JSON.stringify({ ...JSON.parse(detail), method: 'conflict-resolution', resolutionHash: plan.resolutionHash, conflictRevision: plan.revision }));
    const result = await writeForkSync(adapter, id, forkId, { ...selected, expectedRevision: base.revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true }, access, { ...config, allowSameRepository: true }, conflictAudit, sync);
    return { ...result, method: 'conflict-resolution', resolutionHash: plan.resolutionHash };
  } catch (error) {
    if (error instanceof PortalError && ['FORK_SYNC_CHANGED', 'FORK_SYNC_REJECTED', 'FORK_SYNC_UNCERTAIN'].includes(error.code)) throw new PortalError(error.status, error.code.replace('FORK_SYNC_', 'FORK_CONFLICT_'), error.message);
    throw error;
  }
}
