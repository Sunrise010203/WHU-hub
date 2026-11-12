// Protocol simulation + injected per-native-GET latency, NOT production or real OAuth acceptance.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { workspaceFixture } from '../server/workspace-test-support';

const output = process.argv[2]; if (!output) throw Error('Usage: tsx scripts/benchmark-workspace.ts <report.json>');
const sourceHashes = Object.fromEntries(['server/app.ts', 'server/workspace-routes.ts', 'server/gitea.ts', 'server/collaboration.ts'].map(p => [p, createHash('sha256').update(readFileSync(p)).digest('hex')]));
const results: unknown[] = [], samples = 5;
console.log('START synthetic workspace matrix: loaded code frozen for this process; 5 samples/scenario');
for (const count of [12, 20]) for (const latency of [50, 200]) {
  const f = await workspaceFixture(count, latency), times: number[] = [], requests: number[] = [], metrics: unknown[] = [];
  try {
    for (let i = 0; i < samples; i++) {
      f.reset(); const start = performance.now(), response = await f.get(); const elapsed = performance.now() - start;
      assert.equal(response.statusCode, 200, response.body); assert.equal(response.json().items.length, count);
      times.push(elapsed); requests.push(f.state.calls.length);
      metrics.push({ user: f.state.calls.filter(p => p === '/api/v1/user').length, repos: f.state.calls.filter(p => /\/repositories\/\d+$/.test(p)).length, maxNativeInflight: f.state.maxActive, maxCollectionInflight: f.state.maxCollections });
    }
  } finally { await f.app.close(); }
  const ordered = [...times].sort((a, b) => a - b), percentile = (p: number) => Math.round(ordered[Math.ceil(p * ordered.length) - 1]);
  const row = { repositories: count, injectedLatencyMs: latency, samples, timingsMs: times.map(Math.round), requests, metrics, p50Ms: percentile(0.5), p95Ms: percentile(0.95) }; results.push(row); console.log(JSON.stringify(row));
  writeFileSync(output, JSON.stringify({ simulation: true, realOAuth: false, percentile: 'nearest-rank; n=5 p95 equals max sample, not a production tail SLA', sourceHashes, complete: results.length === 4, results }, null, 2));
}
