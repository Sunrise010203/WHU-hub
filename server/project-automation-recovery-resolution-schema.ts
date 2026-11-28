import type { DatabaseSync } from 'node:sqlite';
import { PortalError } from './domain';

const unavailable = () => new PortalError(409, 'PROJECT_AUTOMATION_RECOVERY_RESOLUTION_SCHEMA_UNAVAILABLE', '恢复逐项处理保护不完整；不会重建、重放或跳过未知事实。');
const changed = "SELECT RAISE(ABORT,'project automation recovery resolution changed');";
const items = (kind: 'pending' | 'handoffs') => `SELECT 'fixed' AS engine,value AS item FROM json_each(r.data,'$.${kind}.fixed') UNION ALL SELECT 'generic',value FROM json_each(r.data,'$.${kind}.generic')`;
const objects = [
  { name: 'project_automation_recovery_resolutions', type: 'table', sql: 'CREATE TABLE project_automation_recovery_resolutions(scope TEXT NOT NULL,project INTEGER NOT NULL,id TEXT NOT NULL,recovery TEXT NOT NULL,review TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project,id))' },
  { name: 'project_automation_recovery_resolution_review', type: 'index', sql: 'CREATE UNIQUE INDEX project_automation_recovery_resolution_review ON project_automation_recovery_resolutions(scope,project,review)' },
  { name: 'project_automation_recovery_resolution_insert', type: 'trigger', sql: `CREATE TRIGGER project_automation_recovery_resolution_insert BEFORE INSERT ON project_automation_recovery_resolutions WHEN
    EXISTS(SELECT 1 FROM project_automation_recovery_resolutions v WHERE v.scope=NEW.scope AND v.project=NEW.project AND (v.id=NEW.id OR v.review=NEW.review)) OR
    json_extract(NEW.data,'$.id') IS NOT NEW.id OR json_extract(NEW.data,'$.recoveryId') IS NOT NEW.recovery OR json_extract(NEW.data,'$.reviewId') IS NOT NEW.review OR
    json_type(NEW.data,'$.remainsPaused') IS NOT 'true' OR json_type(NEW.data,'$.originalAuthorizationCertified') IS NOT 'false' OR json_type(NEW.data,'$.repeatsEffect') IS NOT 'false' OR
    json_type(NEW.data,'$.reason') IS NOT 'text' OR length(trim(json_extract(NEW.data,'$.reason')))=0 OR length(CAST(json_extract(NEW.data,'$.reason') AS BLOB))>500 OR
    json_type(NEW.data,'$.fieldRevision') IS NOT 'integer' OR json_extract(NEW.data,'$.fieldRevision') IS NOT COALESCE((SELECT revision FROM project_field_documents WHERE scope=NEW.scope AND project=NEW.project),0) OR
    json_type(NEW.data,'$.pending') IS NOT 'array' OR json_type(NEW.data,'$.handoffs') IS NOT 'array' OR
    NOT EXISTS(SELECT 1 FROM project_automation_recovery_records r JOIN project_automation_recovery_reviews v ON v.scope=r.scope AND v.project=r.project AND v.recovery=r.id
      WHERE r.scope=NEW.scope AND r.project=NEW.project AND r.id=NEW.recovery AND r.status='prepared' AND json_extract(r.data,'$.revision') IS json_extract(NEW.data,'$.recoveryRevision') AND json_extract(r.data,'$.admin') IS json_extract(NEW.data,'$.admin') AND
      v.id=NEW.review AND v.rowid=(SELECT MAX(last.rowid) FROM project_automation_recovery_reviews last WHERE last.scope=r.scope AND last.project=r.project AND last.recovery=r.id) AND
      json_extract(v.data,'$.recoveryRevision') IS json_extract(NEW.data,'$.recoveryRevision') AND json_extract(v.data,'$.admin') IS json_extract(NEW.data,'$.admin') AND json_extract(v.data,'$.fieldRevision') IS json_extract(NEW.data,'$.fieldRevision') AND json_extract(v.data,'$.fieldHead') IS json_extract(NEW.data,'$.fieldHead') AND
      (EXISTS(SELECT 1 FROM project_field_history_baselines b WHERE b.scope=r.scope AND b.project=r.project AND b.head_revision=json_extract(NEW.data,'$.fieldRevision') AND b.head_hash=json_extract(NEW.data,'$.fieldHead.hash')) OR
        json_extract(NEW.data,'$.fieldRevision')=0 AND NOT EXISTS(SELECT 1 FROM project_field_history_baselines b WHERE b.scope=r.scope AND b.project=r.project) AND NOT EXISTS(SELECT 1 FROM project_field_documents d WHERE d.scope=r.scope AND d.project=r.project) AND NOT EXISTS(SELECT 1 FROM project_field_history_events e WHERE e.scope=r.scope AND e.project=r.project)) AND
      json_extract(NEW.data,'$.pending') IS (SELECT json_group_array(json_object('engine',engine,'key',json_extract(item,'$.key'),'action','preserve-current-no-replay')) FROM (${items('pending')})) AND
      json_extract(NEW.data,'$.handoffs') IS (SELECT json_group_array(json_object('engine',engine,'id',json_extract(item,'$.id'),'revision',json_extract(item,'$.revision'),'action','supersede-for-recovery')) FROM (${items('handoffs')})))
    BEGIN ${changed} END` },
  ...(['UPDATE', 'DELETE'] as const).map(action => ({ name: 'project_automation_recovery_resolution_' + action.toLowerCase(), type: 'trigger', sql: `CREATE TRIGGER project_automation_recovery_resolution_${action.toLowerCase()} BEFORE ${action} ON project_automation_recovery_resolutions BEGIN ${changed} END` }))
];
const normalized = (sql: string) => sql.replace(/\s+/g, ' ').trim();
export function installProjectAutomationRecoveryResolution(db: DatabaseSync, upgrade: boolean) {
  if (upgrade) {
    if (objects.some(o => db.prepare('SELECT name FROM sqlite_master WHERE name=?').get(o.name))) throw unavailable();
    for (const o of objects) db.exec(o.sql);
    db.exec('UPDATE project_field_origin SET version=10 WHERE id=1');
  }
  for (const o of objects) { const r = db.prepare('SELECT type,sql FROM sqlite_master WHERE name=?').get(o.name); if (!r || r.type !== o.type || normalized(String(r.sql)) !== normalized(o.sql)) throw unavailable(); }
}
