import type { ProjectFieldRuleConfiguration, ProjectFieldRuleAcknowledgementInput } from '../shared/project-field-rules';
import { PortalError } from './domain';
import { metadataInput, metadataInvalid, metadataBodyId } from './issue-metadata';
import { projectFieldRevision } from './project-custom-fields';
function actorConfirmation(input: Record<string, unknown>, actor: number) {
  if (input.confirm !== true) throw metadataInvalid();
  if (metadataBodyId(input.actorId) !== actor) throw new PortalError(403, 'PROJECT_FIELD_RULE_ACTOR_MISMATCH', '只能明确确认当前登录者为字段规则执行身份。');
}
export function projectFieldRuleConfiguration(raw: unknown, actor: number): ProjectFieldRuleConfiguration {
  const input = metadataInput(raw, ['revision', 'fieldRevision', 'actorId', 'confirm', 'rules', 'enabled']); actorConfirmation(input, actor);
  if (typeof input.enabled !== 'boolean' || !Array.isArray(input.rules) || !input.rules.length || input.rules.length > 20) throw metadataInvalid();
  // The worker/store validates every typed rule against the CAS-bound field document.
  return { revision: projectFieldRevision(input.revision), fieldRevision: projectFieldRevision(input.fieldRevision), actorId: actor, confirm: true, rules: input.rules, enabled: input.enabled };
}
export function projectFieldRuleAcknowledgement(raw: unknown, actor: number): ProjectFieldRuleAcknowledgementInput {
  const input = metadataInput(raw, ['eventKey', 'fieldRevision', 'ruleRevision', 'actorId', 'confirm']); actorConfirmation(input, actor);
  if (typeof input.eventKey !== 'string' || !/^[a-f0-9]{64}$/.test(input.eventKey)) throw metadataInvalid();
  return { eventKey: input.eventKey, fieldRevision: projectFieldRevision(input.fieldRevision), ruleRevision: projectFieldRevision(input.ruleRevision), actorId: actor, confirm: true };
}
