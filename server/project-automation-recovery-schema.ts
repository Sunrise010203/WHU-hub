import type { DatabaseSync } from 'node:sqlite';
import { PortalError } from './domain';

const unavailable = () => new PortalError(409, 'PROJECT_AUTOMATION_RECOVERY_SCHEMA_UNAVAILABLE', '管理员恢复持久保护不完整；不会重建或静默接管。');
const changed = "SELECT RAISE(ABORT,'project automation recovery changed');";
const prepared = (row: 'NEW' | 'OLD') => `EXISTS(SELECT 1 FROM project_automation_recovery_records r WHERE r.scope=${row}.scope AND r.project=${row}.project AND r.status='prepared')`;
const policies = [['fixed', 'project_field_automations'], ['generic', 'project_field_rule_policies']] as const;
const receipts = [['fixed', 'project_field_automation_receipts'], ['generic', 'project_field_rule_receipts']] as const;
const handoffs = [['fixed', 'project_automation_handoff_records'], ['generic', 'project_rule_handoff_records']] as const;
const currentPolicy = (table: string) => `(SELECT p.data FROM ${table} p WHERE p.scope=NEW.scope AND p.project=NEW.project)`;
const snapshot = (table: string, pending: boolean) => `(SELECT json_group_array(json(data)) FROM (SELECT data FROM ${table} WHERE scope=NEW.scope AND project=NEW.project AND ${pending ? "status IN ('applied','unknown') ORDER BY key" : "status='offered' ORDER BY id"}))`;
const native = (p: string) => `(json_type(NEW.data,'${p}') IS 'text' AND length(json_extract(NEW.data,'${p}'))=64 AND json_extract(NEW.data,'${p}') NOT GLOB '*[^a-f0-9]*')`;
const identity = (p: string) => `(json_type(NEW.data,'${p}.id') IS 'integer' AND json_extract(NEW.data,'${p}.id')>0 AND json_extract(NEW.data,'${p}.id')<9007199254740991 AND json_type(NEW.data,'${p}.login') IS 'text' AND length(json_extract(NEW.data,'${p}.login'))>0)`;
export const projectAutomationRecoverySchemaObjects = [
  { name: 'project_automation_recovery_records', type: 'table', sql: 'CREATE TABLE project_automation_recovery_records(scope TEXT NOT NULL,project INTEGER NOT NULL,id TEXT NOT NULL,status TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project,id))' },
  { name: 'project_automation_recovery_open', type: 'index', sql: "CREATE UNIQUE INDEX project_automation_recovery_open ON project_automation_recovery_records(scope,project) WHERE status='prepared'" },
  ...policies.flatMap(([engine, table]) => (['INSERT', 'UPDATE', 'DELETE'] as const).map(action => ({ name: `project_automation_recovery_${engine}_${action.toLowerCase()}`, type: 'trigger', sql: `CREATE TRIGGER project_automation_recovery_${engine}_${action.toLowerCase()} BEFORE ${action} ON ${table} WHEN ${action === 'DELETE' ? prepared('OLD') : action === 'INSERT' ? prepared('NEW') : `(${prepared('OLD')} OR ${prepared('NEW')}) AND NOT (NEW.scope IS OLD.scope AND NEW.project IS OLD.project AND EXISTS(SELECT 1 FROM project_automation_recovery_records r WHERE r.scope=NEW.scope AND r.project=NEW.project AND r.status='prepared' AND json_extract(r.data,'$.policies.${engine}') IS OLD.data AND json_extract(r.data,'$.pausedPolicies.${engine}') IS NEW.data AND NEW.data IS NOT OLD.data))`} BEGIN ${changed} END` }))),
  ...[...receipts.map(([engine, table]) => [`${engine}_receipt`, table] as const), ...handoffs.map(([engine, table]) => [`${engine}_handoff`, table] as const)].flatMap(([name, table]) => (['INSERT', 'UPDATE', 'DELETE'] as const).map(action => ({ name: `project_automation_recovery_${name}_${action.toLowerCase()}`, type: 'trigger', sql: `CREATE TRIGGER project_automation_recovery_${name}_${action.toLowerCase()} BEFORE ${action} ON ${table} WHEN ${action === 'INSERT' ? prepared('NEW') : action === 'DELETE' ? prepared('OLD') : `${prepared('NEW')} OR ${prepared('OLD')}`} BEGIN ${changed} END` }))),
  { name: 'project_automation_recovery_insert', type: 'trigger', sql: `CREATE TRIGGER project_automation_recovery_insert BEFORE INSERT ON project_automation_recovery_records WHEN
    EXISTS(SELECT 1 FROM project_automation_recovery_records r WHERE r.scope=NEW.scope AND r.project=NEW.project AND (r.id=NEW.id OR r.status='prepared')) OR
    NEW.status IS NOT 'prepared' OR json_extract(NEW.data,'$.status') IS NOT NEW.status OR json_extract(NEW.data,'$.id') IS NOT NEW.id OR json_extract(NEW.data,'$.revision') IS NOT 1 OR json_type(NEW.data,'$.originalAuthorizationCertified') IS NOT 'false' OR json_type(NEW.data,'$.resolution') IS NOT NULL OR
    NOT ${identity('$.admin')} OR NOT ${identity('$.target')} OR NOT ${native('$.nativeRevision')} OR json_type(NEW.data,'$.reason') IS NOT 'text' OR length(trim(json_extract(NEW.data,'$.reason')))=0 OR length(CAST(json_extract(NEW.data,'$.reason') AS BLOB))>500 OR
    json_type(NEW.data,'$.fieldRevision') IS NOT 'integer' OR json_extract(NEW.data,'$.fieldRevision') IS NOT COALESCE((SELECT revision FROM project_field_documents WHERE scope=NEW.scope AND project=NEW.project),0) OR
    NOT (${policies.map(([, table]) => `EXISTS(SELECT 1 FROM ${table} p WHERE p.scope=NEW.scope AND p.project=NEW.project AND json_extract(p.data,'$.actor') IS NOT json_extract(NEW.data,'$.target.id'))`).join(' OR ')}) OR
    ${policies.map(([engine, table]) => `json_type(NEW.data,'$.policies.${engine}') IS NULL OR json_extract(NEW.data,'$.policies.${engine}') IS NOT ${currentPolicy(table)} OR json_type(NEW.data,'$.pausedPolicies.${engine}') IS NULL OR json_extract(NEW.data,'$.pausedPolicies.${engine}') IS NOT (SELECT CASE WHEN json_type(p.data,'$.enabled')='true' THEN json_set(p.data,'$.revision',json_extract(p.data,'$.revision')+1,'$.enabled',json('false')) ELSE p.data END FROM ${table} p WHERE p.scope=NEW.scope AND p.project=NEW.project)`).join(' OR ')} OR
    ${receipts.map(([engine, table]) => `json_extract(NEW.data,'$.pending.${engine}') IS NOT ${snapshot(table, true)}`).join(' OR ')} OR
    ${handoffs.map(([engine, table]) => `json_extract(NEW.data,'$.handoffs.${engine}') IS NOT ${snapshot(table, false)}`).join(' OR ')}
    BEGIN ${changed} END` },
  { name: 'project_automation_recovery_update', type: 'trigger', sql: `CREATE TRIGGER project_automation_recovery_update BEFORE UPDATE ON project_automation_recovery_records WHEN
    OLD.status IS NOT 'prepared' OR NEW.scope IS NOT OLD.scope OR NEW.project IS NOT OLD.project OR NEW.id IS NOT OLD.id OR NEW.status IS NOT 'cancelled' OR json_extract(NEW.data,'$.status') IS NOT NEW.status OR json_extract(NEW.data,'$.revision') IS NOT 2 OR
    json_remove(NEW.data,'$.revision','$.status','$.resolution') IS NOT json_remove(OLD.data,'$.revision','$.status','$.resolution') OR
    json_extract(NEW.data,'$.resolution.actor') IS NOT json_extract(OLD.data,'$.admin') OR json_type(NEW.data,'$.resolution.remainsPaused') IS NOT 'true' OR json_type(NEW.data,'$.resolution.originalAuthorizationCertified') IS NOT 'false' OR NOT ${native('$.resolution.nativeRevision')} OR
    json_type(NEW.data,'$.resolution.fieldRevision') IS NOT 'integer' OR json_extract(NEW.data,'$.resolution.fieldRevision') IS NOT COALESCE((SELECT revision FROM project_field_documents WHERE scope=NEW.scope AND project=NEW.project),0) OR
    ${policies.map(([engine, table]) => `json_extract(OLD.data,'$.pausedPolicies.${engine}') IS NOT ${currentPolicy(table)}`).join(' OR ')}
    BEGIN ${changed} END` },
  { name: 'project_automation_recovery_delete', type: 'trigger', sql: `CREATE TRIGGER project_automation_recovery_delete BEFORE DELETE ON project_automation_recovery_records BEGIN ${changed} END` }
];
const objects = projectAutomationRecoverySchemaObjects;
const normalized = (sql: string) => sql.replace(/\s+/g, ' ').trim();
// Installed and validated in the field owner's existing installation transaction.
export function installProjectAutomationRecovery(db: DatabaseSync, upgrade: boolean, replacements?: ReadonlyMap<string, string>) {
  if (upgrade) {
    if (objects.some(o => db.prepare('SELECT name FROM sqlite_master WHERE name=?').get(o.name))) throw unavailable();
    for (const o of objects) db.exec(o.sql);
    db.exec('UPDATE project_field_origin SET version=8 WHERE id=1');
  }
  for (const o of objects) { const r = db.prepare('SELECT type,sql FROM sqlite_master WHERE name=?').get(o.name); if (!r || r.type !== o.type || normalized(String(r.sql)) !== normalized(replacements?.get(o.name) ?? o.sql)) throw unavailable(); }
}
