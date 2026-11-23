import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fieldRuleFlags } from './project-field-rule-worker.test-fixture';

test('independent field-rule CLI rejects unknown arguments, missing flags, actors, scopes and unsafe storage without credential disclosure', () => {
  const base = { ...process.env, ...fieldRuleFlags, GITEA_URL: 'http://127.0.0.1:1', PROJECT_FIELD_RULE_REPOSITORY_ID: '1', PROJECT_FIELD_RULE_PROJECT_ID: '2', PROJECT_FIELD_RULE_ACTOR_ID: '4', PROJECT_FIELD_RULE_TOKEN: 'PRIVATE-CLI-SENTINEL', PROJECT_FIELD_RULE_SCOPES: 'write:user write:repository write:issue read:organization', PROJECT_EVENT_DB_PATH: path.resolve('.runtime/cli-test-events-unused.sqlite'), PROJECT_FIELDS_DB_PATH: path.resolve('.runtime/cli-test-fields-unused.sqlite') };
  const cases = [
    { args: ['--unknown'], env: {} }, { args: ['--status'], env: { WEB_PROJECTS_FIELD_RULES_ENABLED: 'false' } }, { args: ['--status'], env: { PROJECT_FIELD_RULE_ACTOR_ID: '0' } },
    { args: ['--configure'], env: { PROJECT_FIELD_RULE_SCOPES: 'all' } }, { args: ['--status'], env: { PROJECT_EVENT_DB_PATH: ':memory:' } },
    { args: ['--status'], env: { PROJECT_EVENT_DB_PATH: path.resolve('public/cli-unsafe-unused.sqlite') } }, { args: ['--status'], env: { PROJECT_EVENT_DB_PATH: base.PROJECT_FIELDS_DB_PATH } }
  ];
  for (const c of cases) {
    const p = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/project-field-rule-worker.ts', ...c.args], { env: { ...base, ...c.env }, encoding: 'utf8', timeout: 10000, windowsHide: true });
    assert.equal(p.status, 1, p.stderr); assert.equal(p.stdout, ''); assert.doesNotMatch(p.stderr, /PRIVATE-CLI|accessToken|sqlite|actor|127\.0\.0\.1/); assert.match(p.stderr, /Field rule worker stopped/);
  }
});
