import type { ProjectCustomField, ProjectCustomState, ProjectFieldValue } from '../shared/project-custom-fields';
import type { ProjectView } from '../shared/project-view';
import { PortalError } from './domain';

export const projectRequiredDisabled = () => new PortalError(503, 'PROJECT_REQUIRED_DISABLED', '当前环境未开放Projects必填约束，不会绕过已有活动规则。');
export function projectRequiredGuard(state: ProjectCustomState, enabled: boolean) { if (!enabled && state.fields.some(f => !f.archived && f.required)) throw projectRequiredDisabled(); }
export function missingProjectRequired(fields: ProjectCustomField[], values: Record<string, ProjectFieldValue>): string[] { return fields.filter(f => !f.archived && f.required && values[f.id] === undefined).map(f => f.id); }
export function projectRequiredValues(fields: ProjectCustomField[], values: Record<string, ProjectFieldValue>) { if (missingProjectRequired(fields, values).length) throw new PortalError(409, 'PROJECT_REQUIRED_VALUES_MISSING', '当前成员仍有必填字段缺失，请先显式补齐实际值；默认配置不代表已填。'); }
export function projectRequiredMembers(view: ProjectView) { for (const card of view.cards) projectRequiredValues(view.customFields!.fields, card.customValues!); }
