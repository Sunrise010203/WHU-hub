// Synthetic native protocol only, with actual upload readSnapshot; no production latency claim.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { fixedTreeFixture } from '../server/fixed-tree-test-support';
import { readSnapshot } from '../src/web-upload-data';

const output = process.argv[2]; if (!output) throw Error('Usage: tsx scripts/benchmark-fixed-tree.ts <report.json>');
const f = await fixedTreeFixture(), original = globalThis.fetch, samples = [];
globalThis.fetch = f.portalFetch;
try {
  for (let i = 0; i < 5; i++) {
    f.reset(); f.portalCalls.length = 0; const start = performance.now(), snapshot = await readSnapshot(f.repository, 'main');
    assert.equal(snapshot.entries.size, 200);
    samples.push({ ms: Math.round(performance.now() - start), portalGET: f.portalCalls.length, nativeGET: f.state.calls.length, branchesPages: f.state.calls.filter(p => /\/branches\?/.test(p)).length, refResolution: f.state.calls.filter(p => p.endsWith('/branches/main')).length, repository: f.state.calls.filter(p => p === '/api/v1/repositories/1').length, user: f.state.calls.filter(p => p === '/api/v1/user').length, commit: f.state.calls.filter(p => p.includes('/git/commits/')).length, contents: f.state.calls.filter(p => p.includes('/contents')).length, recursiveTree: f.state.calls.filter(p => p.includes('/git/trees/')).length });
  }
} finally { globalThis.fetch = original; await f.app.close(); }
const sourceHashes = Object.fromEntries(['server/app.ts', 'server/gitea.ts', 'src/web-upload-data.ts', 'server/fixed-tree-test-support.ts', 'scripts/benchmark-fixed-tree.ts'].map(p => [p, createHash('sha256').update(readFileSync(p)).digest('hex')]));
const report = { simulation: true, realOAuth: false, directories: 100, branches: 300, entries: 200, sourceHashes, samples, note: 'Protocol simulation without injected latency; timings are not real network or production SLA', complete: samples.length === 5 };
writeFileSync(output, JSON.stringify(report, null, 2)); console.log(JSON.stringify(report));
