// Same HTTP driver for frozen before-source and current source. Synthetic latency, not a load/SLA test.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
const arg = (name: string, fallback: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) || fallback;
const root = path.resolve(arg('source', '.')), mode = arg('mode', 'window'), samples = Number(arg('samples', '5'));
const { createApp } = await import(pathToFileURL(path.join(root, 'server/app.ts')).href);
const origin = 'http://127.0.0.1:4197', upstream = 'http://127.0.0.1:4597', scopes = ['write:user', 'write:repository', 'write:issue', 'read:organization', 'read:notification'];
const results = [];
for (const latency of arg('latencies', '50,200').split(',').map(Number)) {
  let recording = false, active = 0, peak = 0, calls: string[] = [];
  const rows = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, unread: true, pinned: false, updated_at: '2026-11-11T00:00:00Z', repository: { id: 10, owner: { id: 2, login: 'alice' }, name: 'project', private: true }, subject: { type: 'Issue', url: upstream + '/alice/project/issues/1', title: 'STALE-SYNTHETIC-TITLE' } }));
  const app = await createApp({ staticRoot: false, env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: upstream, GITEA_CLIENT_ID: 'synthetic', GITEA_CLIENT_SECRET: 'synthetic', WEB_NOTIFICATIONS_ENABLED: 'true' }, fetch: async (url: any, init: any) => {
    const u = new URL(String(url)), p = u.pathname;
    assert.ok(!init?.method || ['GET', 'POST'].includes(init.method));
    const tracked = recording;
    if (tracked) { assert.ok(!init?.method || init.method === 'GET'); calls.push(p); active++; peak = Math.max(peak, active); }
    try {
      if (tracked) await new Promise(resolve => setTimeout(resolve, latency));
      if (p === '/login/oauth/access_token') return Response.json({ access_token: 'synthetic-only', token_type: 'bearer', expires_in: 3600, scope: scopes.join(' ') });
      if (p === '/api/v1/user') return Response.json({ id: 3, login: 'bob', full_name: 'Bob' });
      if (p === '/api/v1/repositories/10') return Response.json({ id: 10, owner: { id: 2, login: 'alice' }, name: 'project', private: true, archived: false, permissions: { pull: true, push: false, admin: false } });
      if (p === '/api/v1/notifications') { assert.equal(u.searchParams.get('limit'), '20'); return Response.json(rows); }
      if (p.startsWith('/api/v1/notifications/threads/')) return Response.json(rows.find(r => r.id === Number(p.split('/').at(-1))));
      if (p === '/api/v1/repos/alice/project/issues/1') return Response.json({ number: 1, title: 'CURRENT-SYNTHETIC-TITLE', state: 'open' });
      throw Error('Unexpected synthetic path: ' + p);
    } finally { if (tracked) active--; }
  } });
  try {
    const login = await app.inject('/auth/login'), u = new URL(login.headers.location), cookie = String(login.headers['set-cookie']).split(';')[0];
    const callback = await app.inject({ url: `/auth/callback?state=${u.searchParams.get('state')}&code=synthetic`, headers: { cookie } }); assert.equal(callback.statusCode, 302, callback.body);
    const session = String(callback.headers['set-cookie']).split(';')[0], runs = [];
    for (let i = 0; i < samples; i++) {
      calls = []; peak = 0; recording = true; const start = performance.now();
      const response = await app.inject({ url: '/api/portal/v1/notifications?view=unread&page=1' + (mode === 'window' ? '&coverage=window' : ''), headers: { cookie: session } });
      const durationMs = performance.now() - start; recording = false;
      assert.equal(response.statusCode, 200, response.body); assert.equal(active, 0); assert.equal(response.json().items.length, 20); assert.equal(response.json().hasMore, true);
      assert.doesNotMatch(response.body, /STALE-SYNTHETIC/);
      if (mode === 'window') assert.deepEqual(response.json().coverage, { scope: 'native-page', complete: true });
      const counts: Record<string, number> = {}; for (const p of calls) counts[p.replace(/\/threads\/\d+$/, '/threads/:id')] = (counts[p.replace(/\/threads\/\d+$/, '/threads/:id')] || 0) + 1;
      runs.push({ durationMs, nativeGets: calls.length, peak, counts }); console.log(JSON.stringify({ latency, sample: i + 1, ...runs.at(-1) }));
    }
    const sorted = runs.map(r => r.durationMs).sort((a, b) => a - b), percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1];
    results.push({ latencyMs: latency, notifications: 20, samples, p50Ms: percentile(.5), p95Ms: percentile(.95), runs });
  } finally { recording = false; await app.close(); }
}
writeFileSync(arg('out', '.runtime/notification-measurement.json'), JSON.stringify({ source: root, mode, synthetic: true, fullHttp: true, globalLoadTest: false, results }, null, 2));
