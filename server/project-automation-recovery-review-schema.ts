import type { DatabaseSync } from 'node:sqlite';
import { PortalError } from './domain';

const unavailable = () => new PortalError(409, 'PROJECT_AUTOMATION_RECOVERY_REVIEW_SCHEMA_UNAVAILABLE', '管理员恢复核对保护不完整；不会重建或追认旧授权。');
const changed = "SELECT RAISE(ABORT,'project automation recovery review changed');";
const pending = "SELECT 'fixed' AS engine,value AS receipt FROM json_each(r.data,'$.pending.fixed') UNION ALL SELECT 'generic',value FROM json_each(r.data,'$.pending.generic')";
const assigned = `SELECT * FROM (${pending}) WHERE json_type(receipt,'$.assignment')='object'`;
const targets = `SELECT 0 AS target UNION SELECT json_extract(receipt,'$.assignment.target_id') FROM (${assigned})`;
const objects = [
  { name: 'project_automation_recovery_reviews', type: 'table', sql: 'CREATE TABLE project_automation_recovery_reviews(scope TEXT NOT NULL,project INTEGER NOT NULL,id TEXT NOT NULL,recovery TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project,id))' },
  { name: 'project_automation_recovery_review_insert', type: 'trigger', sql: `CREATE TRIGGER project_automation_recovery_review_insert BEFORE INSERT ON project_automation_recovery_reviews WHEN
    EXISTS(SELECT 1 FROM project_automation_recovery_reviews v WHERE v.scope=NEW.scope AND v.project=NEW.project AND v.id=NEW.id) OR json_extract(NEW.data,'$.id') IS NOT NEW.id OR json_extract(NEW.data,'$.recoveryId') IS NOT NEW.recovery OR
    json_type(NEW.data,'$.originalAuthorizationCertified') IS NOT 'false' OR json_type(NEW.data,'$.repeatsEffect') IS NOT 'false' OR
    json_type(NEW.data,'$.fieldRevision') IS NOT 'integer' OR json_extract(NEW.data,'$.fieldRevision') IS NOT COALESCE((SELECT revision FROM project_field_documents WHERE scope=NEW.scope AND project=NEW.project),0) OR
    json_extract(NEW.data,'$.fieldHead.revision') IS NOT json_extract(NEW.data,'$.fieldRevision') OR json_type(NEW.data,'$.fieldHead.hash') IS NOT 'text' OR length(json_extract(NEW.data,'$.fieldHead.hash')) IS NOT 64 OR json_extract(NEW.data,'$.fieldHead.hash') GLOB '*[^a-f0-9]*' OR
    EXISTS(SELECT 1 FROM project_field_history_baselines b WHERE b.scope=NEW.scope AND b.project=NEW.project AND b.head_hash IS NOT json_extract(NEW.data,'$.fieldHead.hash')) OR
    json_type(NEW.data,'$.contexts') IS NOT 'array' OR json_extract(NEW.data,'$.contexts[0].target_id') IS NOT 0 OR json_type(NEW.data,'$.assignments') IS NOT 'array' OR
    NOT EXISTS(SELECT 1 FROM project_automation_recovery_records r WHERE r.scope=NEW.scope AND r.project=NEW.project AND r.id=NEW.recovery AND r.status='prepared' AND json_extract(r.data,'$.revision') IS json_extract(NEW.data,'$.recoveryRevision') AND json_extract(r.data,'$.admin') IS json_extract(NEW.data,'$.admin') AND
      json_array_length(NEW.data,'$.contexts')=(SELECT COUNT(*) FROM (${targets})) AND json_array_length(NEW.data,'$.assignments')=(SELECT COUNT(*) FROM (${assigned})) AND
      NOT EXISTS(SELECT 1 FROM json_each(NEW.data,'$.contexts') c WHERE json_extract(c.value,'$.target_id') NOT IN (${targets}) OR json_type(c.value,'$.target_id') IS NOT 'integer' OR json_extract(c.value,'$.project_id') IS NOT NEW.project OR json_type(c.value,'$.complete') IS NOT 'true' OR json_type(c.value,'$.projects_write') IS NOT 'true' OR json_type(c.value,'$.exists') IS NOT 'true' OR json_extract(c.value,'$.repository_id') IS NOT json_extract(NEW.data,'$.contexts[0].repository_id')) AND
      NOT EXISTS(SELECT 1 FROM json_each(NEW.data,'$.contexts') GROUP BY json_extract(value,'$.target_id') HAVING COUNT(*)>1) AND
      NOT EXISTS(SELECT 1 FROM json_each(NEW.data,'$.assignments') a WHERE NOT EXISTS(SELECT 1 FROM (${assigned}) p WHERE p.engine=json_extract(a.value,'$.engine') AND json_extract(p.receipt,'$.key')=json_extract(a.value,'$.key') AND json_extract(a.value,'$.observation.memberPresent') IS EXISTS(SELECT 1 FROM json_each(NEW.data,'$.contexts') c,json_each(c.value,'$.members') m WHERE json_extract(c.value,'$.target_id')=json_extract(p.receipt,'$.assignment.target_id') AND json_extract(m.value,'$.id')=json_extract(p.receipt,'$.assignment.member_id') AND json_extract(m.value,'$.issue_id')=json_extract(p.receipt,'$.assignment.target_id')))) AND
      NOT EXISTS(SELECT 1 FROM json_each(NEW.data,'$.assignments') GROUP BY json_extract(value,'$.engine'),json_extract(value,'$.key') HAVING COUNT(*)>1)) OR
    EXISTS(SELECT 1 FROM json_each(NEW.data,'$.assignments') a WHERE json_type(a.value,'$.observation.memberPresent') NOT IN ('true','false') OR json_type(a.value,'$.observation.memberPresent') IS NULL OR json_type(a.value,'$.observation.assigneeIds') IS NOT 'array' OR json_array_length(a.value,'$.observation.assigneeIds')>50 OR EXISTS(SELECT 1 FROM json_each(a.value,'$.observation.assigneeIds') v WHERE v.type IS NOT 'integer' OR v.value<=0 OR v.value>=9007199254740991 OR EXISTS(SELECT 1 FROM json_each(a.value,'$.observation.assigneeIds') prior WHERE prior.key<v.key AND prior.value>=v.value)))
    BEGIN ${changed} END` },
  ...(['UPDATE', 'DELETE'] as const).map(action => ({ name: 'project_automation_recovery_review_' + action.toLowerCase(), type: 'trigger', sql: `CREATE TRIGGER project_automation_recovery_review_${action.toLowerCase()} BEFORE ${action} ON project_automation_recovery_reviews BEGIN ${changed} END` }))
];
const normalized = (sql: string) => sql.replace(/\s+/g, ' ').trim();
export function installProjectAutomationRecoveryReview(db: DatabaseSync, upgrade: boolean) {
  if (upgrade) {
    if (objects.some(o => db.prepare('SELECT name FROM sqlite_master WHERE name=?').get(o.name))) throw unavailable();
    for (const o of objects) db.exec(o.sql);
    db.exec('UPDATE project_field_origin SET version=9 WHERE id=1');
  }
  for (const o of objects) { const r = db.prepare('SELECT type,sql FROM sqlite_master WHERE name=?').get(o.name); if (!r || r.type !== o.type || normalized(String(r.sql)) !== normalized(o.sql)) throw unavailable(); }
}
