import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, linkSync, symlinkSync, unlinkSync, renameSync, rmSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { staticFileGuard } from './static-file-guard';

const secret = 'PRIVATE-STATIC-BOUNDARY-SENTINEL';
async function fixture(t: TestContext, prepare: (root: string, privateDir: string) => void = () => {}) {
  const base = mkdtempSync(path.join(tmpdir(), 'portal-static-boundary-')), root = path.join(base, 'public'), privateDir = path.join(base, 'public-private');
  mkdirSync(path.join(root, 'assets'), { recursive: true }); mkdirSync(privateDir);
  writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>PUBLIC-SPA</title>');
  writeFileSync(path.join(root, 'assets', 'probe.js'), 'window.PUBLIC_ASSET = true;');
  writeFileSync(path.join(privateDir, 'probe.js'), secret);
  prepare(root, privateDir);
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test' }, staticRoot: root });
  t.after(async () => {
    await app.close(); const target = realpathSync(base);
    assert.equal(path.dirname(target).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(target).startsWith('portal-static-boundary-'));
    rmSync(target, { recursive: true, force: true });
  });
  return { app, root, privateDir };
}
function denied(r: { statusCode: number; body: string; headers: Record<string, unknown> }, privateDir: string) {
  assert.equal(r.statusCode, 404, r.body);
  assert.equal(r.body.includes(secret), false); assert.equal(r.body.includes(privateDir), false);
  assert.equal(r.headers.etag, undefined); assert.equal(r.headers['last-modified'], undefined); assert.equal(r.headers['content-range'], undefined);
}

test('static directory junction cannot expose a sibling directory with a matching root prefix', async t => {
  const f = await fixture(t, (root, privateDir) => symlinkSync(privateDir, path.join(root, 'assets', 'linked'), 'junction'));
  for (const request of [{ url: '/assets/linked/probe.js' }, { method: 'HEAD' as const, url: '/assets/linked/probe.js' }, { url: '/assets/linked/probe.js', headers: { range: 'bytes=0-5' } }]) {
    denied(await f.app.inject(request), f.privateDir);
  }
});

test('static hardlink cannot expose outside file bytes, size validators or ranges', async t => {
  const f = await fixture(t, (root, privateDir) => linkSync(path.join(privateDir, 'probe.js'), path.join(root, 'assets', 'hard.js')));
  for (const request of [{ url: '/assets/hard.js' }, { method: 'HEAD' as const, url: '/assets/hard.js' }, { url: '/assets/hard.js', headers: { range: 'bytes=0-5', 'if-none-match': '*' } }]) {
    denied(await f.app.inject(request), f.privateDir);
  }
});

test('a public alias of a hidden directory remains private even inside the configured root', async t => {
  const f = await fixture(t, root => {
    const hidden = path.join(root, '.private'); mkdirSync(hidden); writeFileSync(path.join(hidden, 'probe.js'), secret);
    symlinkSync(hidden, path.join(root, 'assets', 'hidden-alias'), 'junction');
  });
  denied(await f.app.inject('/assets/hidden-alias/probe.js'), f.privateDir);
  assert.equal((await f.app.inject('/.private/probe.js')).body.includes(secret), false);
});

test('SPA fallback and explicit index share the same final-file protection', async t => {
  const f = await fixture(t, (root, privateDir) => {
    unlinkSync(path.join(root, 'index.html')); linkSync(path.join(privateDir, 'probe.js'), path.join(root, 'index.html'));
  });
  for (const url of ['/', '/repo/10/code', '/index.html']) denied(await f.app.inject(url), f.privateDir);
});

test('an existing static route rechecks a directory replaced by a junction after startup', async t => {
  const f = await fixture(t);
  assert.equal((await f.app.inject('/assets/probe.js')).statusCode, 200);
  renameSync(path.join(f.root, 'assets'), path.join(f.root, 'old-assets'));
  symlinkSync(f.privateDir, path.join(f.root, 'assets'), 'junction');
  denied(await f.app.inject('/assets/probe.js'), f.privateDir);
});

