// Fresh fictional fixture only. The separate provisioner never becomes a product identity.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { verifyOrganizations } from './verify-organizations';

export async function verifyOrganizationCapabilities(adapter: GiteaAdapter, alice: Identity, bob: Identity, outsider: Identity, provisioner: Identity, passwords: Map<string, string>, work: string, portalVerification = false) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const send = async (url: string, actor: Identity, method = 'GET', body?: unknown) => {
    assert.ok(url.startsWith('/api/v1/'));
    const r = await fetch(adapter.config.giteaUrl + url, { method, redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${actor.accessToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const chunks: Uint8Array[] = []; let size = 0; const reader = r.body?.getReader();
    if (reader) for (;;) { const next = await reader.read(); if (next.done) break; size += next.value.byteLength; if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error('Organization probe response limit'); } chunks.push(next.value); }
    const bytes = Buffer.concat(chunks), text = bytes.toString('utf8'); assert.deepEqual(Buffer.from(text), bytes);
    return { status: r.status, data: text ? JSON.parse(text) : null };
  };
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log('PASS B organization native: ' + name); };
  const oauth = async (actor: Identity, expected: readonly string[]) => {
    const state = randomBytes(24).toString('hex'), verifier = randomBytes(32).toString('base64url');
    let accept!: (code: string) => void;
    const codePromise = new Promise<string>(resolve => { accept = resolve; });
    const server = createServer((req, res) => {
      const u = new URL(req.url!, 'http://127.0.0.1');
      if (req.method !== 'GET' || u.pathname !== '/callback' || u.searchParams.get('state') !== state || !u.searchParams.get('code') || u.searchParams.has('error')) { res.writeHead(400).end(); return; }
      res.setHeader('Cache-Control', 'no-store'); res.end('Isolated organization OAuth probe'); accept(u.searchParams.get('code')!);
    });
    await new Promise<void>((resolve, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', resolve); });
    const address = server.address(); assert.ok(address && typeof address !== 'string'); const redirect = `http://127.0.0.1:${address.port}/callback`;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    try {
      const app = await send('/api/v1/user/applications/oauth2', alice, 'POST', { name: 'Isolated organization read OAuth', redirect_uris: [redirect], confidential_client: true }); assert.equal(app.status, 201);
      browser = await chromium.launch({ channel: 'msedge', headless: true }); const page = await browser.newPage();
      const query = new URLSearchParams({ client_id: app.data.client_id, redirect_uri: redirect, response_type: 'code', state, scope: expected.join(' '), code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
      await page.goto(adapter.config.giteaUrl + '/login/oauth/authorize?' + query);
      await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);
      await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); await page.getByRole('button', { name: /授权|Authorize/ }).click(); await page.waitForURL(redirect + '?**');
      const r = await fetch(adapter.config.giteaUrl + '/login/oauth/access_token', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: app.data.client_id, client_secret: app.data.client_secret, grant_type: 'authorization_code', redirect_uri: redirect, code: await codePromise, code_verifier: verifier }) });
      assert.equal(r.status, 200); const token = await r.json(); assert.ok(token.access_token && token.token_type?.toLowerCase() === 'bearer'); let scope = token.scope;
      if (scope === undefined) {
        const intro = await fetch(adapter.config.giteaUrl + '/login/oauth/introspect', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Basic ${Buffer.from(`${app.data.client_id}:${app.data.client_secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: token.access_token, token_type_hint: 'access_token' }) });
        assert.equal(intro.status, 200); const data = await intro.json(); assert.equal(data.active, true); scope = data.scope;
      }
      assert.equal(typeof scope, 'string'); assert.deepEqual(scope.trim().split(/\s+/).sort(), [...expected].sort());
      const identity: Identity = { user: { ...actor.user }, accessToken: token.access_token, oauthScopes: [...expected] }; assert.equal((await adapter.currentUser(identity)).id, actor.user.id); return identity;
    } finally { await browser?.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  };
  const pages = async (actor: Identity, kind: 'orgs' | 'teams') => {
    const result = [];
    for (const p of [1, 2, 3]) { const r = await send(`/api/v1/user/${kind}?page=${p}&limit=20`, actor); assert.equal(r.status, 200); assert.ok(Array.isArray(r.data)); result.push(r.data); }
    return result;
  };
  try {
    assert.notEqual(provisioner.user.id, alice.user.id); assert.notEqual(provisioner.user.id, bob.user.id);
    const orgs: any[] = [], teams: any[] = []; let hidden: any;
    await step('separate approved fixture-only provisioner creates 21 private orgs and private direct-member teams', async () => {
      for (let i = 1; i <= 21; i++) {
        const login = 'org-read-' + String(i).padStart(2, '0');
        const org = await send('/api/v1/orgs', provisioner, 'POST', { username: login, full_name: 'Synthetic organization ' + i, visibility: 'private' }); assert.equal(org.status, 201); orgs.push(org.data);
        const team = await send(`/api/v1/orgs/${login}/teams`, provisioner, 'POST', { name: 'members', permission: 'read', units: ['repo.code', 'repo.issues'], visibility: 'private', includes_all_repositories: false, can_create_org_repo: false }); assert.equal(team.status, 201); teams.push(team.data);
        assert.equal((await send(`/api/v1/teams/${team.data.id}/members/${bob.user.login}`, provisioner, 'PUT')).status, 204);
      }
      const first = orgs[0].name, listed = await send(`/api/v1/orgs/${first}/teams?page=1&limit=20`, provisioner); assert.equal(listed.status, 200);
      const owners = listed.data.find((t: any) => t.name === 'Owners'); assert.ok(owners);
      assert.equal((await send(`/api/v1/teams/${owners.id}/members/${alice.user.login}`, provisioner, 'PUT')).status, 204);
      const r = await send(`/api/v1/orgs/${first}/teams`, provisioner, 'POST', { name: 'hidden-members', permission: 'read', units: ['repo.code'], visibility: 'private' }); assert.equal(r.status, 201); hidden = r.data;
      observations.fixture = { privateOrganizations: 21, directMemberPrivateTeams: 21, hiddenPrivateTeam: true, provisionerSeparateFromProductActors: true, productWriteOrganizationScope: false };
    });
    let reader: Identity, owner: Identity, outside: Identity, five: Identity;
    await step('real OAuth exact four scopes and notification five scopes read the same personal sets without organization write grants', async () => {
      reader = await oauth(bob, OAUTH_SCOPES); owner = await oauth(alice, OAUTH_SCOPES); outside = await oauth(outsider, OAUTH_SCOPES); five = await oauth(bob, [...OAUTH_SCOPES, 'read:notification']);
      for (const kind of ['orgs', 'teams'] as const) { const a = (await pages(reader, kind)).flat(), b = (await pages(five, kind)).flat(); assert.deepEqual(a.map((x: any) => x.id).sort(), b.map((x: any) => x.id).sort()); }
      assert.equal((await send('/api/v1/orgs', reader, 'POST', { username: 'forbidden-org', visibility: 'private' })).status, 403);
      assert.equal((await send(`/api/v1/teams/${teams[0].id}`, reader, 'PATCH', { name: 'forbidden-edit' })).status, 403);
      observations.scopes = { exactFour: OAUTH_SCOPES, exactFive: [...OAUTH_SCOPES, 'read:notification'], realOAuthActors: 3, productOrgWriteStatus: 403 };
    });
    await step('personal org and team pagination20/1/0 preserves exact distinct fixture IDs and stable minimal fields', async () => {
      for (const [kind, expected] of [['orgs', orgs], ['teams', teams]] as const) {
        const result = await pages(reader!, kind); assert.deepEqual(result.map(p => p.length), [20, 1, 0]); const rows = result.flat(); assert.equal(new Set(rows.map((r: any) => r.id)).size, 21); assert.deepEqual(rows.map((r: any) => r.id).sort(), expected.map((r: any) => r.id).sort());
        for (const r of rows) if (kind === 'orgs') { assert.equal(typeof r.name, 'string'); assert.equal(typeof r.full_name, 'string'); } else { assert.equal(typeof r.name, 'string'); assert.ok(r.organization?.id); assert.ok(orgs.some(o => o.id === r.organization.id)); }
      }
      observations.pagination = { orgs: [20, 1, 0], teams: [20, 1, 0], exactIds: true };
    });
    await step('outsiders see no private memberships; org owner personal team list does not imply membership in hidden teams', async () => {
      for (const kind of ['orgs', 'teams'] as const) assert.equal((await pages(outside!, kind)).flat().length, 0);
      const ownerOrgs = (await pages(owner!, 'orgs')).flat(), ownerTeams = (await pages(owner!, 'teams')).flat(); assert.deepEqual(ownerOrgs.map((r: any) => r.id), [orgs[0].id]);
      assert.ok(ownerTeams.some((r: any) => r.name === 'Owners')); observations.ownerPersonalTeams = ownerTeams.map((r: any) => ({ name: r.name, id: r.id }));
      const memberTeams = (await pages(reader!, 'teams')).flat(); assert.ok(!memberTeams.some((r: any) => r.id === hidden.id));
      const detail = await send(`/api/v1/teams/${hidden.id}`, reader!); observations.hiddenTeamNonmemberDetailStatus = detail.status; assert.ok([403, 404].includes(detail.status));
      assert.ok([403, 404].includes((await send(`/api/v1/orgs/${orgs[0].name}`, outside!)).status));
    });
    if (portalVerification) observations.portal = await verifyOrganizations(adapter, alice, bob, outsider, provisioner, passwords, orgs, teams, hidden, work);
    await step('current rename and team revocation change personal lists immediately; no cached membership or effective repository permission inferred', async () => {
      const org = orgs[0], team = teams[0];
      assert.equal((await send(`/api/v1/teams/${team.id}`, provisioner, 'PATCH', { name: 'renamed-members' })).status, 200);
      assert.equal((await pages(reader!, 'teams')).flat().find((r: any) => r.id === team.id)?.name, 'renamed-members');
      assert.equal((await send(`/api/v1/orgs/${org.name}`, provisioner, 'PATCH', { full_name: 'Renamed organization display' })).status, 200);
      assert.equal((await pages(reader!, 'orgs')).flat().find((r: any) => r.id === org.id)?.full_name, 'Renamed organization display');
      assert.equal((await send(`/api/v1/teams/${team.id}/members/${bob.user.login}`, provisioner, 'DELETE')).status, 204);
      assert.ok(!(await pages(reader!, 'teams')).flat().some((r: any) => r.id === team.id));
      observations.afterTeamRevocation = { personalTeamRemoved: true, orgMembershipRetained: (await pages(reader!, 'orgs')).flat().some((r: any) => r.id === org.id) };
      assert.equal((await send(`/api/v1/teams/${team.id}/members/${bob.user.login}`, provisioner, 'PUT')).status, 204);
    });
    await step('organization revocation and fixture deletion remove private personal records and deny stale detail reads', async () => {
      const org = orgs[0]; assert.equal((await send(`/api/v1/orgs/${org.name}/members/${bob.user.login}`, provisioner, 'DELETE')).status, 204);
      assert.ok(!(await pages(reader!, 'orgs')).flat().some((r: any) => r.id === org.id)); assert.ok(!(await pages(reader!, 'teams')).flat().some((r: any) => r.organization.id === org.id));
      const detail = await send(`/api/v1/orgs/${org.name}`, reader!); assert.ok([403, 404].includes(detail.status)); observations.afterOrgRevocation = { personalRecordsRemoved: true, detailStatus: detail.status };
      assert.equal((await send(`/api/v1/orgs/${org.name}`, provisioner, 'DELETE')).status, 204);
      assert.ok(!(await pages(owner!, 'orgs')).flat().some((r: any) => r.id === org.id)); assert.ok(!(await pages(owner!, 'teams')).flat().some((r: any) => r.organization.id === org.id));
    });
    completed = true;
  } finally {
    writeFileSync(path.join(work, 'organization-capabilities.json'), JSON.stringify({ completed, decision: completed ? 'GO_NATIVE_ONLY' : 'NO_GO', checks, observations, productVerified: observations.portal?.completed === true, productionEnabled: false, credentialsRecorded: false }, null, 2));
  }
  return `B organization native: ${checks.length} groups; GO_NATIVE_ONLY; NOT_PORTAL_ACCEPTANCE`;
}
