import { ProjectFieldHistoryStore, type ProjectFieldHistoryOperation, type ProjectFieldHistorySource } from './project-field-history';
import { projectAssignee, validProjectAssigneeIntent, validProjectAssigneeIDs, type ProjectAssigneeIntent, type ProjectAssigneeProof, type ProjectAssigneeObservation } from './project-assignee-contract';
import { projectRequiredValues } from './project-required';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { ProjectCustomField, ProjectCustomState, ProjectFieldCard, ProjectFieldOption, ProjectFieldValue, ProjectIteration, ProjectRecurrence, ProjectRecurringPeriod } from '../shared/project-custom-fields';
import { missing, PortalError } from './domain';
import { metadataInput } from './issue-metadata';
import { parseProjectFormula, projectFormulaGraph, projectFormulaReadOnly } from './project-formulas';
import type { ProjectAutomationPolicy, ProjectAutomationReceipt } from './project-automation-fields';
import type { ProjectFieldRulePolicy, ProjectFieldRuleReceipt, ProjectFieldRuleTrigger } from '../shared/project-field-rules';
import { automaticProjectRulePatch, projectFieldRules } from './project-field-rules';
import { installProjectFieldRules } from './project-field-rules-schema';
import { installProjectRuleNativeActions } from './project-rule-native-schema';
import type { ProjectRuleHandoff } from '../shared/project-rule-handoff';
import type { ProjectAssignee } from './project-assignee-contract';
import { installProjectRuleHandoff } from './project-rule-handoff-schema';
import type { ProjectAutomationHandoff } from '../shared/project-automation-handoff';
import { installProjectAutomationHandoff } from './project-automation-handoff-schema';
import { installProjectAutomationHandoffBinding } from './project-automation-handoff-binding-schema';
import type { ProjectAutomationRecovery, ProjectAutomationRecoveryReview, ProjectAutomationRecoveryResolution, ProjectAutomationRecoveryAcceptance, ProjectAutomationRecoveryAcceptanceInput } from '../shared/project-automation-recovery';
import { installProjectAutomationRecovery } from './project-automation-recovery-schema';
import { installProjectAutomationRecoveryReview } from './project-automation-recovery-review-schema';
import { installProjectAutomationRecoveryResolution } from './project-automation-recovery-resolution-schema';
import { installProjectAutomationRecoveryAcceptance, projectRecoveryAcceptanceReplacements, projectRecoveryCoveredReceipt } from './project-automation-recovery-acceptance-schema';
import { decodeMembershipContext } from './project-membership-contract';
import { isDeepStrictEqual } from 'node:util';

