import test from 'node:test';
import assert from 'node:assert/strict';
import { runtimeStatus } from '../scripts/runtime-status';
import { agentRuntimeGate } from '../scripts/agent-runtime-gate';

test('runtime summary checks public probes without transmitting OAuth or metrics credentials', async () => {
  const urls: string[] = [];
  const env = { MODE: 'gitea', PORTAL_ORIGIN: 'http://127.0.0.1:4781', GITEA_URL: 'http://127.0.0.1:4780', GITEA_CLIENT_ID: 'synthetic', GITEA_CLIENT_SECRET: 'do-not-transmit', METRICS_TOKEN: 'do-not-transmit-either' };
  const result = await runtimeStatus(env, async (url, options) => {
    urls.push(String(url)); assert.equal(options?.redirect, 'error'); assert.ok(options?.signal); assert.deepEqual(options?.headers, { Accept: 'application/json' });
    return Response.json({ status: String(url).endsWith('/api/healthz') ? 'pass' : String(url).endsWith('/ready') ? 'ready' : 'ok' });
  });
  assert.equal(result.ok, true); assert.equal(urls.length, 3); assert.equal(result.userOAuthVerified, false);
  const fail = await runtimeStatus(env, async () => new Response('<html>login required</html>'));
  assert.equal(fail.ok, false); assert.ok(!JSON.stringify(fail).includes('do-not-transmit'));
});

test('Agent runtime gate refuses missing VM, partial proofs and simulated truth strings', () => {
  assert.equal(agentRuntimeGate(null).ok, false);
  assert.equal(agentRuntimeGate({ version: 1, vmAvailable: 'true' }).ok, false);
  const fixture = { version: 1, vmAvailable: true, bootBefore: 'boot-before', bootAfter: 'boot-after', recoveryVerified: true, residualResourcesCleared: true, imageDigest: 'sha256:' + 'ab'.repeat(32), sbomDigest: 'sha256:' + 'cd'.repeat(32), vulnerabilityDispositionApproved: true, licenseReviewApproved: true, imageApprovalReference: 'unit-fixture-only', independentReviewer: 'unit-reviewer', daemonFailurePassed: true, clockFaultPassed: true, cancelAndCleanupPassed: true, networkIsolationPassed: true, supervisionAndAlertPassed: true, realModelAndDataExportApproved: true, budgetHardLimitVerified: true };
  assert.equal(agentRuntimeGate(fixture).ok, true);
  assert.equal(agentRuntimeGate(fixture).enablementPerformed, false);
  for (const changes of [{ vmAvailable: false }, { bootAfter: fixture.bootBefore }, { clockFaultPassed: false }, { imageDigest: 'latest' }, { independentReviewer: null }, { budgetHardLimitVerified: false }]) assert.equal(agentRuntimeGate({ ...fixture, ...changes }).ok, false);
});

test('health summary cancels oversized probe bodies instead of buffering without a bound', async () => {
  let cancelled = 0;
  const result = await runtimeStatus({ MODE: 'gitea', PORTAL_ORIGIN: 'http://127.0.0.1:4781', GITEA_URL: 'http://127.0.0.1:4780', GITEA_CLIENT_ID: 'synthetic', GITEA_CLIENT_SECRET: 'synthetic' }, async () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(65537)); }, cancel() { cancelled++; } })));
  assert.equal(result.ok, false); assert.equal(cancelled, 3);
});
