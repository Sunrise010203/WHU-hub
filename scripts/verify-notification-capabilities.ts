// Fresh fixture only. No notification writes, arbitrary URL requests, real models or runner.
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { notificationSubjectNumber } from '../server/notification-subject';
import { verifyNotifications } from './verify-notifications';

export const NOTIFICATION_PROBE_SCOPES = [...OAUTH_SCOPES, 'read:notification'];
export async function verifyNotificationCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, ownerRead: Identity, memberRead: Identity, passwords: Map<string, string>, work: string, portalVerification = false) {
  const checks: string[] = [], blockers: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const send = async (url: string, actor: Identity, method = 'GET', data?: unknown) => {
    assert.ok(url.startsWith('/api/v1/') || ['/login/oauth/access_token', '/login/oauth/introspect'].includes(url));
    const response = await fetch(adapter.config.giteaUrl + url, { method, redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${actor.accessToken}`, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    const chunks: Uint8Array[] = []; let size = 0; const reader = response.body?.getReader();
    if (reader) for (;;) { const r = await reader.read(); if (r.done) break; size += r.value.byteLength; if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error('Probe response exceeds limit'); } chunks.push(r.value); }
    const bytes = Buffer.concat(chunks), text = bytes.toString('utf8'); assert.deepEqual(Buffer.from(text), bytes);
    return { status: response.status, data: text ? JSON.parse(text) : null };
  };
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log(`PASS B notification native: ${name}`); };
  const notifications = (actor: Identity, page = 1, all = true) => send(`/api/v1/notifications?all=${all}&page=${page}&limit=20`, actor);
  // Independent OAuth callback solely for proving native grants, not a product login bypass.
  const oauth = async (actor: Identity) => {
    const state = randomBytes(24).toString('hex'), verifier = randomBytes(32).toString('base64url');
    let accept!: (code: string) => void, reject!: (e: Error) => void;
    const codePromise = new Promise<string>((resolve, fail) => { accept = resolve; reject = fail; });
    const server = createServer((request, response) => {
      const u = new URL(request.url!, 'http://127.0.0.1');
      if (request.method !== 'GET' || u.pathname !== '/callback' || u.searchParams.get('state') !== state || !u.searchParams.get('code') || u.searchParams.has('error')) { response.writeHead(400).end(); reject(new Error('Invalid probe OAuth callback')); return; }
      response.setHeader('Cache-Control', 'no-store'); response.end('Isolated OAuth probe complete'); accept(u.searchParams.get('code')!);
    });
    await new Promise<void>((resolve, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', resolve); });
    const address = server.address(); assert.ok(address && typeof address !== 'string'); const redirect = `http://127.0.0.1:${address.port}/callback`;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    try {
      browser = await chromium.launch({ channel: 'msedge', headless: true });
      const app = await send('/api/v1/user/applications/oauth2', owner, 'POST', { name: 'Isolated notification read grant', redirect_uris: [redirect], confidential_client: true }); assert.equal(app.status, 201);
      const page = await browser.newPage();
      const query = new URLSearchParams({ client_id: app.data.client_id, redirect_uri: redirect, response_type: 'code', state, scope: NOTIFICATION_PROBE_SCOPES.join(' '), code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
      await page.goto(adapter.config.giteaUrl + '/login/oauth/authorize?' + query);
      await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login);
      await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);
      await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
      await page.getByRole('button', { name: /授权|Authorize/ }).click(); await page.waitForURL(redirect + '?**');
      const code = await codePromise;
      const config = { ...adapter.config, clientId: app.data.client_id, clientSecret: app.data.client_secret, portalOrigin: redirect };
      const r = await fetch(config.giteaUrl + '/login/oauth/access_token', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, grant_type: 'authorization_code', redirect_uri: redirect, code, code_verifier: verifier }) });
      assert.equal(r.status, 200); const token = await r.json(); assert.ok(token.access_token && token.token_type?.toLowerCase() === 'bearer');
      let scope = token.scope;
      if (scope === undefined) {
        const intro = await fetch(config.giteaUrl + '/login/oauth/introspect', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: token.access_token, token_type_hint: 'access_token' }) });
        assert.equal(intro.status, 200); const data = await intro.json(); assert.equal(data.active, true); scope = data.scope;
      }
      assert.equal(typeof scope, 'string'); const granted = scope.trim().split(/\s+/); assert.deepEqual([...granted].sort(), [...NOTIFICATION_PROBE_SCOPES].sort());
      const identity: Identity = { user: { ...actor.user }, accessToken: token.access_token };
      assert.equal((await adapter.currentUser(identity)).id, actor.user.id); return identity;
    } finally { await browser?.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  };
  try {
    ownerRead.user = await adapter.currentUser(ownerRead); memberRead.user = await adapter.currentUser(memberRead);
    await step('existing scopes refused; adding only read:notification permits native reads and exact real OAuth grants', async () => {
      assert.equal((await notifications(member)).status, 403); assert.equal((await send('/api/v1/notifications/new', member)).status, 403);
      assert.equal((await notifications(memberRead)).status, 200); assert.equal((await send('/api/v1/notifications/new', memberRead)).status, 200);
      ownerRead = await oauth(owner); memberRead = await oauth(member);
      assert.equal((await notifications(ownerRead)).status, 200); assert.equal((await notifications(memberRead)).status, 200);
      observations.scopes = { existingReadStatus: 403, upgradedReadStatus: 200, actualOAuth: true, exactGrant: NOTIFICATION_PROBE_SCOPES, writeScopeGranted: false };
    });
    const repo = await service.create(owner, { name: 'isolated-notification-gate', description: 'Disposable notification fixture', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`;
    await service.setMember(owner, repo, member.user.login, 'read');
    assert.equal((await send(root + '/subscription', member, 'PUT', { subscribed: true, ignored: false })).status, 200);
    const first = await service.open(owner, repo, 'issues', { title: 'Notification fixture 1', body: 'Synthetic content only' });
    await service.comment(member, repo, first.number, 'Generate independent owner notification');
    for (let i = 2; i <= 20; i++) await service.open(owner, repo, 'issues', { title: `Notification fixture ${i}`, body: 'Synthetic content only' });
    assert.equal((await send(root + '/branches', owner, 'POST', { old_branch_name: 'main', new_branch_name: 'notification-feature' })).status, 201);
    assert.equal((await send(root + '/contents/fixture.txt', owner, 'POST', { branch: 'notification-feature', message: 'Synthetic fixture change', content: Buffer.from('fixture\n').toString('base64') })).status, 201);
    await service.open(owner, repo, 'pulls', { title: 'Notification PR fixture', body: '', base: 'main', head: 'notification-feature' });
    let rows: any[] = [];
    await step('unread/all page20/1/0; readonly repeated GET preserves unread and pinned state', async () => {
      // Native notification workers may enqueue asynchronously; bounded read-only observation.
      for (let i = 0; i < 30; i++) { const a = await notifications(memberRead), b = await notifications(memberRead, 2); assert.equal(a.status, 200); assert.equal(b.status, 200); rows = [...a.data, ...b.data]; if (rows.length === 21) break; await new Promise(resolve => setTimeout(resolve, 300)); }
      assert.equal(rows.length, 21); const ids = rows.map(r => r.id); assert.equal(new Set(ids).size, 21);
      const lengths: Record<string, number[]> = {};
      // The design does not promise identical ordering between unread/all views or a cross-page snapshot.
      // Compare complete fixture identities/states, not incidental order (workers can finish asynchronously).
      const state = (items: any[]) => items.map(r => [r.id, r.unread, r.pinned]).sort((a, b) => a[0] - b[0]);
      for (const all of [true, false]) { const pages = await Promise.all([1, 2, 3].map(page => notifications(memberRead, page, all))); pages.forEach(p => assert.equal(p.status, 200)); lengths[String(all)] = pages.map(p => p.data.length); assert.deepEqual(lengths[String(all)], [20, 1, 0]); const items = pages.flatMap(p => p.data); assert.equal(new Set(items.map((r: any) => r.id)).size, 21); assert.deepEqual(state(items), state(rows)); }
      assert.ok(rows.every(r => r.unread === true && r.pinned === false)); observations.pagination = lengths;
    });
    await step('Issue/Pull subjects map to exact local API namespace and stable repository/subject IDs without URL requests', async () => {
      const types = new Set<string>();
      for (const row of rows) {
        assert.equal(row.repository.id, repo.id); types.add(row.subject.type);
        const n = notificationSubjectNumber(adapter.config.giteaUrl, repo.owner, repo.name, row.subject.type, row.subject.url);
        if (n === null) { blockers.push('SUBJECT_CANONICAL_MAPPING_UNAVAILABLE'); continue; }
        const prefix = root + (row.subject.type === 'Pull' ? '/pulls/' : '/issues/');
        const result = await send(prefix + n, memberRead); assert.equal(result.status, 200); assert.equal(result.data.number, n); assert.equal(result.data.title, row.subject.title);
      }
      assert.deepEqual([...types].sort(), ['Issue', 'Pull']); observations.subjectMapping = { stableRepoId: true, stableNumber: true, types: [...types], urlFollowed: false };
    });
    await step('personal threads cannot be read by another actual OAuth actor; GET has no state mutation', async () => {
      const ownRows = await notifications(ownerRead); assert.equal(ownRows.status, 200); assert.ok(ownRows.data.length > 0);
      const ownerThread = ownRows.data[0].id, memberThread = rows[0].id;
      const a = await send('/api/v1/notifications/threads/' + ownerThread, memberRead), b = await send('/api/v1/notifications/threads/' + memberThread, ownerRead);
      observations.otherThread = { memberReadsOwner: a.status, ownerReadsMember: b.status };
      if (![403, 404].includes(a.status) || ![403, 404].includes(b.status)) blockers.push('NATIVE_THREAD_OWNER_ISOLATION_FAILED');
      const before = await send('/api/v1/notifications/threads/' + memberThread, memberRead), after = await send('/api/v1/notifications/threads/' + memberThread, memberRead);
      assert.equal(before.status, 200); assert.equal(after.status, 200); assert.deepEqual([before.data.unread, before.data.pinned], [after.data.unread, after.data.pinned]);
    });
    await step('current Issue API exposes explicit PR metadata while archived without relying on cached notification subject', async () => {
      assert.equal((await send(root, owner, 'PATCH', { archived: true })).status, 200);
      const states: Array<{ type: string; status: number; explicitPrMetadata: boolean }> = [];
      for (const row of rows) {
        const n = notificationSubjectNumber(adapter.config.giteaUrl, repo.owner, repo.name, row.subject.type, row.subject.url); assert.ok(n);
        const result = await send(root + '/issues/' + n, memberRead), explicitPrMetadata = row.subject.type === 'Pull' ? typeof result.data?.pull_request?.merged === 'boolean' : !result.data?.pull_request;
        states.push({ type: row.subject.type, status: result.status, explicitPrMetadata });
        if (result.status !== 200 || result.data?.number !== n || !explicitPrMetadata) blockers.push('ARCHIVED_CURRENT_SUBJECT_METADATA_UNAVAILABLE');
      }
      observations.archivedCurrentSubjects = states; assert.equal((await send(root, owner, 'PATCH', { archived: false })).status, 200);
    });
    if (portalVerification && blockers.length === 0) observations.portal = await verifyNotifications(adapter, service, owner, member, repo, passwords, work, memberRead);
    await step('archived repositories retain personal reads; revoked and deleted resources require current authorization', async () => {
      assert.equal((await send(root, owner, 'PATCH', { archived: true })).status, 200);
      const archived = await notifications(memberRead); assert.equal(archived.status, 200); assert.equal(archived.data.length, 20);
      await service.setMember(owner, repo, member.user.login, null);
      const after = await notifications(memberRead); assert.equal(after.status, 200); const detail = await send('/api/v1/notifications/threads/' + rows[0].id, memberRead);
      assert.equal((await send('/api/v1/repositories/' + repo.id, memberRead)).status, 404);
      observations.revoked = { listStatus: after.status, retainedThreads: after.data.length, directThreadStatus: detail.status, portalMustReauthorize: true, repositoryShapes: after.data.map((r: any) => ({ present: Object.hasOwn(r, 'repository'), null: r.repository === null, fields: r.repository && typeof r.repository === 'object' ? Object.keys(r.repository) : [], idType: typeof r.repository?.id })) };
      assert.equal((await send(root, owner, 'PATCH', { archived: false })).status, 200);
      // Delete only the named synthetic Issue created by this gate, never any pre-existing object.
      const deleted = await send(root + '/issues/' + first.number, owner, 'DELETE'); observations.deletedIssue = { deleteStatus: deleted.status, detailStatus: (await send(root + '/issues/' + first.number, ownerRead)).status };
      if (deleted.status !== 204 || observations.deletedIssue.detailStatus !== 404) blockers.push('DELETED_ISSUE_BEHAVIOR_NOT_VERIFIED');
    });
    completed = true;
  } finally {
    if (!completed) blockers.push('PROBE_DID_NOT_COMPLETE');
    writeFileSync(path.join(work, 'notification-capabilities.json'), JSON.stringify({ date: new Date().toISOString(), isolated: true, completed, decision: completed && blockers.length === 0 ? 'GO_NATIVE_ONLY' : 'NO_GO', checks, blockers, observations, productVerified: portalVerification && observations.portal?.completed === true, notificationWrites: false, credentialsRecorded: false }, null, 2));
  }
  return `B notification native: ${checks.length} groups; ${blockers.length ? 'NO_GO' : 'GO_NATIVE_ONLY'}; NOT_PORTAL_ACCEPTANCE`;
}
