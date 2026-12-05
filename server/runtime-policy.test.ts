import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { databaseInventory, FEATURE_DEPENDENCIES, FEATURE_FLAGS } from '../ops/runtime-policy';
import { preflight } from '../scripts/production-preflight';

export const productionFixture = () => ({ NODE_ENV: 'production', MODE: 'gitea', PORTAL_ORIGIN: 'https://forge.example.edu', GITEA_URL: 'https://git.example.edu', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 's'.repeat(32), SECURITY_DB_PATH: '/data/security.sqlite', CAMPUS_DB_PATH: '/data/campus.sqlite', METRICS_TOKEN: 'm'.repeat(40), MAINTENANCE_MODE: 'false', AGENT_ENABLED: 'false', PORTAL_IMAGE: `registry.invalid/portal@sha256:${'a'.repeat(64)}` });

test('C preflight catches missing lifecycle and organization stores without creating directories', () => {
  const base = productionFixture(); assert.equal(preflight(base).ok, true);
  for (const additions of [
    { WEB_REPOSITORY_LIFECYCLE_ENABLED: 'true' },
    { WEB_ORGANIZATION_WRITE_ENABLED: 'true', WEB_ORGANIZATION_READ_ENABLED: 'true' },
    { WEB_PROJECT_CARD_PLACEMENT_ENABLED: 'true' },
    { WEB_COPILOT_AGENT_ENABLED: 'true' },
    { WEB_BINARY_WRITE_ENABLED: 'true' },
    { WEB_FORK_REVIEW_WRITE_ENABLED: 'true' },
    { PAGES_ORIGIN: 'https://pages.example.edu' },
    { WEB_ORGANIZATION_READ_ENABLED: 'TRUE' },
    { WEB_NOT_REVIEWED_ENABLED: 'false' },
  ]) assert.equal(preflight({ ...base, ...additions }).ok, false, JSON.stringify(additions));
  assert.equal(preflight({ ...base, WEB_REPOSITORY_LIFECYCLE_ENABLED: 'true', REPOSITORY_LIFECYCLE_DB_PATH: '/data/lifecycle.sqlite', WEB_ORGANIZATION_WRITE_ENABLED: 'true', WEB_ORGANIZATION_READ_ENABLED: 'true', ORGANIZATION_DB_PATH: '/data/invitations.sqlite', PAGES_ORIGIN: 'https://pages.example.edu', PAGES_READ_TOKEN: 'r'.repeat(40) }).ok, true);
  assert.equal(preflight({ ...base, WEB_VSIX_WORKBENCH_ENABLED: 'true', WEB_VSIX_SIGNALS_ENABLED: 'true' }).ok, true);
  assert.equal(preflight({ ...base, WEB_COPILOT_AGENT_ENABLED: 'true', COPILOT_AGENT_DB_PATH: '/data/copilot-agent.sqlite' }).ok, true);
});

test('C production dependencies fail closed for each write/read pair', () => {
  for (const [write, read] of FEATURE_DEPENDENCIES) {
    const env = { ...productionFixture(), [write]: 'true', [read]: 'false' };
    assert.equal(preflight(env).ok, false, `${write} without ${read}`);
  }
});

test('production preflight rejects automation settings that runtime will refuse', () => {
  const base = productionFixture();
  const enabled = { ...base, AUTOMATION_TOKEN: 'fixture-automation-token', AUTOMATION_WEBHOOK_SECRET: 'fixture-webhook-secret-'.repeat(2), AUTOMATION_REPO_IDS: '1,2' };
  assert.equal(preflight(base).ok, true);
  assert.equal(preflight(enabled).ok, true);
  for (const [label, changes] of [
    ['whitespace token', { AUTOMATION_TOKEN: 'fixture token' }],
    ['oversized token', { AUTOMATION_TOKEN: 't'.repeat(4097) }],
    ['control character in secret', { AUTOMATION_WEBHOOK_SECRET: enabled.AUTOMATION_WEBHOOK_SECRET + '\n' }],
    ['oversized secret', { AUTOMATION_WEBHOOK_SECRET: 's'.repeat(257) }],
    ['duplicate repositories', { AUTOMATION_REPO_IDS: '1,1' }],
    ['unsafe integer ID', { AUTOMATION_REPO_IDS: '9007199254740992' }],
    ['oversized allowlist', { AUTOMATION_REPO_IDS: Array.from({ length: 101 }, (_, i) => i + 1).join(',') }],
    ['non-canonical allowlist', { AUTOMATION_REPO_IDS: '1,,2' }],
  ] as const) {
    const result = preflight({ ...enabled, ...changes });
    assert.equal(result.ok, false, label);
    assert.equal(JSON.stringify(result).includes('fixture-webhook-secret'), false);
  }
});

