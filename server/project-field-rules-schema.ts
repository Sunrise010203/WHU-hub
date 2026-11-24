import type { DatabaseSync } from 'node:sqlite';
import { PortalError } from './domain';

const unavailable = () => new PortalError(409, 'PROJECT_FIELD_RULE_SCHEMA_UNAVAILABLE', '字段规则持久结构不完整；不会重建或跳过规则。');
const tables = [
  'CREATE TABLE project_field_rule_policies(scope TEXT NOT NULL,project INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project))',
  'CREATE TABLE project_field_rule_receipts(scope TEXT NOT NULL,project INTEGER NOT NULL,key TEXT NOT NULL,status TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project,key))'
];
const names = ['project_field_rule_policies', 'project_field_rule_receipts'];
const triggers = (['old', 'rules'] as const).flatMap(engine => (['INSERT', 'UPDATE'] as const).map(action => {
  const target = engine === 'old' ? 'project_field_automations' : names[0], other = engine === 'old' ? names[0] : 'project_field_automations', receipts = engine === 'old' ? names[1] : 'project_field_automation_receipts';
  const name = 'project_field_rule_' + engine + '_' + action.toLowerCase();
  return { name, sql: `CREATE TRIGGER ${name} BEFORE ${action} ON ${target}
    WHEN json_extract(NEW.data,'$.enabled')=1 AND (
      EXISTS(SELECT 1 FROM ${other} p WHERE p.scope=NEW.scope AND p.project=NEW.project AND json_extract(p.data,'$.enabled')=1) OR
      EXISTS(SELECT 1 FROM ${receipts} r WHERE r.scope=NEW.scope AND r.project=NEW.project AND r.status IN ('applied','unknown')))
    BEGIN SELECT RAISE(ABORT,'project field automation engines conflict'); END` };
}));
const normalized = (sql: string) => sql.replace(/\s+/g, ' ').trim();

export const projectFieldRuleSchemaObjects = [...names.map((name, i) => ({ name, sql: tables[i], type: 'table' })), ...triggers.map(t => ({ ...t, type: 'trigger' }))];

// Called only within the field owner's installation transaction. Never repair schema 3.
export function installProjectFieldRules(db: DatabaseSync, upgrade: boolean, replacements?: ReadonlyMap<string, string>) {
  const objects = projectFieldRuleSchemaObjects;
  if (upgrade) {
    if (objects.some(o => db.prepare('SELECT name FROM sqlite_master WHERE name=?').get(o.name))) throw unavailable();
    for (const object of objects) db.exec(object.sql);
    db.exec('UPDATE project_field_origin SET version=3 WHERE id=1');
  }
  for (const object of objects) {
    const row = db.prepare('SELECT type,sql FROM sqlite_master WHERE name=?').get(object.name);
    if (!row || row.type !== object.type || normalized(String(row.sql)) !== normalized(replacements?.get(object.name) ?? object.sql)) throw unavailable();
  }
  for (const name of ['project_field_automations', 'project_field_automation_receipts']) if (!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name)) throw unavailable();
}