export const projectFieldInvalid = () => new PortalError(400, 'INVALID_PROJECT_FIELD', '自定义字段请求格式、类型或值无效。');
export const projectDefaultsDisabled = () => new PortalError(503, 'PROJECT_DEFAULTS_DISABLED', '当前环境未开放Projects默认值配置或显式初始化。');
export const projectFieldChanged = () => new PortalError(409, 'PROJECT_FIELDS_CHANGED', '自定义字段或值版本已变化，请重新读取。');
export const projectFieldLimit = () => new PortalError(413, 'PROJECT_FIELD_LIMIT', '自定义字段或值超过完整读取/存储上限，不会截断。');
export const projectMultiSelectDisabled = () => new PortalError(503, 'PROJECT_MULTI_SELECT_DISABLED', '当前环境未开放Projects多选字段，不会忽略已有多选数据或查询。');
export function projectMultiSelectGuard(state: ProjectCustomState, enabled: boolean) { if (!enabled && state.fields.some(f => f.type === 'multi_select' && !f.archived)) throw projectMultiSelectDisabled(); }
export const projectIterationsDisabled = () => new PortalError(503, 'PROJECT_ITERATIONS_DISABLED', '当前环境未开放Projects迭代日程，不会忽略已有迭代字段或查询。');
export function projectIterationsGuard(state: ProjectCustomState, enabled: boolean) { if (!enabled && state.fields.some(f => f.type === 'iteration' && !f.archived)) throw projectIterationsDisabled(); }
export const projectRecurringDisabled = () => new PortalError(503, 'PROJECT_RECURRING_DISABLED', '当前环境未开放Projects自动循环迭代，不会忽略已有循环字段或查询。');
export function projectRecurringGuard(state: ProjectCustomState, enabled: boolean) { if (!enabled && state.fields.some(f => f.type === 'recurring_iteration' && !f.archived)) throw projectRecurringDisabled(); }
export function projectFieldId(raw: unknown): string { if (typeof raw !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(raw)) throw projectFieldInvalid(); return raw; }
export function projectFieldRevision(raw: unknown): number { if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0 || raw >= Number.MAX_SAFE_INTEGER) throw projectFieldInvalid(); return raw; }
export function projectFieldText(raw: unknown, max = 160): string {
  if (typeof raw !== 'string' || Buffer.from(raw).toString('utf8') !== raw || /[\x00-\x1f\x7f-\x9f]/.test(raw)) throw projectFieldInvalid(); const text = raw.trim(); if (!text || Buffer.byteLength(text) > max) throw projectFieldInvalid(); return text;
}
export function projectFieldSelection(raw: unknown, allowEmpty = false): string[] {
  if (!Array.isArray(raw) || !allowEmpty && !raw.length || raw.length > 20) throw projectFieldInvalid(); const ids = raw.map(projectFieldId);
  if (new Set(ids).size !== ids.length) throw projectFieldInvalid(); return ids.sort();
}
export function projectFieldDate(raw: unknown): string {
  if (typeof raw !== 'string' || !/^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(raw) || !Number.isFinite(Date.parse(raw)) || new Date(raw).toISOString().slice(0, 10) !== raw) throw projectFieldInvalid(); return raw;
}
const iterationDay = 86400000, lastIterationEnd = Date.parse('9999-12-31');
export function projectRecurrenceInput(raw: unknown): ProjectRecurrence {
  const v = metadataInput(raw, ['startDate', 'durationDays', 'gapDays']), startDate = projectFieldDate(v.startDate);
  if (typeof v.durationDays !== 'number' || !Number.isInteger(v.durationDays) || v.durationDays < 1 || v.durationDays > 366 || typeof v.gapDays !== 'number' || !Number.isInteger(v.gapDays) || v.gapDays < 0 || v.gapDays > 366 || Date.parse(startDate) + v.durationDays * iterationDay > lastIterationEnd) throw projectFieldInvalid();
  return { startDate, durationDays: v.durationDays, gapDays: v.gapDays };
}
export function projectRecurringPeriod(field: ProjectCustomField, raw: unknown): ProjectRecurringPeriod {
  const r = field.recurrence!, anchor = Date.parse(r.startDate), step = (r.durationDays + r.gapDays) * iterationDay;
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0 || raw > Math.floor((lastIterationEnd - anchor - r.durationDays * iterationDay) / step)) throw projectFieldInvalid();
  const index = raw === 0 ? 0 : raw, start = anchor + index * step;
  return { id: field.id + ':' + index, index, name: field.name + ' #' + (index + 1), startDate: new Date(start).toISOString().slice(0, 10), endDate: new Date(start + r.durationDays * iterationDay).toISOString().slice(0, 10), archived: false };
}
export function projectAssignedPeriod(field: ProjectCustomField, value: ProjectFieldValue | undefined): ProjectIteration | ProjectRecurringPeriod | undefined {
  if (value === undefined) return undefined;
  return field.type === 'recurring_iteration' ? projectRecurringPeriod(field, value) : field.iterations!.find(p => p.id === value);
}
function iterationInput(raw: unknown, create: boolean) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 20) throw projectFieldInvalid();
  return raw.map(item => {
    const v = metadataInput(item, create ? ['name', 'startDate', 'endDate'] : ['id', 'name', 'startDate', 'endDate', 'archived']);
    const name = projectFieldText(v.name), startDate = projectFieldDate(v.startDate), endDate = projectFieldDate(v.endDate), days = (Date.parse(endDate) - Date.parse(startDate)) / 86400000;
    if (days < 1 || days > 366) throw projectFieldInvalid();
    if (!create) { if (v.id !== null) projectFieldId(v.id); if (typeof v.archived !== 'boolean') throw projectFieldInvalid(); }
    return { name, startDate, endDate, ...(create ? {} : { id: v.id, archived: v.archived }) };
  });
}
function validateIterations(periods: ProjectIteration[]) {
  if (new Set(periods.map(p => p.id)).size !== periods.length || new Set(periods.map(p => p.name.toLowerCase())).size !== periods.length) throw projectFieldInvalid();
  const active = periods.filter(p => !p.archived).sort((a, b) => a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0);
  for (let i = 1; i < active.length; i++) if (active[i].startDate < active[i - 1].endDate) throw projectFieldInvalid();
}
export function projectFieldValue(field: ProjectCustomField, raw: unknown, assignment = false): ProjectFieldValue {
  if (field.type === 'text') return projectFieldText(raw, 1024);
  if (field.type === 'formula' && assignment) throw projectFormulaReadOnly();
  if (field.type === 'number' || field.type === 'formula') { if (typeof raw !== 'number' || !Number.isFinite(raw) || Math.abs(raw) > Number.MAX_SAFE_INTEGER) throw projectFieldInvalid(); return raw === 0 ? 0 : raw; }
  if (field.type === 'date') return projectFieldDate(raw);
  if (field.type === 'recurring_iteration') return projectRecurringPeriod(field, raw).index;
  if (field.type === 'iteration') { const id = projectFieldId(raw), period = field.iterations!.find(p => p.id === id); if (!period || assignment && period.archived) throw projectFieldInvalid(); return id; }
  const ids = field.type === 'multi_select' ? projectFieldSelection(raw) : [projectFieldId(raw)];
  for (const id of ids) { const option = field.options!.find(o => o.id === id); if (!option || assignment && option.archived) throw projectFieldInvalid(); }
  return field.type === 'multi_select' ? ids : ids[0];
}
export function projectFieldBody(raw: unknown, action: 'create' | 'update' | 'archive' | 'restore' | 'values' | 'default' | 'initialize-defaults' | 'required') {
  const keys = action === 'create' ? ['revision', 'name', 'type', 'options', 'iterations', 'recurrence', 'formula'] : action === 'update' ? ['revision', 'name', 'options', 'iterations', 'formula'] : action === 'values' ? ['revision', 'values'] : action === 'default' ? ['revision', 'defaultValue'] : action === 'required' ? ['revision', 'required'] : ['revision'];
  const body = metadataInput(raw, keys), revision = projectFieldRevision(body.revision);
  if (action === 'archive' || action === 'restore' || action === 'initialize-defaults') return { revision };
  if (action === 'required') { if (typeof body.required !== 'boolean') throw projectFieldInvalid(); return { revision, required: body.required }; }
  if (action === 'default') { if (!Object.hasOwn(body, 'defaultValue')) throw projectFieldInvalid(); return { revision, defaultValue: body.defaultValue }; }
  if (action === 'values') {
    const values = metadataInput(body.values, Object.keys(body.values && typeof body.values === 'object' ? body.values : {})), entries = Object.entries(values);
    if (!entries.length || entries.length > 20) throw projectFieldInvalid();
    for (const [id, value] of entries) { projectFieldId(id); if (value !== null && typeof value !== 'string' && typeof value !== 'number' && !Array.isArray(value)) throw projectFieldInvalid(); }
    return { revision, values };
  }
  const name = projectFieldText(body.name);
  if (action === 'create' && !['text', 'number', 'date', 'single_select', 'multi_select', 'iteration', 'recurring_iteration', 'formula'].includes(body.type as string)) throw projectFieldInvalid();
  if (body.options !== undefined) {
    if (!Array.isArray(body.options) || !body.options.length || body.options.length > 20) throw projectFieldInvalid();
    if (action === 'create') body.options = body.options.map(o => projectFieldText(o));
    else body.options = body.options.map(o => { const v = metadataInput(o, ['id', 'name', 'archived']); if (v.id !== null) projectFieldId(v.id); if (typeof v.archived !== 'boolean') throw projectFieldInvalid(); return { id: v.id, name: projectFieldText(v.name), archived: v.archived }; });
  }
  if (action === 'create' && (body.type === 'single_select' || body.type === 'multi_select') !== (body.options !== undefined)) throw projectFieldInvalid();
  if (body.iterations !== undefined) body.iterations = iterationInput(body.iterations, action === 'create');
  if (action === 'create' && (body.type === 'iteration') !== (body.iterations !== undefined)) throw projectFieldInvalid();
  if (action === 'create' && (body.type === 'recurring_iteration') !== (body.recurrence !== undefined)) throw projectFieldInvalid();
  if (body.recurrence !== undefined) body.recurrence = projectRecurrenceInput(body.recurrence);
  if (action === 'create' && (body.type === 'formula') !== (body.formula !== undefined)) throw projectFieldInvalid();
  if (body.formula !== undefined) body.formula = parseProjectFormula(body.formula);
  return { ...body, revision, name };
}
type Scope = { key: string; projectId: number };
export class ProjectCustomFields {
  private db: DatabaseSync;
  private historyStore: ProjectFieldHistoryStore;
  constructor(file: string, origin: string) {
    this.db = new DatabaseSync(file); let transaction = false;
    try {
      this.db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;'); this.db.exec('BEGIN IMMEDIATE'); transaction = true;
      this.db.exec('CREATE TABLE IF NOT EXISTS project_field_origin(id INTEGER PRIMARY KEY CHECK(id=1),origin TEXT NOT NULL,version INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS project_field_documents(scope TEXT NOT NULL,project INTEGER NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project));');
      const row = this.db.prepare('SELECT origin,version FROM project_field_origin WHERE id=1').get(); if (row && (row.origin !== origin || row.version !== 1 && row.version !== 2 && row.version !== 3 && row.version !== 4 && row.version !== 5 && row.version !== 6 && row.version !== 7 && row.version !== 8 && row.version !== 9 && row.version !== 10 && row.version !== 11)) throw Error('Project fields database belongs to another Gitea origin or unsupported schema');
      if (!row || Number(row.version) < 3) this.db.exec('CREATE TABLE IF NOT EXISTS project_field_automations(scope TEXT NOT NULL,project INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project)); CREATE TABLE IF NOT EXISTS project_field_automation_receipts(scope TEXT NOT NULL,project INTEGER NOT NULL,key TEXT NOT NULL,status TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project,key));');
      this.db.prepare('INSERT OR IGNORE INTO project_field_origin VALUES(1,?,1)').run(origin);
      this.historyStore = new ProjectFieldHistoryStore(this.db, !row || row.version === 1);
      const replacements = row?.version === 11 ? projectRecoveryAcceptanceReplacements : undefined;
      installProjectFieldRules(this.db, !row || Number(row.version) < 3, replacements);
      installProjectRuleNativeActions(this.db, !row || Number(row.version) < 4);
      installProjectRuleHandoff(this.db, !row || Number(row.version) < 5, replacements);
      installProjectAutomationHandoff(this.db, !row || Number(row.version) < 6, replacements);
      installProjectAutomationHandoffBinding(this.db, !row || Number(row.version) < 7);
      installProjectAutomationRecovery(this.db, !row || Number(row.version) < 8, replacements);
      installProjectAutomationRecoveryReview(this.db, !row || Number(row.version) < 9);
      installProjectAutomationRecoveryResolution(this.db, !row || Number(row.version) < 10);
      installProjectAutomationRecoveryAcceptance(this.db, !row || Number(row.version) < 11); this.db.exec('COMMIT');
    } catch (error) { try { if (transaction) this.db.exec('ROLLBACK'); } finally { this.db.close(); } throw error; }
  }
  close() { this.db.close(); }
  automationRecoveryAcceptance(scope: Scope, id: string): ProjectAutomationRecoveryAcceptance | undefined {
    projectFieldId(id); const r = this.db.prepare('SELECT data FROM project_automation_recovery_acceptances WHERE scope=? AND project=? AND recovery=?').get(scope.key, scope.projectId, id); return r ? JSON.parse(String(r.data)) : undefined;
  }
  // Internal primitive only: caller must independently prove current target authorization and complete catch-up.
  acceptAutomationRecovery(scope: Scope, input: ProjectAutomationRecoveryAcceptanceInput): ProjectAutomationRecoveryAcceptance {
    metadataInput(input, ['recoveryId', 'recoveryRevision', 'reviewId', 'resolutionId', 'target', 'fieldRevision', 'fieldHead', 'stream', 'epoch', 'after', 'nativeRevision', 'skipBacklog']);
    for (const id of [input.recoveryId, input.reviewId, input.resolutionId]) projectFieldId(id); projectFieldRevision(input.recoveryRevision); projectFieldRevision(input.fieldRevision); projectFieldRevision(input.after); const target = projectAssignee(input.target);
    if (input.skipBacklog !== true || typeof input.stream !== 'string' || !/^[a-f0-9]{64}$/.test(input.stream) || typeof input.epoch !== 'string' || !/^[A-Z2-7]{26}$/.test(input.epoch) || typeof input.nativeRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.nativeRevision)) throw projectFieldInvalid(); this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.automationRecovery(scope, input.recoveryId), review = this.latestAutomationRecoveryReview(scope, input.recoveryId), resolution = this.latestAutomationRecoveryResolution(scope, input.recoveryId), history = this.historyStore.read(scope, true);
      if (!old || old.status !== 'prepared' || old.revision !== input.recoveryRevision || !isDeepStrictEqual(target, old.target) || !review || review.id !== input.reviewId || !resolution || resolution.id !== input.resolutionId || resolution.reviewId !== review.id || review.recoveryRevision !== old.revision || resolution.recoveryRevision !== old.revision || review.fieldRevision !== input.fieldRevision || !isDeepStrictEqual(review.fieldHead, input.fieldHead) || !isDeepStrictEqual(history.head, input.fieldHead) || history.head.revision !== input.fieldRevision || review.contexts[0].revision !== input.nativeRevision || !isDeepStrictEqual(old.pausedPolicies, { fixed: this.automation(scope) ?? null, generic: this.fieldRulePolicy(scope) ?? null })) throw projectFieldChanged();
      const bind = <T extends ProjectAutomationPolicy | ProjectFieldRulePolicy>(p: T | null): T | null => {
        if (!p) return null; if (p.enabled || p.actor !== target.id && p.stream === input.stream || p.epoch !== input.epoch) throw projectFieldChanged(); projectFieldRevision(p.revision + 1); return { ...p, revision: p.revision + 1, actor: target.id, stream: input.stream, epoch: input.epoch, after: input.after, enabled: false };
      };
      const a: ProjectAutomationRecoveryAcceptance = { ...input, target, id: randomUUID(), targetPolicies: { fixed: bind(old.pausedPolicies.fixed), generic: bind(old.pausedPolicies.generic) }, remainsPaused: true, originalAuthorizationCertified: false, repeatsEffect: false }, raw = JSON.stringify(a); if (Buffer.byteLength(raw) > 16 * 1024 * 1024) throw projectFieldLimit();
      this.db.prepare('INSERT INTO project_automation_recovery_acceptances VALUES(?,?,?,?,?)').run(scope.key, scope.projectId, a.id, old.id, raw);
      const recoverySupersession = { recoveryId: old.id, acceptanceId: a.id, reviewId: review.id, resolutionId: resolution.id, admin: old.admin, target, originalAuthorizationCertified: false };
      for (const [engine, table] of [['fixed', 'project_automation_handoff_records'], ['generic', 'project_rule_handoff_records']] as const) for (const h of old.handoffs[engine]) {
        const data = JSON.stringify({ ...h, revision: h.revision + 1, status: 'superseded', recoverySupersession }); this.db.prepare(`UPDATE ${table} SET status='superseded',data=? WHERE scope=? AND project=? AND id=?`).run(data, scope.key, scope.projectId, h.id);
      }
      const r: ProjectAutomationRecovery = { ...old, revision: 2, status: 'accepted', resolution: { actor: target, fieldRevision: input.fieldRevision, nativeRevision: input.nativeRevision, remainsPaused: true, originalAuthorizationCertified: false, acceptanceId: a.id } };
      this.db.prepare("UPDATE project_automation_recovery_records SET status='accepted',data=? WHERE scope=? AND project=? AND id=?").run(JSON.stringify(r), scope.key, scope.projectId, r.id);
      for (const [engine, table] of [['fixed', 'project_field_automations'], ['generic', 'project_field_rule_policies']] as const) if (a.targetPolicies[engine]) this.db.prepare(`UPDATE ${table} SET data=? WHERE scope=? AND project=?`).run(JSON.stringify(a.targetPolicies[engine]), scope.key, scope.projectId);
      this.db.exec('COMMIT'); return a;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  automationRecovery(scope: Scope, id: string): ProjectAutomationRecovery | undefined {
    projectFieldId(id); const r = this.db.prepare('SELECT data FROM project_automation_recovery_records WHERE scope=? AND project=? AND id=?').get(scope.key, scope.projectId, id); return r ? JSON.parse(String(r.data)) : undefined;
  }
  latestAutomationRecoveryResolution(scope: Scope, id: string): ProjectAutomationRecoveryResolution | undefined {
    projectFieldId(id); const r = this.db.prepare('SELECT data FROM project_automation_recovery_resolutions WHERE scope=? AND project=? AND recovery=? ORDER BY rowid DESC LIMIT 1').get(scope.key, scope.projectId, id); return r ? JSON.parse(String(r.data)) : undefined;
  }
  // Current authority and fresh native facts must be proven by the caller; this never acknowledges the source actor.
  saveAutomationRecoveryResolution(scope: Scope, input: Omit<ProjectAutomationRecoveryResolution, 'id' | 'remainsPaused' | 'originalAuthorizationCertified' | 'repeatsEffect'>): ProjectAutomationRecoveryResolution {
    metadataInput(input, ['recoveryId', 'recoveryRevision', 'reviewId', 'admin', 'fieldRevision', 'fieldHead', 'reason', 'pending', 'handoffs']); projectFieldId(input.recoveryId); projectFieldId(input.reviewId); projectFieldRevision(input.recoveryRevision); projectFieldRevision(input.fieldRevision); const admin = projectAssignee(input.admin), reason = projectFieldText(input.reason, 500); this.db.exec('BEGIN IMMEDIATE');
    try {
      const recovery = this.automationRecovery(scope, input.recoveryId), review = this.latestAutomationRecoveryReview(scope, input.recoveryId), history = this.historyStore.read(scope, true);
      if (!recovery || recovery.status !== 'prepared' || recovery.revision !== input.recoveryRevision || !isDeepStrictEqual(recovery.admin, admin) || !review || review.id !== input.reviewId || review.recoveryRevision !== recovery.revision || !isDeepStrictEqual(review.admin, admin) || review.fieldRevision !== input.fieldRevision || !isDeepStrictEqual(review.fieldHead, input.fieldHead) || !isDeepStrictEqual(history.head, input.fieldHead) || history.head.revision !== input.fieldRevision || !isDeepStrictEqual(recovery.pausedPolicies, { fixed: this.automation(scope) ?? null, generic: this.fieldRulePolicy(scope) ?? null }) || this.db.prepare('SELECT 1 FROM project_automation_recovery_resolutions WHERE scope=? AND project=? AND review=?').get(scope.key, scope.projectId, input.reviewId)) throw projectFieldChanged();
      const pending: ProjectAutomationRecoveryResolution['pending'] = (['fixed', 'generic'] as const).flatMap(engine => recovery.pending[engine].map(r => ({ engine, key: r.key, action: 'preserve-current-no-replay' as const }))), handoffs: ProjectAutomationRecoveryResolution['handoffs'] = (['fixed', 'generic'] as const).flatMap(engine => recovery.handoffs[engine].map(r => ({ engine, id: r.id, revision: r.revision, action: 'supersede-for-recovery' as const })));
      if (!isDeepStrictEqual(input.pending, pending) || !isDeepStrictEqual(input.handoffs, handoffs)) throw projectFieldInvalid();
      const r: ProjectAutomationRecoveryResolution = { ...input, admin, reason, pending, handoffs, id: randomUUID(), remainsPaused: true, originalAuthorizationCertified: false, repeatsEffect: false }, raw = JSON.stringify(r); if (Buffer.byteLength(raw) > 16 * 1024 * 1024) throw projectFieldLimit();
      this.db.prepare('INSERT INTO project_automation_recovery_resolutions VALUES(?,?,?,?,?,?)').run(scope.key, scope.projectId, r.id, r.recoveryId, r.reviewId, raw); this.db.exec('COMMIT'); return r;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  latestAutomationRecoveryReview(scope: Scope, id: string): ProjectAutomationRecoveryReview | undefined {
    projectFieldId(id); const r = this.db.prepare('SELECT data FROM project_automation_recovery_reviews WHERE scope=? AND project=? AND recovery=? ORDER BY rowid DESC LIMIT 1').get(scope.key, scope.projectId, id); return r ? JSON.parse(String(r.data)) : undefined;
  }
  // Native contexts and current admin authority must be proven by the caller, never by the old actor's credentials.
  saveAutomationRecoveryReview(scope: Scope, input: Omit<ProjectAutomationRecoveryReview, 'id' | 'originalAuthorizationCertified' | 'repeatsEffect'>): ProjectAutomationRecoveryReview {
    metadataInput(input, ['recoveryId', 'recoveryRevision', 'admin', 'fieldRevision', 'fieldHead', 'contexts', 'assignments']); projectFieldId(input.recoveryId); projectFieldRevision(input.recoveryRevision); projectFieldRevision(input.fieldRevision); const admin = projectAssignee(input.admin); this.db.exec('BEGIN IMMEDIATE');
    try {
      const recovery = this.automationRecovery(scope, input.recoveryId), history = this.historyStore.read(scope, true);
      if (!recovery || recovery.status !== 'prepared' || recovery.revision !== input.recoveryRevision || !isDeepStrictEqual(recovery.admin, admin) || !isDeepStrictEqual(history.head, input.fieldHead) || history.head.revision !== input.fieldRevision || !isDeepStrictEqual(recovery.pausedPolicies, { fixed: this.automation(scope) ?? null, generic: this.fieldRulePolicy(scope) ?? null })) throw projectFieldChanged();
      const pending = (['fixed', 'generic'] as const).flatMap(engine => recovery.pending[engine].filter(r => r.assignment).map(r => ({ engine, receipt: r }))), targets = [0, ...new Set(pending.map(p => p.receipt.assignment!.target_id))].sort((a, b) => a - b);
      if (!Array.isArray(input.contexts) || input.contexts.length !== targets.length || !Array.isArray(input.assignments) || input.assignments.length !== pending.length) throw projectFieldInvalid();
      const contexts = input.contexts.map((c, i) => decodeMembershipContext(c, { repositoryId: input.contexts[0].repository_id, owner: input.contexts[0].owner, repository: input.contexts[0].repository, projectId: scope.projectId, targetId: targets[i] }));
      if (contexts.some(c => !c.exists || !c.projects_write || !isDeepStrictEqual([c.project, c.columns, c.members, c.repository_archived], [contexts[0].project, contexts[0].columns, contexts[0].members, contexts[0].repository_archived]))) throw projectFieldChanged();
      const assignments = input.assignments.map((a, i) => {
        metadataInput(a, ['engine', 'key', 'observation']); metadataInput(a.observation, ['assigneeIds', 'memberPresent']); const p = pending[i], intent = p.receipt.assignment!, context = contexts.find(c => c.target_id === intent.target_id)!;
        if (a.engine !== p.engine || a.key !== p.receipt.key || !validProjectAssigneeIDs(a.observation.assigneeIds, true) || typeof a.observation.memberPresent !== 'boolean' || a.observation.memberPresent !== context.members.some(m => m.id === intent.member_id && m.issue_id === intent.target_id)) throw projectFieldInvalid(); return a;
      });
      const r: ProjectAutomationRecoveryReview = { ...input, admin, contexts, assignments, id: randomUUID(), originalAuthorizationCertified: false, repeatsEffect: false }, raw = JSON.stringify(r); if (Buffer.byteLength(raw) > 16 * 1024 * 1024) throw projectFieldLimit();
      this.db.prepare('INSERT INTO project_automation_recovery_reviews VALUES(?,?,?,?,?)').run(scope.key, scope.projectId, r.id, r.recoveryId, raw); this.db.exec('COMMIT'); return r;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  // Internal only: caller must prove current repository-admin authority and native observations.
  prepareAutomationRecovery(scope: Scope, fixedRevision: number, genericRevision: number, fieldRevision: number, admin: ProjectAssignee, target: ProjectAssignee, reason: string, nativeRevision: string): ProjectAutomationRecovery {
    [fixedRevision, genericRevision, fieldRevision].forEach(projectFieldRevision); admin = projectAssignee(admin); target = projectAssignee(target); reason = projectFieldText(reason, 500); this.db.exec('BEGIN IMMEDIATE');
    try {
      const fixed = this.automation(scope) ?? null, generic = this.fieldRulePolicy(scope) ?? null;
      if ((!fixed && !generic) || (fixed?.revision ?? 0) !== fixedRevision || (generic?.revision ?? 0) !== genericRevision || this.revision(scope) !== fieldRevision || ![fixed, generic].some(p => p && p.actor !== target.id) || !/^[a-f0-9]{64}$/.test(nativeRevision)) throw projectFieldChanged();
      const pause = <T extends ProjectAutomationPolicy | ProjectFieldRulePolicy>(p: T | null): T | null => { if (!p?.enabled) return p; projectFieldRevision(p.revision + 1); return { ...p, revision: p.revision + 1, enabled: false }; };
      const rows = <T>(table: string, pending: boolean): T[] => this.db.prepare(`SELECT data FROM ${table} receipt WHERE scope=? AND project=? AND ${pending ? `status IN ('applied','unknown') AND NOT ${projectRecoveryCoveredReceipt(table === 'project_field_automation_receipts' ? 'fixed' : 'generic', 'receipt')} ORDER BY key` : "status='offered' ORDER BY id"}`).all(scope.key, scope.projectId).map(r => JSON.parse(String(r.data)));
      const r: ProjectAutomationRecovery = { id: randomUUID(), revision: 1, status: 'prepared', admin, target, reason, fieldRevision, nativeRevision, originalAuthorizationCertified: false, policies: { fixed, generic }, pausedPolicies: { fixed: pause(fixed), generic: pause(generic) }, pending: { fixed: rows('project_field_automation_receipts', true), generic: rows('project_field_rule_receipts', true) }, handoffs: { fixed: rows('project_automation_handoff_records', false), generic: rows('project_rule_handoff_records', false) } };
      this.db.prepare('INSERT INTO project_automation_recovery_records VALUES(?,?,?,?,?)').run(scope.key, scope.projectId, r.id, r.status, JSON.stringify(r));
      if (fixed?.enabled) this.db.prepare('UPDATE project_field_automations SET data=? WHERE scope=? AND project=?').run(JSON.stringify(r.pausedPolicies.fixed), scope.key, scope.projectId);
      if (generic?.enabled) this.db.prepare('UPDATE project_field_rule_policies SET data=? WHERE scope=? AND project=?').run(JSON.stringify(r.pausedPolicies.generic), scope.key, scope.projectId);
      this.db.exec('COMMIT'); return r;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  cancelAutomationRecovery(scope: Scope, id: string, revision: number, fieldRevision: number, actor: ProjectAssignee, nativeRevision: string): ProjectAutomationRecovery {
    projectFieldRevision(revision); projectFieldRevision(fieldRevision); actor = projectAssignee(actor); this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.automationRecovery(scope, id);
      if (!old || old.status !== 'prepared' || old.revision !== revision || JSON.stringify(old.admin) !== JSON.stringify(actor) || this.revision(scope) !== fieldRevision || !/^[a-f0-9]{64}$/.test(nativeRevision)) throw projectFieldChanged();
      const r: ProjectAutomationRecovery = { ...old, revision: 2, status: 'cancelled', resolution: { actor, fieldRevision, nativeRevision, remainsPaused: true, originalAuthorizationCertified: false } };
      this.db.prepare('UPDATE project_automation_recovery_records SET status=?,data=? WHERE scope=? AND project=? AND id=?').run(r.status, JSON.stringify(r), scope.key, scope.projectId, id); this.db.exec('COMMIT'); return r;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  automationHandoff(scope: Scope, id: string): ProjectAutomationHandoff | undefined {
    projectFieldId(id); const row = this.db.prepare('SELECT data FROM project_automation_handoff_records WHERE scope=? AND project=? AND id=?').get(scope.key, scope.projectId, id); return row ? JSON.parse(String(row.data)) : undefined;
  }
  offerAutomationHandoff(scope: Scope, revision: number, fieldRevision: number, from: ProjectAssignee, to: ProjectAssignee, nativeRevision: string): ProjectAutomationHandoff {
    projectFieldRevision(revision); projectFieldRevision(fieldRevision); from = projectAssignee(from); to = projectAssignee(to); this.db.exec('BEGIN IMMEDIATE');
    try {
      const policy = this.automation(scope);
      if (!policy || policy.enabled || policy.actor !== from.id || from.id === to.id || policy.revision !== revision || this.revision(scope) !== fieldRevision || !/^[a-f0-9]{64}$/.test(nativeRevision) || this.pendingAutomation(scope) || this.pendingFieldRule(scope) || this.fieldRulePolicy(scope)?.enabled || this.db.prepare("SELECT 1 FROM project_automation_handoff_records WHERE scope=? AND project=? AND status='offered'").get(scope.key, scope.projectId)) throw projectFieldChanged();
      const handoff: ProjectAutomationHandoff = { id: randomUUID(), revision: 1, status: 'offered', from, to, sourcePolicy: policy, fieldRevision, nativeRevision };
      this.db.prepare('INSERT INTO project_automation_handoff_records VALUES(?,?,?,?,?)').run(scope.key, scope.projectId, handoff.id, handoff.status, JSON.stringify(handoff)); this.db.exec('COMMIT'); return handoff;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  cancelAutomationHandoff(scope: Scope, id: string, revision: number, fieldRevision: number, actor: ProjectAssignee, nativeRevision: string): ProjectAutomationHandoff {
    projectFieldRevision(revision); projectFieldRevision(fieldRevision); actor = projectAssignee(actor); this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.automationHandoff(scope, id);
      if (!old || old.status !== 'offered' || old.revision !== revision || JSON.stringify(old.from) !== JSON.stringify(actor) || this.revision(scope) !== fieldRevision || !/^[a-f0-9]{64}$/.test(nativeRevision) || JSON.stringify(old.sourcePolicy) !== JSON.stringify(this.automation(scope))) throw projectFieldChanged();
      const handoff: ProjectAutomationHandoff = { ...old, revision: 2, status: 'cancelled', resolution: { actor, fieldRevision, nativeRevision, originalAuthorizationCertified: false } };
      this.db.prepare('UPDATE project_automation_handoff_records SET status=?,data=? WHERE scope=? AND project=? AND id=?').run(handoff.status, JSON.stringify(handoff), scope.key, scope.projectId, id); this.db.exec('COMMIT'); return handoff;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  // Caller proves current recipient authority and its complete independent same-epoch stream.
  acceptAutomationHandoff(scope: Scope, id: string, revision: number, fieldRevision: number, actor: ProjectAssignee, binding: { stream: string; epoch: string; after: number; nativeRevision: string }): ProjectAutomationHandoff {
    projectFieldRevision(revision); projectFieldRevision(fieldRevision); actor = projectAssignee(actor); this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.automationHandoff(scope, id), policy = this.automation(scope), state = this.get(scope);
      if (!old || old.status !== 'offered' || old.revision !== revision || JSON.stringify(old.to) !== JSON.stringify(actor) || !policy || policy.enabled || JSON.stringify(old.sourcePolicy) !== JSON.stringify(policy) || state.revision !== fieldRevision || this.pendingAutomation(scope) || this.pendingFieldRule(scope) || this.fieldRulePolicy(scope)?.enabled || !/^[a-f0-9]{64}$/.test(binding.stream) || binding.stream === policy.stream || binding.epoch !== policy.epoch || !Number.isSafeInteger(binding.after) || binding.after < 0 || binding.after >= Number.MAX_SAFE_INTEGER || !/^[a-f0-9]{64}$/.test(binding.nativeRevision)) throw projectFieldChanged();
      for (const id of policy.iterations) { const field = state.fields.find(f => f.id === id); if (!field || field.archived || !['iteration', 'recurring_iteration'].includes(field.type)) throw projectFieldChanged(); }
      projectFieldRevision(policy.revision);
      const targetPolicy: ProjectAutomationPolicy = { ...policy, revision: policy.revision + 1, actor: actor.id, stream: binding.stream, epoch: binding.epoch, after: binding.after, enabled: false };
      const handoff: ProjectAutomationHandoff = { ...old, revision: 2, status: 'accepted', resolution: { actor, fieldRevision, nativeRevision: binding.nativeRevision, originalAuthorizationCertified: false, skipBacklog: true, targetPolicy } };
      this.db.prepare('UPDATE project_automation_handoff_records SET status=?,data=? WHERE scope=? AND project=? AND id=?').run(handoff.status, JSON.stringify(handoff), scope.key, scope.projectId, id);
      this.db.prepare('UPDATE project_field_automations SET data=? WHERE scope=? AND project=?').run(JSON.stringify(targetPolicy), scope.key, scope.projectId); this.db.exec('COMMIT'); return handoff;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  fieldRuleHandoff(scope: Scope, id: string): ProjectRuleHandoff | undefined {
    projectFieldId(id); const row = this.db.prepare('SELECT data FROM project_rule_handoff_records WHERE scope=? AND project=? AND id=?').get(scope.key, scope.projectId, id); return row ? JSON.parse(String(row.data)) : undefined;
  }
  offerFieldRuleHandoff(scope: Scope, revision: number, fieldRevision: number, from: ProjectAssignee, to: ProjectAssignee, nativeRevision: string): ProjectRuleHandoff {
    projectFieldRevision(revision); projectFieldRevision(fieldRevision); from = projectAssignee(from); to = projectAssignee(to); this.db.exec('BEGIN IMMEDIATE');
    try {
      const policy = this.fieldRulePolicy(scope);
      if (!policy || policy.enabled || policy.actor !== from.id || from.id === to.id || policy.revision !== revision || this.revision(scope) !== fieldRevision || !/^[a-f0-9]{64}$/.test(nativeRevision) || this.pendingFieldRule(scope) || this.pendingAutomation(scope) || this.automation(scope)?.enabled || this.db.prepare("SELECT 1 FROM project_rule_handoff_records WHERE scope=? AND project=? AND status='offered'").get(scope.key, scope.projectId)) throw projectFieldChanged();
      const handoff: ProjectRuleHandoff = { id: randomUUID(), revision: 1, status: 'offered', from, to, sourcePolicy: policy, fieldRevision, nativeRevision };
      this.db.prepare('INSERT INTO project_rule_handoff_records VALUES(?,?,?,?,?)').run(scope.key, scope.projectId, handoff.id, handoff.status, JSON.stringify(handoff)); this.db.exec('COMMIT'); return handoff;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  cancelFieldRuleHandoff(scope: Scope, id: string, revision: number, fieldRevision: number, actor: ProjectAssignee, nativeRevision: string): ProjectRuleHandoff {
    projectFieldRevision(revision); projectFieldRevision(fieldRevision); actor = projectAssignee(actor); this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.fieldRuleHandoff(scope, id);
      if (!old || old.status !== 'offered' || old.revision !== revision || JSON.stringify(old.from) !== JSON.stringify(actor) || this.revision(scope) !== fieldRevision || !/^[a-f0-9]{64}$/.test(nativeRevision) || JSON.stringify(old.sourcePolicy) !== JSON.stringify(this.fieldRulePolicy(scope))) throw projectFieldChanged();
      const handoff: ProjectRuleHandoff = { ...old, revision: 2, status: 'cancelled', resolution: { actor, fieldRevision, nativeRevision, originalAuthorizationCertified: false } };
      this.db.prepare('UPDATE project_rule_handoff_records SET status=?,data=? WHERE scope=? AND project=? AND id=?').run(handoff.status, JSON.stringify(handoff), scope.key, scope.projectId, id); this.db.exec('COMMIT'); return handoff;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  // Caller proves the recipient's current authority and complete independently caught-up stream.
  acceptFieldRuleHandoff(scope: Scope, id: string, revision: number, fieldRevision: number, actor: ProjectAssignee, binding: { stream: string; epoch: string; after: number; nativeRevision: string }): ProjectRuleHandoff {
    projectFieldRevision(revision); projectFieldRevision(fieldRevision); actor = projectAssignee(actor); this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.fieldRuleHandoff(scope, id), policy = this.fieldRulePolicy(scope), state = this.get(scope);
      if (!old || old.status !== 'offered' || old.revision !== revision || JSON.stringify(old.to) !== JSON.stringify(actor) || !policy || policy.enabled || JSON.stringify(old.sourcePolicy) !== JSON.stringify(policy) || state.revision !== fieldRevision || this.pendingFieldRule(scope) || this.pendingAutomation(scope) || this.automation(scope)?.enabled || !/^[a-f0-9]{64}$/.test(binding.stream) || binding.stream === policy.stream || binding.epoch !== policy.epoch || !Number.isSafeInteger(binding.after) || binding.after < 0 || binding.after >= Number.MAX_SAFE_INTEGER || !/^[a-f0-9]{64}$/.test(binding.nativeRevision)) throw projectFieldChanged();
      projectFieldRules(policy.rules, state);
      projectFieldRevision(policy.revision);
      const targetPolicy: ProjectFieldRulePolicy = { ...policy, revision: policy.revision + 1, actor: actor.id, stream: binding.stream, epoch: binding.epoch, after: binding.after, enabled: false };
      const handoff: ProjectRuleHandoff = { ...old, revision: 2, status: 'accepted', resolution: { actor, fieldRevision, nativeRevision: binding.nativeRevision, originalAuthorizationCertified: false, skipBacklog: true, targetPolicy } };
      this.db.prepare('UPDATE project_rule_handoff_records SET status=?,data=? WHERE scope=? AND project=? AND id=?').run(handoff.status, JSON.stringify(handoff), scope.key, scope.projectId, id);
      this.db.prepare('UPDATE project_field_rule_policies SET data=? WHERE scope=? AND project=?').run(JSON.stringify(targetPolicy), scope.key, scope.projectId); this.db.exec('COMMIT'); return handoff;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  fieldRulePolicy(scope: Scope): ProjectFieldRulePolicy | undefined {
    const row = this.db.prepare('SELECT data FROM project_field_rule_policies WHERE scope=? AND project=?').get(scope.key, scope.projectId); return row ? JSON.parse(String(row.data)) : undefined;
  }
  configureFieldRules(scope: Scope, revision: number, fieldRevision: number, input: Omit<ProjectFieldRulePolicy, 'revision'>): ProjectFieldRulePolicy {
    projectFieldRevision(revision); projectFieldRevision(fieldRevision); this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.fieldRulePolicy(scope), state = this.get(scope);
      if ((old?.revision || 0) !== revision || state.revision !== fieldRevision || old && (old.actor !== input.actor || old.stream !== input.stream || old.epoch !== input.epoch)) throw projectFieldChanged();
      if (!Number.isSafeInteger(input.actor) || input.actor <= 0 || typeof input.stream !== 'string' || !/^[a-f0-9]{64}$/.test(input.stream) || typeof input.epoch !== 'string' || !/^[A-Z2-7]{26}$/.test(input.epoch) || !Number.isSafeInteger(input.after) || input.after < 0 || input.after >= Number.MAX_SAFE_INTEGER || typeof input.enabled !== 'boolean') throw projectFieldInvalid();
      const rules = old && !input.enabled && JSON.stringify(old.rules) === JSON.stringify(input.rules) ? old.rules : projectFieldRules(input.rules, state);
      if (this.pendingFieldRule(scope) && (input.enabled || JSON.stringify(rules) !== JSON.stringify(old?.rules))) throw projectFieldChanged();
      const next: ProjectFieldRulePolicy = { revision: revision + 1, actor: input.actor, stream: input.stream, epoch: input.epoch, after: old?.after ?? input.after, enabled: input.enabled, rules };
      this.db.prepare('INSERT INTO project_field_rule_policies VALUES(?,?,?) ON CONFLICT(scope,project) DO UPDATE SET data=excluded.data').run(scope.key, scope.projectId, JSON.stringify(next)); this.db.exec('COMMIT'); return next;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  pendingFieldRule(scope: Scope): ProjectFieldRuleReceipt | undefined {
    const row = this.db.prepare(`SELECT data FROM project_field_rule_receipts receipt WHERE scope=? AND project=? AND status IN ('applied','unknown') AND NOT ${projectRecoveryCoveredReceipt('generic', 'receipt')} LIMIT 1`).get(scope.key, scope.projectId); return row ? JSON.parse(String(row.data)) : undefined;
  }
  // Internal primitive: caller must prove current authorization and event-time/current membership.
  applyFieldRuleEvent(scope: Scope, expected: ProjectFieldRulePolicy, revision: number, event: { key: string; ordinal: number; nativeRevision: string; assignment?: ProjectAssigneeIntent }, target: Omit<ProjectFieldCard, 'values'> | 'ignored' | 'stale', trigger: ProjectFieldRuleTrigger | ProjectFieldRuleTrigger[], validate: (state: ProjectCustomState) => void): { state: ProjectCustomState; receipt: ProjectFieldRuleReceipt } {
    let receipt!: ProjectFieldRuleReceipt;
    const source: ProjectFieldHistorySource = { actor: expected.actor, ruleRevision: expected.revision, eventKey: event.key, eventOrdinal: event.ordinal, nativeRevision: event.nativeRevision, ruleIds: [] };
    const state = this.mutate(scope, revision, state => {
      const policy = this.fieldRulePolicy(scope);
      if (!policy?.enabled || JSON.stringify(policy) !== JSON.stringify(expected) || this.pendingFieldRule(scope) || !Number.isSafeInteger(event.ordinal) || event.ordinal >= Number.MAX_SAFE_INTEGER || event.ordinal !== policy.after + 1 || typeof event.key !== 'string' || !/^[a-f0-9]{64}$/.test(event.key) || typeof event.nativeRevision !== 'string' || !/^[a-f0-9]{64}$/.test(event.nativeRevision)) throw projectFieldChanged();
      const result = typeof target === 'string' ? { values: {}, ruleIds: [], assignee: undefined } : automaticProjectRulePatch(state, target, policy.rules, trigger), changed = Object.keys(result.values).length > 0;
      if (!!result.assignee !== !!event.assignment || event.assignment && (typeof target === 'string' || !validProjectAssigneeIntent(event.assignment, result.assignee!, target))) throw projectFieldChanged();
      if (typeof target !== 'string' && changed) this.applyValues(state, target, result.values);
      source.ruleIds = result.ruleIds;
      receipt = { key: event.key, ordinal: event.ordinal, status: typeof target === 'string' ? target : changed || event.assignment ? 'applied' : 'unchanged', ruleRevision: policy.revision, fieldRevision: state.revision + (changed ? 1 : 0), nativeRevision: event.nativeRevision, ruleIds: result.ruleIds, ...(event.assignment ? { assignment: event.assignment } : {}) };
      this.db.prepare('INSERT INTO project_field_rule_receipts VALUES(?,?,?,?,?)').run(scope.key, scope.projectId, event.key, receipt.status, JSON.stringify(receipt));
      this.db.prepare('UPDATE project_field_rule_policies SET data=? WHERE scope=? AND project=?').run(JSON.stringify({ ...policy, after: event.ordinal }), scope.key, scope.projectId);
      return changed;
    }, validate, 'automation.rules', source);
    return { state, receipt };
  }
  finishFieldRule(scope: Scope, receipt: ProjectFieldRuleReceipt, verified: boolean, assignmentResult?: ProjectAssigneeProof): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT data FROM project_field_rule_receipts WHERE scope=? AND project=? AND key=?').get(scope.key, scope.projectId, receipt.key), policy = this.fieldRulePolicy(scope);
      if (!row || String(row.data) !== JSON.stringify(receipt) || receipt.status !== 'applied' || typeof verified !== 'boolean' || verified && (!policy?.enabled || policy.revision !== receipt.ruleRevision || this.revision(scope) !== receipt.fieldRevision)) throw projectFieldChanged();
      if (assignmentResult && (!receipt.assignment || typeof assignmentResult.applied !== 'boolean' || !validProjectAssigneeIDs(assignmentResult.assigneeIds) || !/^[a-f0-9]{64}$/.test(assignmentResult.nativeRevision) || assignmentResult.applied && (assignmentResult.assigneeIds.length !== 1 || assignmentResult.assigneeIds[0] !== receipt.assignment.assignee_id)) || verified && receipt.assignment && !assignmentResult) throw projectFieldChanged();
      const next: ProjectFieldRuleReceipt = { ...receipt, status: verified ? 'verified' : 'unknown', ...(assignmentResult ? { assignmentResult } : {}) };
      this.db.prepare('UPDATE project_field_rule_receipts SET status=?,data=? WHERE scope=? AND project=? AND key=?').run(next.status, JSON.stringify(next), scope.key, scope.projectId, receipt.key); this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  acknowledgeFieldRule(scope: Scope, key: string, fieldRevision: number, ruleRevision: number, nativeRevision: string, assignment?: ProjectAssigneeObservation): ProjectFieldRuleReceipt {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const receipt = this.pendingFieldRule(scope), policy = this.fieldRulePolicy(scope);
      if (!receipt || receipt.key !== key || !policy || policy.revision !== ruleRevision || this.revision(scope) !== fieldRevision || typeof nativeRevision !== 'string' || !/^[a-f0-9]{64}$/.test(nativeRevision)) throw projectFieldChanged();
      if (receipt.assignment && (!assignment || typeof assignment.memberPresent !== 'boolean' || !validProjectAssigneeIDs(assignment.assigneeIds, true)) || !receipt.assignment && assignment) throw projectFieldChanged();
      const next: ProjectFieldRuleReceipt = { ...receipt, status: 'acknowledged', resolution: { priorStatus: receipt.status as 'applied' | 'unknown', fieldRevision, nativeRevision, actor: policy.actor, originalAuthorizationCertified: false, ...(assignment ? { assignment } : {}) } };
      this.db.prepare("UPDATE project_field_rule_receipts SET status='acknowledged',data=? WHERE scope=? AND project=? AND key=?").run(JSON.stringify(next), scope.key, scope.projectId, key); this.db.exec('COMMIT'); return next;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  get(scope: Scope): ProjectCustomState { const row = this.db.prepare('SELECT data FROM project_field_documents WHERE scope=? AND project=?').get(scope.key, scope.projectId); return row ? JSON.parse(String(row.data)) : { revision: 0, fields: [], cards: {} }; }
  revision(scope: Scope): number { return Number(this.db.prepare('SELECT revision FROM project_field_documents WHERE scope=? AND project=?').get(scope.key, scope.projectId)?.revision ?? 0); }
  history(scope: Scope) { return this.historyStore.read(scope); }
  private mutate(scope: Scope, revision: number, change: (state: ProjectCustomState) => void | boolean, validate: ((state: ProjectCustomState) => void) | undefined, operation: ProjectFieldHistoryOperation, source?: ProjectFieldHistorySource) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const state = this.get(scope); if (state.revision !== revision) throw projectFieldChanged();
      this.historyStore.assertHead(scope, state); const before = structuredClone(state);
      if (change(state) === false) { this.db.exec('COMMIT'); return state; } projectFormulaGraph(state.fields);
      for (const field of state.fields) if (!field.archived && field.defaultValue !== undefined) projectFieldValue(field, field.defaultValue, true);
      state.revision++; validate?.(state);
      if (state.fields.length > 20 || Object.keys(state.cards).length > 1000) throw projectFieldLimit();
      const raw = JSON.stringify(state); if (Buffer.byteLength(raw) > 4 * 1024 * 1024) throw projectFieldLimit();
      this.historyStore.append(scope, before, state, operation, source);
      if (revision === 0) this.db.prepare('INSERT INTO project_field_documents VALUES(?,?,?,?)').run(scope.key, scope.projectId, state.revision, raw);
      else if (!this.db.prepare('UPDATE project_field_documents SET revision=?,data=? WHERE scope=? AND project=? AND revision=?').run(state.revision, raw, scope.key, scope.projectId, revision).changes) throw projectFieldChanged();
      this.db.exec('COMMIT'); return state;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  field(scope: Scope, id: string | undefined, action: 'create' | 'update' | 'archive' | 'restore', input: any, validate?: (state: ProjectCustomState) => void) {
    return this.mutate(scope, input.revision, state => {
      const old = state.fields.find(f => f.id === id); if (action !== 'create' && !old) throw missing();
      if (old && old.archived !== (action === 'restore')) throw projectFieldChanged();
      if (action === 'archive' || action === 'restore') { old!.archived = action === 'archive'; return; }
      if (state.fields.some(f => f.id !== id && f.name.toLowerCase() === input.name.toLowerCase())) throw projectFieldChanged();
      if (action === 'create') {
        const field: ProjectCustomField = { id: randomUUID(), name: input.name, type: input.type, archived: false };
        if (field.type === 'single_select' || field.type === 'multi_select') field.options = input.options.map((name: string) => ({ id: randomUUID(), name, archived: false }));
        if (field.type === 'iteration') { field.iterations = input.iterations.map((p: any) => ({ id: randomUUID(), name: p.name, startDate: p.startDate, endDate: p.endDate, archived: false })); validateIterations(field.iterations!); }
        if (field.type === 'recurring_iteration') field.recurrence = projectRecurrenceInput(input.recurrence);
        if (field.type === 'formula') field.formula = parseProjectFormula(input.formula);
        this.uniqueOptions(field.options); state.fields.push(field); return;
      }
      if (input.recurrence !== undefined) throw projectFieldInvalid();
      if (input.formula !== undefined) { if (old!.type !== 'formula') throw projectFieldInvalid(); old!.formula = parseProjectFormula(input.formula); }
      if (input.options !== undefined) {
        if (old!.type !== 'single_select' && old!.type !== 'multi_select') throw projectFieldInvalid(); const options: ProjectFieldOption[] = input.options.map((o: any) => ({ id: o.id === null ? randomUUID() : o.id, name: o.name, archived: o.archived }));
        if (old!.options!.some(o => !options.some(n => n.id === o.id)) || options.some((o, i) => input.options[i].id !== null && !old!.options!.some(p => p.id === o.id))) throw projectFieldInvalid();
        this.uniqueOptions(options); old!.options = options;
      }
      if (input.iterations !== undefined) {
        if (old!.type !== 'iteration') throw projectFieldInvalid();
        const periods: ProjectIteration[] = input.iterations.map((p: any) => ({ id: p.id === null ? randomUUID() : p.id, name: p.name, startDate: p.startDate, endDate: p.endDate, archived: p.archived }));
        if (old!.iterations!.some(p => !periods.some(n => n.id === p.id)) || periods.some((p, i) => input.iterations[i].id !== null && !old!.iterations!.some(n => n.id === p.id))) throw projectFieldInvalid();
        validateIterations(periods); old!.iterations = periods;
      }
      old!.name = input.name;
    }, validate, 'field.' + action as ProjectFieldHistoryOperation);
  }
  required(scope: Scope, id: string, revision: number, required: boolean, validate: (state: ProjectCustomState) => void) {
    return this.mutate(scope, revision, state => {
      const field = state.fields.find(f => f.id === id); if (!field) throw missing(); if (field.archived && required) throw projectFieldChanged();
      if (field.type === 'formula') throw projectFormulaReadOnly();
      if (required) field.required = true; else delete field.required;
    }, validate, 'required');
  }
  default(scope: Scope, id: string, revision: number, value: unknown, validate: (state: ProjectCustomState) => void) {
    return this.mutate(scope, revision, state => {
      const field = state.fields.find(f => f.id === id); if (!field) throw missing(); if (field.archived) throw projectFieldChanged();
      if (field.type === 'formula') throw projectFormulaReadOnly();
      if (value === null) delete field.defaultValue; else field.defaultValue = projectFieldValue(field, value, true);
    }, validate, 'default');
  }
  initializeDefaults(scope: Scope, revision: number, card: Omit<ProjectFieldCard, 'values'>, validate: (state: ProjectCustomState) => void) {
    return this.mutate(scope, revision, state => {
      const old = state.cards[card.id]; if (old && (old.number !== card.number || old.kind !== card.kind)) throw projectFieldChanged();
      const values = { ...old?.values };
      const cleared = new Set(old?.cleared ?? (old ? state.fields.filter(f => values[f.id] === undefined).map(f => f.id) : []));
      for (const field of state.fields) if (!field.archived && field.defaultValue !== undefined && values[field.id] === undefined) values[field.id] = projectFieldValue(field, field.defaultValue, true);
      for (const id of cleared) if (values[id] !== undefined) cleared.delete(id);
      projectRequiredValues(state.fields, values);
      state.cards[card.id] = { id: card.id, number: card.number, kind: card.kind, values, cleared: [...cleared].sort() };
    }, validate, 'initialize-defaults');
  }
  private uniqueOptions(options?: ProjectFieldOption[]) { if (options && (new Set(options.map(o => o.id)).size !== options.length || new Set(options.map(o => o.name.toLowerCase())).size !== options.length)) throw projectFieldInvalid(); }
  private applyValues(state: ProjectCustomState, card: Omit<ProjectFieldCard, 'values'>, patch: Record<string, unknown>) {
    const old = state.cards[card.id]; if (old && (old.number !== card.number || old.kind !== card.kind)) throw projectFieldChanged();
    const values = { ...old?.values };
    const cleared = new Set(old?.cleared ?? (old ? state.fields.filter(f => values[f.id] === undefined).map(f => f.id) : []));
    for (const [id, value] of Object.entries(patch)) { const field = state.fields.find(f => f.id === id); if (!field) throw missing(); if (field.archived) throw projectFieldChanged(); if (field.type === 'formula') throw projectFormulaReadOnly(); if (value === null || field.type === 'multi_select' && Array.isArray(value) && !value.length) { delete values[id]; cleared.add(id); } else { values[id] = projectFieldValue(field, value, true); cleared.delete(id); } }
    projectRequiredValues(state.fields, values);
    state.cards[card.id] = { id: card.id, number: card.number, kind: card.kind, values, cleared: [...cleared].sort() };
  }
  values(scope: Scope, revision: number, card: Omit<ProjectFieldCard, 'values'>, patch: Record<string, unknown>, validate?: (state: ProjectCustomState) => void) {
    return this.mutate(scope, revision, state => this.applyValues(state, card, patch), validate, 'values');
  }
  valuesBatch(scope: Scope, revision: number, changes: Array<{ card: Omit<ProjectFieldCard, 'values'>; values: Record<string, unknown> }>, validate?: (state: ProjectCustomState) => void) {
    if (!changes.length || changes.length > 20 || new Set(changes.map(c => c.card.id)).size !== changes.length || new Set(changes.map(c => c.card.number)).size !== changes.length) throw projectFieldInvalid();
    return this.mutate(scope, revision, state => { for (const change of changes) this.applyValues(state, change.card, change.values); }, validate, 'values-batch');
  }
  automation(scope: Scope): ProjectAutomationPolicy | undefined {
    const row = this.db.prepare('SELECT data FROM project_field_automations WHERE scope=? AND project=?').get(scope.key, scope.projectId); return row ? JSON.parse(String(row.data)) : undefined;
  }
  configureAutomation(scope: Scope, revision: number, fieldRevision: number, input: Omit<ProjectAutomationPolicy, 'revision'>) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.automation(scope), state = this.get(scope);
      if ((old?.revision || 0) !== revision || state.revision !== fieldRevision || old && (old.actor !== input.actor || old.stream !== input.stream || old.epoch !== input.epoch)) throw projectFieldChanged();
      if (!Number.isSafeInteger(input.actor) || input.actor <= 0 || !/^[a-f0-9]{64}$/.test(input.stream) || !/^[A-Z2-7]{26}$/.test(input.epoch) || !Number.isSafeInteger(input.after) || input.after < 0 || typeof input.enabled !== 'boolean' || typeof input.defaults !== 'boolean' || !Array.isArray(input.iterations) || input.iterations.length > 20 || new Set(input.iterations).size !== input.iterations.length || !input.defaults && !input.iterations.length && !input.assignee) throw projectFieldInvalid();
      if (input.assignee !== undefined) projectAssignee(input.assignee);
      for (const id of input.iterations) { projectFieldId(id); const field = state.fields.find(f => f.id === id); if (!field || field.archived || !['iteration', 'recurring_iteration'].includes(field.type)) throw projectFieldInvalid(); }
      const next = { ...input, after: old?.after ?? input.after, revision: revision + 1 };
      this.db.prepare('INSERT INTO project_field_automations VALUES(?,?,?) ON CONFLICT(scope,project) DO UPDATE SET data=excluded.data').run(scope.key, scope.projectId, JSON.stringify(next)); this.db.exec('COMMIT'); return next;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  pendingAutomation(scope: Scope): ProjectAutomationReceipt | undefined {
    const row = this.db.prepare(`SELECT data FROM project_field_automation_receipts receipt WHERE scope=? AND project=? AND status IN ('applied','unknown') AND NOT ${projectRecoveryCoveredReceipt('fixed', 'receipt')} LIMIT 1`).get(scope.key, scope.projectId); return row ? JSON.parse(String(row.data)) : undefined;
  }
  applyAutomationEvent(scope: Scope, expected: ProjectAutomationPolicy, revision: number, event: { key: string; ordinal: number; nativeRevision: string; assignment?: ProjectAssigneeIntent }, target: Omit<ProjectFieldCard, 'values'> | 'ignored' | 'stale', patch: (state: ProjectCustomState) => Record<string, unknown>, validate: (state: ProjectCustomState) => void) {
    let receipt!: ProjectAutomationReceipt;
    const state = this.mutate(scope, revision, state => {
      const rule = this.automation(scope);
      if (!rule?.enabled || JSON.stringify(rule) !== JSON.stringify(expected) || this.pendingAutomation(scope) || event.ordinal !== rule.after + 1 || !/^[a-f0-9]{64}$/.test(event.key) || !/^[a-f0-9]{64}$/.test(event.nativeRevision)) throw projectFieldChanged();
      const needsAssignment = !!rule.assignee && typeof target !== 'string';
      if (needsAssignment !== !!event.assignment || event.assignment && (typeof target === 'string' || !validProjectAssigneeIntent(event.assignment, rule.assignee!, target))) throw projectFieldChanged();
      const values = typeof target === 'string' ? {} : patch(state), changed = Object.keys(values).length > 0;
      if (typeof target !== 'string' && changed) this.applyValues(state, target, values);
      receipt = { key: event.key, ordinal: event.ordinal, status: typeof target === 'string' ? target : changed || needsAssignment ? 'applied' : 'unchanged', ruleRevision: rule.revision, fieldRevision: state.revision + (changed ? 1 : 0), nativeRevision: event.nativeRevision, ...(event.assignment ? { assignment: event.assignment } : {}) };
      this.db.prepare('INSERT INTO project_field_automation_receipts VALUES(?,?,?,?,?)').run(scope.key, scope.projectId, event.key, receipt.status, JSON.stringify(receipt));
      this.db.prepare('UPDATE project_field_automations SET data=? WHERE scope=? AND project=?').run(JSON.stringify({ ...rule, after: event.ordinal }), scope.key, scope.projectId);
      return changed;
    }, validate, 'automation.values', { actor: expected.actor, ruleRevision: expected.revision, eventKey: event.key, eventOrdinal: event.ordinal, nativeRevision: event.nativeRevision });
    return { state, receipt };
  }
  finishAutomation(scope: Scope, receipt: ProjectAutomationReceipt, verified: boolean, assignmentResult?: ProjectAssigneeProof) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT data FROM project_field_automation_receipts WHERE scope=? AND project=? AND key=?').get(scope.key, scope.projectId, receipt.key), rule = this.automation(scope);
      if (!row || String(row.data) !== JSON.stringify(receipt) || receipt.status !== 'applied' || verified && (!rule?.enabled || rule.revision !== receipt.ruleRevision || this.revision(scope) !== receipt.fieldRevision)) throw projectFieldChanged();
      if (verified && receipt.assignment && (!assignmentResult || typeof assignmentResult.applied !== 'boolean' || !validProjectAssigneeIDs(assignmentResult.assigneeIds) || !/^[a-f0-9]{64}$/.test(assignmentResult.nativeRevision) || assignmentResult.applied && (assignmentResult.assigneeIds.length !== 1 || assignmentResult.assigneeIds[0] !== receipt.assignment.assignee_id))) throw projectFieldChanged();
      const next = { ...receipt, status: verified ? 'verified' : 'unknown', ...(assignmentResult ? { assignmentResult } : {}) };
      this.db.prepare('UPDATE project_field_automation_receipts SET status=?,data=? WHERE scope=? AND project=? AND key=?').run(next.status, JSON.stringify(next), scope.key, scope.projectId, receipt.key); this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  acknowledgeAutomation(scope: Scope, key: string, fieldRevision: number, ruleRevision: number, nativeRevision: string, assignment?: ProjectAssigneeObservation) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const receipt = this.pendingAutomation(scope), rule = this.automation(scope);
      if (!receipt || receipt.key !== key || !rule || rule.revision !== ruleRevision || this.revision(scope) !== fieldRevision || !/^[a-f0-9]{64}$/.test(nativeRevision)) throw projectFieldChanged();
      if (receipt.assignment && (!assignment || typeof assignment.memberPresent !== 'boolean' || !validProjectAssigneeIDs(assignment.assigneeIds, true))) throw projectFieldChanged();
      const next: ProjectAutomationReceipt = { ...receipt, status: 'acknowledged', resolution: { priorStatus: receipt.status as 'applied' | 'unknown', fieldRevision, nativeRevision, actor: rule.actor, originalAuthorizationCertified: false, ...(assignment ? { assignment } : {}) } };
      this.db.prepare("UPDATE project_field_automation_receipts SET status='acknowledged',data=? WHERE scope=? AND project=? AND key=?").run(JSON.stringify(next), scope.key, scope.projectId, key); this.db.exec('COMMIT'); return next;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
}
