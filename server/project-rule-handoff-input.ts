import type { ProjectRuleHandoffInput } from '../shared/project-rule-handoff';
import { metadataInput, metadataInvalid, metadataBodyId } from './issue-metadata';
import { projectFieldRevision } from './project-custom-fields';
import { projectAssignee } from './project-assignee-contract';
import { PortalError } from './domain';

export function projectRuleHandoffInput(raw: unknown, actor: number, action: ProjectRuleHandoffInput['action']): ProjectRuleHandoffInput {
  const v = metadataInput(raw, ['revision', 'fieldRevision', 'actorId', 'confirm', ...(action === 'offer' ? ['to'] : action === 'accept' ? ['skipBacklog'] : [])]);
  if (v.confirm !== true || action === 'accept' && v.skipBacklog !== true) throw metadataInvalid();
  if (metadataBodyId(v.actorId) !== actor) throw new PortalError(403, 'PROJECT_FIELD_RULE_ACTOR_MISMATCH', '必须由当前登录者明确确认本次规则交接。');
  const common = { revision: projectFieldRevision(v.revision), fieldRevision: projectFieldRevision(v.fieldRevision), actorId: actor, confirm: true as const };
  return action === 'offer' ? { ...common, action, to: projectAssignee(v.to) } : action === 'accept' ? { ...common, action, skipBacklog: true } : { ...common, action };
}
