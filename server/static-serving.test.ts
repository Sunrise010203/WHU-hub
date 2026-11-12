import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from './app';

test('static dependency upgrade preserves assets, SPA fallback and sensitive/API boundaries', async () => {
  const work = mkdtempSync(path.join(tmpdir(), 'portal-static-upgrade-')), root = path.join(work, 'public');
  mkdirSync(path.join(root, 'assets'), { recursive: true });
  writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>STATIC-SPA</title>');
  writeFileSync(path.join(root, 'assets', 'probe.js'), 'window.STATIC_ASSET = true;');
  writeFileSync(path.join(work, 'private.txt'), 'NEVER-SERVE-OUTSIDE-ROOT');
  writeFileSync(path.join(root, '.env'), 'NEVER-SERVE-DOTFILE');
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test' }, staticRoot: root });
  try {
    const asset = await app.inject('/assets/probe.js'); assert.equal(asset.statusCode, 200); assert.match(asset.headers['content-type']!, /javascript/); assert.equal(asset.body, 'window.STATIC_ASSET = true;');
    const head = await app.inject({ method: 'HEAD', url: '/assets/probe.js' }); assert.equal(head.statusCode, 200); assert.equal(head.body, '');
    const page = await app.inject('/repo/10/code'); assert.equal(page.statusCode, 200); assert.match(page.body, /STATIC-SPA/);
    for (const url of ['/.env', '/../private.txt', '/%2e%2e/private.txt', '/assets/../../private.txt', '/assets/%2e%2e/%2e%2e/private.txt']) {
      const r = await app.inject(url); assert.doesNotMatch(r.body, /NEVER-SERVE-/);
    }
    for (const url of ['/api/missing', '/auth/missing']) { const r = await app.inject(url); assert.equal(r.statusCode, 404); assert.doesNotMatch(r.body, /STATIC-SPA/); }
  } finally {
    await app.close(); const target = path.resolve(work); assert.equal(path.dirname(target), path.resolve(tmpdir())); assert.ok(path.basename(target).startsWith('portal-static-upgrade-')); rmSync(target, { recursive: true, force: true });
  }
});
