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
  assert.deepEqual(result.checks.map(check => check.name), ['portal-process', 'portal-dependencies', 'gitea-health']);
  const fail = await runtimeStatus(env, async () => new Response('<html>login required</html>'));
  assert.equal(fail.ok, false); assert.ok(!JSON.stringify(fail).includes('do-not-transmit'));
});

const pagesEnv = { NODE_ENV: 'production', MODE: 'gitea', PORTAL_ORIGIN: 'https://portal.example.test', GITEA_URL: 'https://git.example.test', GITEA_CLIENT_ID: 'synthetic', GITEA_CLIENT_SECRET: 'synthetic-secret', PAGES_ORIGIN: 'https://pages.example.test', PAGES_READ_TOKEN: 'synthetic-private-reader' };
const pagesHeaders = { 'Content-Security-Policy': "default-src 'none'; sandbox allow-scripts", 'Cache-Control': 'no-store' };
const health = (url: string) => Response.json({ status: url.endsWith('/ready') ? 'ready' : url.endsWith('/api/healthz') ? 'pass' : 'ok' });

test('runtime Pages probe checks only the configured root using anonymous HEAD', async () => {
  const pagesRequests: string[] = [];
  const result = await runtimeStatus(pagesEnv, async (input, options) => {
    const url = String(input);
    if (options?.method !== 'HEAD') return health(url);
    pagesRequests.push(url);
    assert.equal(options.redirect, 'error'); assert.equal(options.credentials, 'omit');
    assert.equal(options.headers, undefined); assert.equal(options.body, undefined);
    assert.ok(options.signal); assert.equal(options.signal.aborted, false);
    return new Response(null, { status: 404, headers: pagesHeaders });
  });
  assert.deepEqual(pagesRequests, [pagesEnv.PAGES_ORIGIN + '/']);
  assert.deepEqual(result.checks.at(-1), { name: 'pages-proxy', result: 'PASS' });
  assert.equal(result.ok, true);
  assert.doesNotMatch(JSON.stringify(result), /example\.test|synthetic/);
});

test('runtime Pages probe rejects invalid origins before issuing a request to Pages', async () => {
  for (const origin of ['http://pages.example.test', 'https://localhost', 'https://localhost.', 'https://127.0.0.2', 'https://[::ffff:7f00:1]', 'https://portal.example.test:8443', 'https://portal.example.test.', 'https://pages.example.test/path', 'invalid']) {
    let requests = 0;
    const result = await runtimeStatus({ ...pagesEnv, PAGES_ORIGIN: origin }, async input => { requests++; return health(String(input)); });
    assert.equal(requests, 3, origin);
    assert.deepEqual(result.checks.at(-1), { name: 'pages-proxy', result: 'FAIL' });
    assert.equal(result.ok, false);
  }
});

test('runtime Pages probe reports redirects, unsafe headers and network failure without exposing details', async () => {
  const responses = [
    new Response(null, { status: 308, headers: { ...pagesHeaders, Location: 'https://somewhere.example.test' } }),
    new Response(null, { status: 200, headers: pagesHeaders }),
    new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store', 'Content-Security-Policy-Report-Only': pagesHeaders['Content-Security-Policy'] } }),
    new Response(null, { status: 404, headers: { ...pagesHeaders, 'Content-Security-Policy': 'sandbox allow-same-origin; sandbox allow-scripts' } }),
    new Response(null, { status: 404, headers: { 'Content-Security-Policy': 'sandbox' } }),
    new Response(null, { status: 404, headers: { ...pagesHeaders, 'Cache-Control': 'private="x, no-store, y"' } }),
    new Response(null, { status: 404, headers: { ...pagesHeaders, 'Set-Cookie': 'secret-proxy-cookie' } }),
    null,
  ];
  for (const response of responses) {
    const result = await runtimeStatus(pagesEnv, async (input, options) => {
      if (options?.method !== 'HEAD') return health(String(input));
      if (!response) throw new Error('secret-upstream-error');
      return response;
    });
    assert.deepEqual(result.checks.at(-1), { name: 'pages-proxy', result: 'FAIL' });
    assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /example\.test|secret-/);
  }
});

test('runtime Pages HEAD aborts on timeout and does not retry', async () => {
  let timedOut = false, headRequests = 0;
  const result = await runtimeStatus(pagesEnv, async (input, options) => {
    if (options?.method !== 'HEAD') return health(String(input));
    headRequests++;
    const signal = options.signal!;
    return new Promise<Response>((_resolve, reject) => {
      const fallback = setTimeout(() => reject(new Error('Missing abort')), 4_500);
      signal.addEventListener('abort', () => {
        clearTimeout(fallback);
        timedOut = signal.reason.name === 'TimeoutError';
        reject(signal.reason);
      }, { once: true });
    });
  });
  assert.equal(headRequests, 1); assert.equal(timedOut, true);
  assert.deepEqual(result.checks.at(-1), { name: 'pages-proxy', result: 'FAIL' });
  assert.equal(result.ok, false);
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
