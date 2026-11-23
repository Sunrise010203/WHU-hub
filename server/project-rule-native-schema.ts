import type { DatabaseSync } from 'node:sqlite';
import { PortalError } from './domain';

const unavailable = () => new PortalError(409, 'PROJECT_FIELD_RULE_NATIVE_SCHEMA_UNAVAILABLE', '原生规则收据保护不完整；不会忽略意图或修复后继续派发。');
const proof = `(json_type(NEW.data,'$.assignmentResult') IS NOT 'object' OR (json_type(NEW.data,'$.assignmentResult.applied') IS NOT 'true' AND json_type(NEW.data,'$.assignmentResult.applied') IS NOT 'false') OR json_type(NEW.data,'$.assignmentResult.assigneeIds') IS NOT 'array' OR json_array_length(json_extract(NEW.data,'$.assignmentResult.assigneeIds'))<1 OR json_type(NEW.data,'$.assignmentResult.nativeRevision') IS NOT 'text' OR length(json_extract(NEW.data,'$.assignmentResult.nativeRevision')) IS NOT 64 OR json_extract(NEW.data,'$.assignmentResult.nativeRevision') GLOB '*[^a-f0-9]*')`;
const observation = `(json_type(NEW.data,'$.resolution.assignment') IS NOT 'object' OR json_type(NEW.data,'$.resolution.assignment.assigneeIds') IS NOT 'array' OR (json_type(NEW.data,'$.resolution.assignment.memberPresent') IS NOT 'true' AND json_type(NEW.data,'$.resolution.assignment.memberPresent') IS NOT 'false'))`;
const invalid = `(json_type(NEW.data,'$.assignment') IS NOT 'object' OR NEW.status IS NOT json_extract(NEW.data,'$.status') OR NEW.status NOT IN ('applied','unknown','verified','acknowledged') OR NEW.status='verified' AND ${proof} OR NEW.status='acknowledged' AND ${observation})`;
const triggers = [
  { name: 'project_field_rule_native_insert', sql: `CREATE TRIGGER project_field_rule_native_insert BEFORE INSERT ON project_field_rule_receipts WHEN json_type(NEW.data,'$.assignment') IS NOT NULL AND ${invalid} BEGIN SELECT RAISE(ABORT,'native rule observation required'); END` },
  { name: 'project_field_rule_native_update', sql: `CREATE TRIGGER project_field_rule_native_update BEFORE UPDATE ON project_field_rule_receipts WHEN (json_type(OLD.data,'$.assignment') IS NOT NULL OR json_type(NEW.data,'$.assignment') IS NOT NULL) AND (${invalid} OR json_extract(NEW.data,'$.assignment') IS NOT json_extract(OLD.data,'$.assignment') OR json_type(OLD.data,'$.assignmentResult') IS NOT NULL AND json_extract(NEW.data,'$.assignmentResult') IS NOT json_extract(OLD.data,'$.assignmentResult')) BEGIN SELECT RAISE(ABORT,'native rule observation required'); END` }
];
const normalized = (sql: string) => sql.replace(/\s+/g, ' ').trim();
// Runs in the field owner's installation transaction; old prepared connections also see these guards.
export function installProjectRuleNativeActions(db: DatabaseSync, upgrade: boolean) {
  if (upgrade) {
    if (triggers.some(t => db.prepare('SELECT name FROM sqlite_master WHERE name=?').get(t.name))) throw unavailable();
    for (const t of triggers) db.exec(t.sql);
    db.exec('UPDATE project_field_origin SET version=4 WHERE id=1');
  }
  for (const t of triggers) { const r = db.prepare('SELECT type,sql FROM sqlite_master WHERE name=?').get(t.name); if (!r || r.type !== 'trigger' || normalized(String(r.sql)) !== normalized(t.sql)) throw unavailable(); }
}
