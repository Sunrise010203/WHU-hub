import test from 'node:test';
import assert from 'node:assert/strict';
import { scanSnapshot } from './security-scanner';
import { fileResponse, type ProjectSnapshot } from './domain';

const sha = 'a'.repeat(40);
function snapshot(files: Record<string, string>): ProjectSnapshot {
  return { truncated: false, entries: Object.entries(files).map(([path, text]) => ({ path, name: path, size: Buffer.byteLength(text), type: 'file' })), readFile: async path => fileResponse(path, sha, Buffer.from(files[path]), Buffer.byteLength(files[path]), '') };
}
test('static scan detects secrets including .env, preserves lines and never returns secret values', async () => {
  const key = 'ghp_' + 'a'.repeat(36);
  const report = await scanSnapshot(snapshot({ '.env': `ok\nGITHUB_TOKEN=${key}`, 'src/a.ts': 'const ok=1;' }), sha, false);
  assert.equal(report.secrets.state, 'failure'); assert.equal(report.secrets.findings[0].path, '.env'); assert.equal(report.secrets.findings[0].line, 2);
  assert.ok(!JSON.stringify(report).includes(key));
});
test('dependency scan sends only pinned package metadata to OSV and treats vulnerabilities as failure', async () => {
  const lock = { lockfileVersion: 3, packages: { '': {}, 'node_modules/example': { version: '1.2.3', resolved: 'https://user:password@registry.invalid/example' } } };
  let calls = 0;
  const report = await scanSnapshot(snapshot({ 'package-lock.json': JSON.stringify(lock) }), sha, true, async (url, init) => {
    calls++; assert.equal(String(url), 'https://api.osv.dev/v1/querybatch'); assert.equal(init?.redirect, 'error');
    const sent = String(init?.body); assert.ok(!sent.includes('password')); assert.ok(!sent.includes('node_modules'));
    assert.deepEqual(JSON.parse(sent), { queries: [{ package: { name: 'example', ecosystem: 'npm' }, version: '1.2.3' }] });
    return Response.json({ results: [{ vulns: [{ id: 'GHSA-test-test-test' }] }] });
  });
  assert.equal(calls, 1); assert.equal(report.dependencies.state, 'failure'); assert.equal(report.dependencies.findings[0].name, 'example');
});
test('dependency checks fail closed for disabled query, malformed lock, unpinned requirements and upstream failure', async () => {
  for (const files of [{ 'requirements.txt': 'requests>=2' }, { 'package-lock.json': '{bad' }, { 'go.mod': 'module example' }] as Record<string, string>[]) {
    const report = await scanSnapshot(snapshot(files), sha, true, async () => { throw new Error('must not send partial dependencies'); });
    assert.equal(report.dependencies.state, 'error');
  }
  const files = { 'requirements.txt': 'requests==2.31.0' };
  assert.equal((await scanSnapshot(snapshot(files), sha, false)).dependencies.state, 'error');
  const failed = await scanSnapshot(snapshot(files), sha, true, async () => new Response('private internal error', { status: 503 }));
  assert.equal(failed.dependencies.state, 'error'); assert.ok(!JSON.stringify(failed).includes('private internal error'));
});
test('incomplete snapshot and byte budget cannot publish a successful secret scan', async () => {
  const partial = snapshot({ 'a.txt': 'okay' }); partial.truncated = true;
  assert.equal((await scanSnapshot(partial, sha, false)).secrets.state, 'error');
  const large = snapshot({ 'large.txt': 'a'.repeat(256 * 1024 + 1) });
  assert.equal((await scanSnapshot(large, sha, false)).secrets.state, 'error');
});

test('incomplete locks, unreadable manifests and malformed or paginated OSV responses never pass', async () => {
  const incomplete = snapshot({ 'package.json': JSON.stringify({ dependencies: { example: '^1.0.0' } }), 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': {} } }) });
  assert.equal((await scanSnapshot(incomplete, sha, true)).dependencies.state, 'error');
  assert.equal((await scanSnapshot(snapshot({ 'package-lock.json': '\0' }), sha, true)).dependencies.state, 'error');
  for (const result of ['invalid', [], { vulns: false }, { next_page_token: 'another-page' }]) {
    const report = await scanSnapshot(snapshot({ 'requirements.txt': 'requests==2.31.0' }), sha, true, async () => Response.json({ results: [result] }));
    assert.equal(report.dependencies.state, 'error');
  }
});