test('late hardlink replacement cannot bypass authorization with a previous public ETag', async t => {
  const f = await fixture(t), before = await f.app.inject('/assets/probe.js'); assert.equal(before.statusCode, 200);
  unlinkSync(path.join(f.root, 'assets', 'probe.js')); linkSync(path.join(f.privateDir, 'probe.js'), path.join(f.root, 'assets', 'probe.js'));
  denied(await f.app.inject({ url: '/assets/probe.js', headers: { 'if-none-match': String(before.headers.etag) } }), f.privateDir);
});

test('normal static bytes, HEAD/range/conditional responses and public text samples remain available', async t => {
  const f = await fixture(t, root => { writeFileSync(path.join(root, 'guide.md'), '# Public guide'); writeFileSync(path.join(root, 'sample.py'), 'print("public")'); });
  const full = await f.app.inject('/assets/probe.js'); assert.equal(full.statusCode, 200); assert.equal(full.body, 'window.PUBLIC_ASSET = true;');
  const head = await f.app.inject({ method: 'HEAD', url: '/assets/probe.js' }); assert.equal(head.statusCode, 200); assert.equal(head.body, '');
  const range = await f.app.inject({ url: '/assets/probe.js', headers: { range: 'bytes=0-5' } }); assert.equal(range.statusCode, 206); assert.equal(range.body, 'window');
  const cached = await f.app.inject({ url: '/assets/probe.js', headers: { 'if-none-match': String(full.headers.etag) } }); assert.equal(cached.statusCode, 304);
  assert.equal((await f.app.inject('/guide.md')).body, '# Public guide'); assert.equal((await f.app.inject('/sample.py')).body, 'print("public")');
  assert.match((await f.app.inject('/repo/10/code')).body, /PUBLIC-SPA/);
});

test('a junction pointing to an ordinary public subtree is not mistaken for an escape', async t => {
  const f = await fixture(t, root => {
    const shared = path.join(root, 'shared'); mkdirSync(shared); writeFileSync(path.join(shared, 'probe.js'), 'public-shared');
    symlinkSync(shared, path.join(root, 'assets', 'safe-alias'), 'junction');
  });
  const r = await f.app.inject('/assets/safe-alias/probe.js'); assert.equal(r.statusCode, 200); assert.equal(r.body, 'public-shared');
});

test('the configured root may be a deployment alias but retargeting it requires a restart', async t => {
  const f = await fixture(t), alias = path.join(path.dirname(f.root), 'current-public'); symlinkSync(f.root, alias, 'junction');
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test' }, staticRoot: alias }); t.after(() => app.close());
  const before = await app.inject('/assets/probe.js'); assert.equal(before.statusCode, 200); assert.equal(before.body, 'window.PUBLIC_ASSET = true;');
  mkdirSync(path.join(f.privateDir, 'assets')); writeFileSync(path.join(f.privateDir, 'assets', 'probe.js'), secret);
  unlinkSync(alias); symlinkSync(f.privateDir, alias, 'junction');
  denied(await app.inject('/assets/probe.js'), f.privateDir);
});

test('the final guard rechecks link count and selected file identity without exposing filesystem errors', async t => {
  const f = await fixture(t), file = path.join(f.root, 'assets', 'probe.js'), selected = statSync(file), guard = staticFileGuard(f.root);
  await guard(file, selected);
  linkSync(file, path.join(f.privateDir, 'extra.js'));
  await assert.rejects(guard(file, selected), (e: any) => e.status === 404 && !e.message.includes(f.privateDir));
  unlinkSync(path.join(f.privateDir, 'extra.js'));
  await assert.rejects(guard(path.join(f.root, 'index.html'), selected), (e: any) => e.status === 404);
  await assert.rejects(guard(path.join(f.root, 'missing.js'), selected), (e: any) => e.status === 404 && !e.message.includes(f.root));
});
