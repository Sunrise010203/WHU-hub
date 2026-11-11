// New fictional Gitea/SQLite only. Never reads or changes existing services, credentials or repositories.
import assert from 'node:assert/strict';
import path from 'node:path';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { CampusStore } from '../server/campus-store';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';

async function freePort() { const s = net.createServer(); await new Promise<void>(r => s.listen(0, '127.0.0.1', r)); const p = (s.address() as net.AddressInfo).port; await new Promise<void>(r => s.close(() => r())); return p; }
export async function verifyPagesEligibility(adapter: GiteaAdapter, owner: Identity, recipient: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const checks: string[] = [], traffic: Array<{ method: string; path: string; service: boolean }> = [];
  const native = async (suffix: string, actor = owner, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>('/api/v1' + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const port = await freePort(), pagesPort = await freePort(), origin = `http://127.0.0.1:${port}`, pagesOrigin = `http://127.0.0.1:${pagesPort}`, prefix = origin + '/api/portal/v1';
  const oauth = await native('/user/applications/oauth2', owner, { name: 'Isolated Pages public eligibility', redirect_uris: [origin + '/auth/callback'], confidential_client: true });
  const db = path.join(work, 'pages-eligibility.sqlite'); let fault = false;
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, CAMPUS_DB_PATH: db, SECURITY_DB_PATH: path.join(work, 'pages-eligibility-security.sqlite'), PAGES_ORIGIN: pagesOrigin, PAGES_PORT: String(pagesPort), PAGES_READ_TOKEN: reader.accessToken, AGENT_ENABLED: 'false' };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), service = new Headers(init?.headers).get('authorization') === 'Bearer ' + reader.accessToken;
    traffic.push({ method: init?.method || 'GET', path: u.pathname, service });
    if (fault && service) throw Error('Injected native read outage; credentials must not leak'); return fetch(url, init);
  };
  let app = await createApp({ env, staticRoot: false, fetch: fetcher }), browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS Pages eligibility OAuth/HTTP: ' + label); };
  const store = new CampusStore(db);
  try {
    await app.listen({ host: '127.0.0.1', port }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await browser.newPage(), start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(owner.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(owner.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(prefix + '/me')).json(); assert.equal(me.user.id, owner.user.id); const headers = { Origin: origin, 'X-CSRF-Token': me.csrfToken };
    const command = async (id: number, suffix: string, data: unknown, status = 200, method: 'post' | 'put' = 'post') => { const r = await page.request[method](prefix + `/sites/${id}/` + suffix, { headers, data }); assert.equal(r.status(), status, await r.text()); return r.json(); };
    const site = async (id: number) => { const r = await page.request.get(prefix + `/sites/${id}`); assert.equal(r.status(), 200, await r.text()); return r.json(); };
    const fixture = async (name: string) => {
      const repo = await native('/user/repos', owner, { name: 'pages-eligibility-' + name, private: false, auto_init: true }), root = `/repos/${owner.user.login}/${repo.name}`;
      await native(root + '/contents/site/main.js', owner, { branch: 'main', message: 'Synthetic static asset', content: Buffer.from('/* FICTIONAL-PAGES-SNAPSHOT */').toString('base64') });
      const saved = await native(root + '/contents/site/index.html', owner, { branch: 'main', message: 'Synthetic public fixture', content: Buffer.from('<!doctype html><h1>FICTIONAL-PAGES-SNAPSHOT ' + name + '</h1>').toString('base64') });
      return { id: repo.id as number, root, head: saved.commit.sha as string, fileSha: saved.content.sha as string };
    };
    const publish = async (f: Awaited<ReturnType<typeof fixture>>) => command(f.id, 'deployments', { commitSha: f.head, directory: 'site', expectedActiveId: store.active(f.id), confirmPublic: true }, 201);
    const read = async (id: number, expected: number, suffix = '') => {
      const before = traffic.filter(t => t.service).length, r = await fetch(pagesOrigin + `/s/${id}/` + suffix), body = await r.text(); assert.equal(r.status, expected, body); assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(r.headers.get('set-cookie'), null);
      if (expected === 200) { assert.ok(body.includes('FICTIONAL-PAGES-SNAPSHOT')); assert.ok(traffic.filter(t => t.service).length > before); } else assert.ok(!/FICTIONAL-PAGES-SNAPSHOT|Injected|credentials/i.test(body)); return body;
    };
    await step('real OAuth branch publication and paused sync still revalidate visibility before HTTP output', async () => {
      const f = await fixture('paused'), configured = await command(f.id, 'source', { branch: 'main', directory: 'site', expectedRevision: null, confirmPublic: true }, 200, 'put'); assert.ok(configured.activeId);
      await command(f.id, 'activate', { activeId: configured.activeId, expectedActiveId: configured.activeId, confirmPublic: true }); assert.equal(store.source(f.id)!.enabled, false); await read(f.id, 200);
      await native(f.root, owner, { private: true }, 'PATCH'); await read(f.id, 404); assert.equal(store.active(f.id), null); assert.equal(store.source(f.id)!.enabled, false);
    });
    await step('fixed SHA without source is withdrawn on native archive; history remains', async () => {
      const f = await fixture('fixed'); await publish(f); assert.equal(store.source(f.id), null); await read(f.id, 200); await native(f.root, owner, { archived: true }, 'PATCH'); await read(f.id, 404, 'main.js'); assert.equal(store.active(f.id), null); assert.equal(store.deployments(f.id).length, 1);
    });
    await step('rollback does not detach public eligibility from native coursework classification', async () => {
      const f = await fixture('rollback'), first = await publish(f), second = await publish(f);
      await command(f.id, 'activate', { activeId: first.activeId, expectedActiveId: second.activeId, confirmPublic: true }); assert.equal(store.active(f.id), first.activeId); await read(f.id, 200);
      await native(f.root + '/topics', owner, { topics: ['luojia-scenario-coursework'] }, 'PUT'); await read(f.id, 404); assert.equal(store.active(f.id), null);
    });
    await step('actual native transfer keeps repository ID but invalidates old owner authorization', async () => {
      const f = await fixture('transfer'); await publish(f); await read(f.id, 200);
      await native(f.root + '/transfer', owner, { new_owner: recipient.user.login }); const accepted = await native(f.root + '/transfer/accept', recipient, undefined, 'POST'); assert.equal(accepted.id, f.id); assert.equal(accepted.owner.id, recipient.user.id);
      await read(f.id, 404); assert.equal(store.active(f.id), null); assert.equal(store.deployments(f.id)[0].repositoryOwnerId, owner.user.id);
    });
    await step('native delete and rename both fail closed on the next anonymous HTTP request', async () => {
      for (const mode of ['delete', 'rename']) { const f = await fixture(mode); await publish(f); await read(f.id, 200); await native(f.root, owner, mode === 'rename' ? { name: 'pages-eligibility-renamed' } : undefined, mode === 'rename' ? 'PATCH' : 'DELETE'); await read(f.id, 404); assert.equal(store.active(f.id), null); }
    });
    const live = await fixture('outage'); await publish(live);
    await step('read outage withholds every artifact, retains pointer and resumes only after a new positive verification', async () => {
      const before = store.active(live.id); await read(live.id, 200); fault = true; await read(live.id, 503); await read(live.id, 503, 'main.js'); assert.equal(store.active(live.id), before); fault = false; await read(live.id, 200);
    });
    await step('legacy SQLite publication lacks an owner grant and cannot be silently activated; explicit new publication works', async () => {
      const f = await fixture('legacy'), value = { id: randomUUID(), repositoryId: f.id, repositoryName: owner.user.login + '/pages-eligibility-legacy', commitSha: f.head, directory: 'site', createdAt: '', fileCount: 1, bytes: 20 };
      store.publish(value, [{ path: 'index.html', mime: 'text/html', bytes: Buffer.from('FICTIONAL-PAGES-SNAPSHOT legacy') }], null); await read(f.id, 404); assert.equal(store.active(f.id), null); assert.equal(store.deployments(f.id).length, 1);
      const denied = await command(f.id, 'activate', { activeId: value.id, expectedActiveId: null, confirmPublic: true }, 403); assert.equal(denied.error.code, 'SITE_AUTHORIZATION_REQUIRED');
      await publish(f); await read(f.id, 200); assert.equal((await site(f.id)).deployments[0].repositoryOwnerId, owner.user.id);
    });
    await step('maintenance and SQLite restart never reuse a persisted permit, and private conversion remains withdrawn after restart', async () => {
      await app.close(); app = await createApp({ env: { ...env, MAINTENANCE_MODE: 'true' }, staticRoot: false, fetch: fetcher }); await app.listen({ host: '127.0.0.1', port });
      const before = traffic.filter(t => t.service).length; await read(live.id, 503); assert.equal(traffic.filter(t => t.service).length, before);
      await app.close(); await native(live.root, owner, { private: true }, 'PATCH'); app = await createApp({ env, staticRoot: false, fetch: fetcher }); await app.listen({ host: '127.0.0.1', port }); await read(live.id, 404); assert.equal(store.active(live.id), null);
      assert.ok(traffic.filter(t => t.service).every(t => t.method === 'GET')); assert.ok(!traffic.some(t => /\/reviews|\/merge|\/compare\//.test(t.path)));
    });
  } finally {
    await browser?.close(); await app.close(); store.close();
    for (const file of [db, db + '-wal']) if (existsSync(file)) for (const token of [owner.accessToken, recipient.accessToken, reader.accessToken]) if (token) assert.ok(!readFileSync(file).includes(Buffer.from(token)), 'No configured PAT or OAuth token may persist in Campus SQLite');
    writeFileSync(path.join(work, 'pages-public-eligibility-report.json'), JSON.stringify({ isolated: true, realOAuth: true, checks, complete: checks.length === 8, traffic, outage: 'injected native read error, not a claim of real network failure', originalData: 'NOT_USED', deployment: false }, null, 2));
  }
  return `Pages public eligibility: ${checks.length} real OAuth/native/HTTP groups; no production deployment`;
}
