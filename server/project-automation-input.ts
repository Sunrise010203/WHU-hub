import type { ProjectAutomationConfiguration, ProjectAutomationAcknowledgementInput } from '../shared/project-automation';
import { PortalError } from './domain';
import { metadataInput, metadataInvalid, metadataBodyId } from './issue-metadata';
import { projectFieldRevision, projectFieldSelection } from './project-custom-fields';
import { projectAssignee } from './project-assignee-contract';
import type { ProjectAutomationHandoffInput } from '../shared/project-automation-handoff';
import type { ProjectAutomationBoard } from '../shared/project-automation';

export function projectAutomationBindings(raw: string | undefined): Map<number, ProjectAutomationBoard[]> | undefined {
  if (raw === undefined) return undefined;
  const byActor = new Map<number, ProjectAutomationBoard[]>();
  for (const entry of raw ? raw.split(',') : []) {
    if (!/^[1-9]\d*:[1-9]\d*:[1-9]\d*$/.test(entry)) throw Error('Invalid PROJECT_AUTOMATION_BINDINGS');
    const [repositoryId, projectId, actorId] = entry.split(':').map(Number);
    if (![repositoryId, projectId, actorId].every(Number.isSafeInteger)) throw Error('Invalid PROJECT_AUTOMATION_BINDINGS');
    const boards = byActor.get(actorId) ?? [];
    if (boards.some(board => board.repositoryId === repositoryId && board.projectId === projectId)) throw Error('Duplicate PROJECT_AUTOMATION_BINDINGS');
    boards.push({ repositoryId, projectId });
    byActor.set(actorId, boards);
  }
  return byActor;
}

function actorConfirmation(input: Record<string, unknown>, actor: number) {
  if (input.confirm !== true) throw metadataInvalid();
  if (metadataBodyId(input.actorId) !== actor) throw new PortalError(403, 'PROJECT_AUTOMATION_ACTOR_MISMATCH', '只能明确确认当前登录者为自动规则执行身份。');
}
export function projectAutomationConfiguration(raw: unknown, actor: number): ProjectAutomationConfiguration {
  const input = metadataInput(raw, ['revision', 'fieldRevision', 'actorId', 'confirm', 'defaults', 'iterations', 'enabled', 'assignee']); actorConfirmation(input, actor);
  if (typeof input.defaults !== 'boolean' || typeof input.enabled !== 'boolean') throw metadataInvalid();
  const iterations = projectFieldSelection(input.iterations, true), assignee = input.assignee === undefined ? undefined : projectAssignee(input.assignee);
  if (!input.defaults && !iterations.length && !assignee) throw metadataInvalid();
  return { revision: projectFieldRevision(input.revision), fieldRevision: projectFieldRevision(input.fieldRevision), actorId: actor, confirm: true, defaults: input.defaults, iterations, enabled: input.enabled, ...(assignee ? { assignee } : {}) };
}
export function projectAutomationAcknowledgement(raw: unknown, actor: number): ProjectAutomationAcknowledgementInput {
  const input = metadataInput(raw, ['eventKey', 'fieldRevision', 'ruleRevision', 'actorId', 'confirm']); actorConfirmation(input, actor);
  if (typeof input.eventKey !== 'string' || !/^[a-f0-9]{64}$/.test(input.eventKey)) throw metadataInvalid();
  return { eventKey: input.eventKey, fieldRevision: projectFieldRevision(input.fieldRevision), ruleRevision: projectFieldRevision(input.ruleRevision), actorId: actor, confirm: true };
}
export function projectAutomationHandoffInput(raw: unknown, actor: number, action: ProjectAutomationHandoffInput['action']): ProjectAutomationHandoffInput {
  const input = metadataInput(raw, ['revision', 'fieldRevision', 'actorId', 'confirm', ...(action === 'offer' ? ['to'] : action === 'accept' ? ['skipBacklog'] : [])]); actorConfirmation(input, actor);
  if (action === 'accept' && input.skipBacklog !== true) throw metadataInvalid();
  const common = { revision: projectFieldRevision(input.revision), fieldRevision: projectFieldRevision(input.fieldRevision), actorId: actor, confirm: true as const };
  return action === 'offer' ? { ...common, action, to: projectAssignee(input.to) } : action === 'accept' ? { ...common, action, skipBacklog: true } : { ...common, action };
}