test('C inventories retained journals with disabled flags and rejects collisions or path escapes', () => {
  const base = { ...productionFixture(), REPOSITORY_LIFECYCLE_DB_PATH: '/data/lifecycle.sqlite', WEB_REPOSITORY_LIFECYCLE_ENABLED: 'false', ORGANIZATION_DB_PATH: '/data/invitations.sqlite', AGENT_DB_PATH: '/data/agent.sqlite' };
  assert.equal(databaseInventory(base).length, 5); assert.equal(preflight(base).ok, true);
  for (const path of [':memory:', '.runtime/store.sqlite', '/app/public/db', '/data/../data/security.sqlite', '/data/security.sqlite-wal', '/data/security.sqlite', '/data/security.sqlite/child', '/data/', '/data']) {
    assert.equal(preflight({ ...base, ORGANIZATION_DB_PATH: path }).ok, false, path);
  }
  assert.ok(!JSON.stringify(preflight({ ...base, PAGES_READ_TOKEN: 'do-not-echo-secret' })).includes('do-not-echo-secret'));
});

test('production preflight requires separate values across configured service credentials', () => {
  const distinct = {
    ...productionFixture(),
    GITEA_CLIENT_SECRET: 'fixture-oauth-secret-'.repeat(2),
    AI_BASE_URL: 'https://model.example.edu/v1', AI_MODEL: 'fixture-model', AI_API_KEY: 'fixture-model-key',
    METRICS_TOKEN: 'fixture-metrics-token-'.repeat(2),
    AUTOMATION_TOKEN: 'fixture-automation-token-'.repeat(2),
    AUTOMATION_WEBHOOK_SECRET: 'fixture-webhook-master-'.repeat(2), AUTOMATION_REPO_IDS: '1',
  };
  assert.equal(preflight(distinct).ok, true);
  for (const [label, changes, shared] of [
    ['metrics and automation', { AUTOMATION_TOKEN: distinct.METRICS_TOKEN }, distinct.METRICS_TOKEN],
    ['OAuth and webhook', { AUTOMATION_WEBHOOK_SECRET: distinct.GITEA_CLIENT_SECRET }, distinct.GITEA_CLIENT_SECRET],
    ['automation and webhook', { AUTOMATION_TOKEN: distinct.AUTOMATION_WEBHOOK_SECRET }, distinct.AUTOMATION_WEBHOOK_SECRET],
    ['AI and automation', { AUTOMATION_TOKEN: distinct.AI_API_KEY }, distinct.AI_API_KEY],
    ['trimmed AI and automation', { AI_API_KEY: ' ' + distinct.AI_API_KEY + ' ', AUTOMATION_TOKEN: distinct.AI_API_KEY }, distinct.AI_API_KEY],
  ] as const) {
    const result = preflight({ ...distinct, ...changes });
    assert.equal(result.ok, false, label);
    assert.equal(JSON.stringify(result).includes(shared), false);
  }
});

test('production template explicitly disables every reviewed flag', () => {
  const text = readFileSync(new URL('../ops/production.env.example', import.meta.url), 'utf8');
  for (const flag of FEATURE_FLAGS) assert.match(text, new RegExp(`^${flag}=false$`, 'm'), flag);
});
