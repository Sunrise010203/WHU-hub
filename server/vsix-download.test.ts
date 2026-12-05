import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { VSIX_RELEASE } from '../shared/vsix-release';

test('staged VSIX asset matches release metadata and is served cleanly by staticFileGuard', async t => {
  const source = fileURLToPath(new URL(`../public/downloads/${VSIX_RELEASE.filename}`, import.meta.url));
  const stats = statSync(source);
  assert.equal(stats.size, VSIX_RELEASE.sizeBytes);
  const bytes = readFileSync(source);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), VSIX_RELEASE.sha256);

  const root = mkdtempSync(path.join(tmpdir(), 'portal-vsix-download-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'downloads'), { recursive: true });
  writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>SPA-FALLBACK</title>');
  copyFileSync(source, path.join(root, 'downloads', VSIX_RELEASE.filename));

  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test' }, staticRoot: root });
  t.after(async () => { await app.close(); });

  const res = await app.inject(VSIX_RELEASE.downloadPath);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.rawPayload, bytes);
  assert.equal(res.body.includes('SPA-FALLBACK'), false);
});
