import type { DatabaseSync } from 'node:sqlite';
import { PortalError } from './domain';

const unavailable = () => new PortalError(409, 'PROJECT_AUTOMATION_HANDOFF_BINDING_SCHEMA_UNAVAILABLE', '双引擎交接身份保护不完整；不会隐式同步执行身份。');
const objects = (['fixed', 'generic'] as const).flatMap(engine => (['INSERT', 'UPDATE'] as const).map(action => {
  const table = engine === 'fixed' ? 'project_field_automations' : 'project_field_rule_policies', other = engine === 'fixed' ? 'project_field_rule_policies' : 'project_field_automations', name = 'project_automation_handoff_binding_' + engine + '_' + action.toLowerCase();
  return { name, sql: `CREATE TRIGGER ${name} BEFORE ${action} ON ${table} WHEN json_extract(NEW.data,'$.enabled')=1 AND EXISTS(SELECT 1 FROM ${other} p WHERE p.scope=NEW.scope AND p.project=NEW.project AND json_extract(p.data,'$.actor') IS NOT json_extract(NEW.data,'$.actor')) AND (EXISTS(SELECT 1 FROM project_rule_handoff_records h WHERE h.scope=NEW.scope AND h.project=NEW.project AND h.status='accepted') OR EXISTS(SELECT 1 FROM project_automation_handoff_records h WHERE h.scope=NEW.scope AND h.project=NEW.project AND h.status='accepted')) BEGIN SELECT RAISE(ABORT,'project automation handoff changed'); END` };
}));
const normalized = (sql: string) => sql.replace(/\s+/g, ' ').trim();
export function installProjectAutomationHandoffBinding(db: DatabaseSync, upgrade: boolean) {
  if (upgrade) {
    if (objects.some(o => db.prepare('SELECT name FROM sqlite_master WHERE name=?').get(o.name))) throw unavailable();
    for (const o of objects) db.exec(o.sql);
    db.exec('UPDATE project_field_origin SET version=7 WHERE id=1');
  }
  for (const o of objects) { const r = db.prepare('SELECT type,sql FROM sqlite_master WHERE name=?').get(o.name); if (!r || r.type !== 'trigger' || normalized(String(r.sql)) !== normalized(o.sql)) throw unavailable(); }
}
