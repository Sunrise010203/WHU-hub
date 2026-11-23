import { randomUUID } from 'node:crypto';
import type { ProjectFieldRule } from '../shared/project-field-rules';
import { automationHTTPFixture } from './project-automation-http.test-fixture';
import { fieldRuleFlags } from './project-field-rule-worker.test-fixture';

export const fieldRuleHTTPFlags = { ...fieldRuleFlags, WEB_PROJECTS_AUTOMATION_ENABLED: 'false', WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED: 'false', WEB_PROJECTS_FIELD_RULES_CONFIG_ENABLED: 'true' };
export async function fieldRuleHTTPFixture(t: { after(fn: () => Promise<void>): void }, flags: NodeJS.ProcessEnv = {}) {
  const f = await automationHTTPFixture(t, { ...fieldRuleHTTPFlags, ...flags });
  const state = f.fields.field(f.scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }), fieldId = state.fields[0].id;
  const rules: ProjectFieldRule[] = [{ id: randomUUID(), name: 'Closed points', trigger: 'closed', kind: 'any', actions: [{ fieldId, mode: 'fill-missing', value: 5 }] }];
  const send = (method: 'GET' | 'POST' | 'HEAD', suffix = '', payload?: any, headers: Record<string, string> = f.headers) => f.app.inject({ method, url: '/api/portal/v1/repos/1/projects/2/field-rules' + suffix, headers, ...(payload === undefined ? {} : { payload }) });
  const input = (extra: Record<string, unknown> = {}) => ({ revision: f.fields.fieldRulePolicy(f.scope)?.revision || 0, fieldRevision: f.fields.revision(f.scope), actorId: f.user.id, confirm: true, rules, enabled: true, ...extra });
  return { ...f, send, input, rules, fieldId };
}
