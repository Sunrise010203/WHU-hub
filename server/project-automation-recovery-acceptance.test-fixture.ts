import type { DatabaseSync } from 'node:sqlite';
import { projectFieldRuleSchemaObjects } from './project-field-rules-schema';
import { projectRuleHandoffSchemaObjects } from './project-rule-handoff-schema';
import { projectAutomationHandoffSchemaObjects } from './project-automation-handoff-schema';
import { projectAutomationRecoverySchemaObjects } from './project-automation-recovery-schema';
import { projectRecoveryAcceptanceReplacements } from './project-automation-recovery-acceptance-schema';

// Tests must recreate a real pre-v11 schema, not merely lower its stamp while leaving new guards installed.
export function removeRecoveryAcceptanceForLegacyFixture(db: DatabaseSync) {
  for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_automation_recovery_accept%' ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`);
  for (const o of [...projectFieldRuleSchemaObjects, ...projectRuleHandoffSchemaObjects, ...projectAutomationHandoffSchemaObjects, ...projectAutomationRecoverySchemaObjects]) if (projectRecoveryAcceptanceReplacements.has(o.name) && db.prepare('SELECT name FROM sqlite_master WHERE name=?').get(o.name)) { db.exec('DROP TRIGGER ' + o.name); db.exec(o.sql); }
}
