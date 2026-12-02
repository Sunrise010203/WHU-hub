import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';
import { parseProjectEventPage } from '../server/project-event-contract';

export async function verifyProjectEventsNative(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>, startCoverage: () => string, consume?: (identity: Identity, repository: Repository) => Promise<void>) {
  const origin = adapter.config.portalOrigin, native = adapter.config.giteaUrl;
  const source = await service.create(owner, { name: 'project-events-source', description: 'Project event stream acceptance fixture', visibility: 'private' });
  const peer = await service.create(owner, { name: 'project-events-hidden', description: 'Inaccessible Project event scope fixture', visibility: 'private' });
  await service.setMember(owner, source, reader.user.login, 'read');
  const root = `/api/v1/repos/${source.owner}/${source.name}`, other = `/api/v1/repos/${peer.owner}/${peer.name}`;
  const fixture = async (selected: string, suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(selected + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const a = await fixture(root, '/issues', 'POST', { title: 'Observed issue', body: 'PRIVATE-SYNTHETIC-EVENT-ISSUE' });
  const hidden = await fixture(other, '/issues', 'POST', { title: 'Hidden issue', body: 'HIDDEN-SYNTHETIC-EVENT-ISSUE' });
  const project = await fixture(root, '/projects', 'POST', { title: 'Baseline project', template_type: 'none', card_type: 'text_only' });
  await fixture(other, '/projects', 'POST', { title: 'Hidden project', template_type: 'none', card_type: 'text_only' });
  const base = (await fixture(root, '')).default_branch;
  await fixture(root, '/branches', 'POST', { new_branch_name: 'event-pull', old_branch_name: base });
  await fixture(root, '/contents/event.txt', 'POST', { branch: 'event-pull', message: 'Synthetic event PR', content: Buffer.from('Synthetic\n').toString('base64') });
  const pr = await fixture(root, '/pulls', 'POST', { title: 'Observed PR', body: 'PRIVATE-SYNTHETIC-EVENT-PR', base, head: 'event-pull' });
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Project events four-scope native acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  let authorization: string | undefined, completed = false, phase = 'startup', successes = 0, decoded = 0;
  const checks: string[] = [], errors: string[] = [], requests: Array<{ path: string; status: number }> = [];
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: native, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'events-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'events-campus.sqlite') }, fetch: async (url, init) => {
    const response = await fetch(url, init);
    if (new URL(String(url)).pathname === '/api/v1/user' && response.ok && (await response.clone().json()).id === reader.user.id) authorization = new Headers(init?.headers).get('Authorization') || undefined;
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const read = async (cursor?: string, status = 200, selected = root, auth?: string) => {
    const suffix = selected + '/projects/events/reliable' + (cursor === undefined ? '' : '?cursor=' + encodeURIComponent(cursor));
    const response = await fetch(native + suffix, { redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { Authorization: auth || authorization! } });
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(await response.arrayBuffer());
    requests.push({ path: suffix, status: response.status }); assert.equal(response.status, status, raw);
    if (status !== 200) { assert.equal(response.headers.get('x-gitea-project-events'), null); for (const key of ['capability', 'baseline', 'events', 'next_cursor', 'epoch']) assert.ok(!Object.hasOwn(JSON.parse(raw), key)); return undefined; }
    assert.equal(response.headers.get('cache-control'), 'no-store, private');
    successes++; assert.equal(response.headers.get('x-gitea-project-events'), 'guarded-v1');
    parseProjectEventPage({ status: response.status, headers: response.headers, data: Buffer.from(raw) }, { actorId: reader.user.id, repositoryId: source.id, ...(cursor === undefined ? {} : { cursor, epoch: first.epoch, coverageObservedUnix: first.coverage_observed_unix }) });
    const value = JSON.parse(raw);
    assert.deepEqual(Object.keys(value).sort(), ['actor_id', 'baseline', 'baseline_present', 'capability', 'caught_up', 'coverage_observed_unix', 'epoch', 'events', 'next_cursor', 'repository_id'].sort());
    assert.equal(value.capability, 'project-events-guarded-v1'); assert.equal(value.actor_id, reader.user.id); assert.equal(value.repository_id, source.id); assert.match(value.epoch, /^[A-Z2-7]{26,64}$/i);
    assert.equal(typeof value.baseline_present, 'boolean'); assert.equal(typeof value.caught_up, 'boolean'); assert.equal(Number.isSafeInteger(value.coverage_observed_unix), true); assert.match(value.next_cursor, /^[A-Za-z0-9_-]+$/);
    assert.ok(Array.isArray(value.baseline)); assert.ok(Array.isArray(value.events)); assert.ok(value.events.length <= 100);
    for (const row of value.baseline) {
      assert.deepEqual(Object.keys(row).sort(), ['data', 'entity_id', 'issue_id', 'key', 'kind', 'project_id'].sort()); assert.match(row.key, /^[a-f0-9]{64}$/);
      assert.ok(['project', 'column', 'membership', 'issue'].includes(row.kind)); const data = JSON.parse(row.data); assert.equal(data.id, row.entity_id); assert.equal(data.repo_id, source.id);
    }
    for (const row of value.events) {
      assert.deepEqual(Object.keys(row).sort(), ['after_data', 'before_data', 'issue_id', 'key', 'kind', 'observed_unix', 'project_id'].sort()); assert.match(row.key, /^[a-f0-9]{64}$/);
      assert.match(row.kind, /^(project|column|membership|issue)\.(created|updated|deleted|imported)$/); assert.ok(Number.isSafeInteger(row.observed_unix));
      for (const data of [JSON.parse(row.before_data), JSON.parse(row.after_data)]) if (data !== null) assert.equal(data.repo_id, source.id);
    }
    assert.ok(!raw.includes('Hidden project') && !raw.includes('HIDDEN-SYNTHETIC-EVENT-ISSUE')); decoded++; return value;
  };
  const step = async (name: string, action: () => Promise<void>) => { phase = name; await action(); checks.push(name); };
  let first: any, cursor: string, lastEvents: any[] = [];
  const drain = async () => {
    const events: any[] = [];
    for (let pages = 0; pages < 100; pages++) {
      const page = await read(cursor); assert.equal(page.baseline_present, false); assert.deepEqual(page.baseline, []); events.push(...page.events); cursor = page.next_cursor;
      if (page.caught_up) return events;
    }
    throw new Error('Bounded synthetic feed did not catch up');
  };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const page = await browser.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const redirect = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(redirect.headers().location); assert.equal(redirect.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(reader.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(reader.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); assert.ok(authorization);
    await step('explicit CLI installation only, same epoch retained, immutable scoped baseline for original four-scope reader', async () => {
      await read(undefined, 409); const installed = startCoverage(); assert.equal(startCoverage(), installed);
      first = await read(); assert.equal(first.baseline_present, true); assert.ok(first.baseline.some((r: any) => r.kind === 'project' && r.entity_id === project.id)); assert.ok(first.baseline.some((r: any) => r.kind === 'issue' && r.entity_id === a.id)); cursor = first.next_cursor;
      const current = await adapter.repo(reader, source.id); assert.equal(current.permissions.write, false); assert.equal(current.permissions.admin, false);
    });
    await step('actual Issue close reopen assignee and PR completion facts, peer mutations never disclosed', async () => {
      await fixture(root, '/issues/' + a.number, 'PATCH', { state: 'closed' }); await fixture(root, '/issues/' + a.number, 'PATCH', { state: 'open', assignees: [reader.user.login] });
      await fixture(other, '/issues/' + hidden.number, 'PATCH', { state: 'closed' });
      await fixture(root, '/pulls/' + pr.number + '/merge', 'POST', { Do: 'merge', delete_branch_after_merge: false });
      const events = await drain(); const issue = events.filter((r: any) => r.kind === 'issue.updated' && r.issue_id === a.id).map((r: any) => JSON.parse(r.after_data));
      assert.ok(issue.some((r: any) => r.is_closed)); assert.ok(issue.some((r: any) => !r.is_closed && r.assignee_ids.includes(reader.user.id)));
      assert.ok(events.some((r: any) => r.kind === 'issue.updated' && r.issue_id !== a.id && JSON.parse(r.after_data).is_pull && JSON.parse(r.after_data).pull_known && JSON.parse(r.after_data).has_merged));
      assert.deepEqual((await read()).baseline, first.baseline);
    });
    await step('post-baseline Project column membership and deletion tombstones retain provable origin', async () => {
      const p = await fixture(root, '/projects', 'POST', { title: 'Post-baseline project', template_type: 'none', card_type: 'text_only' });
      await fixture(root, `/projects/${p.id}/columns`, 'POST', { title: 'Recorded column' });
      const before = await fixture(root, `/projects/${p.id}/membership/reliable?target_id=${a.id}`);
      await fixture(root, `/projects/${p.id}/membership/reliable`, 'POST', { operation: 'attach', target_id: a.id, position: { unassigned: true }, expected_revision: before.revision });
      await fixture(root, `/projects/${p.id}`, 'DELETE');
      const ephemeral = await fixture(root, '/issues', 'POST', { title: 'Deleted after observation' }); await fixture(root, '/issues/' + ephemeral.number, 'DELETE');
      const events = await drain(); for (const kind of ['project.created', 'column.created', 'membership.created', 'membership.deleted', 'column.deleted', 'project.deleted']) assert.ok(events.some((r: any) => r.kind === kind && r.project_id === p.id), kind);
      assert.ok(events.some((r: any) => r.kind === 'issue.deleted' && r.issue_id === ephemeral.id && r.after_data === 'null'));
    });
    await step('opaque cursor rejects tampering actor substitution and repository substitution without success proof', async () => {
      await read(cursor.slice(0, -5) + 'AAAAA', 400); await read(cursor, 400, root, 'token ' + owner.accessToken); await read(cursor, 404, other);
    });
    await step('current membership and unit revocation reject retained cursor; restoration reauthorizes', async () => {
      await service.setMember(owner, source, reader.user.login, null); await read(cursor, 404); await service.setMember(owner, source, reader.user.login, 'read');
      for (const field of ['has_issues', 'has_pull_requests']) { await fixture(root, '', 'PATCH', { [field]: false }); await read(cursor, 404); await fixture(root, '', 'PATCH', { [field]: true }); }
      await read(cursor); await read(undefined, 200);
    });
    await step('native restart retains coverage cursor and stable replay identities without read-side writes', async () => {
      await fixture(root, '/issues/' + a.number, 'PATCH', { state: 'closed' }); const saved = cursor; lastEvents = await drain(); assert.ok(lastEvents.length > 0);
      await restartNative(); assert.equal((await read(saved)).epoch, first.epoch); assert.deepEqual((await read(saved)).events, lastEvents); assert.deepEqual((await read()).baseline, first.baseline);
      assert.match(startCoverage(), new RegExp('epoch=' + first.epoch)); assert.equal((await fixture(root, '/issues/' + a.number)).body, a.body); assert.equal((await fixture(root, '/pulls/' + pr.number)).merged, true); assert.deepEqual(errors, []); assert.equal(successes, decoded);
    });
    if (consume) await step('internal durable consumer uses current OAuth authorization and resumes after revocation and restart', async () => {
      assert.match(authorization!, /^Bearer /); await consume({ ...reader, accessToken: authorization!.slice(7), oauthScopes: [...OAUTH_SCOPES] }, source);
    });
    completed = true; return `Project events native OAuth: ${checks.length} groups`;
  } finally {
    authorization = undefined; await browser.close(); await app.close();
    writeFileSync(path.join(work, 'project-events-native.json'), JSON.stringify({ completed, phase, checks, errors, requests, successes, decoded, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, seededBusinessRows: false, fixtureMutationsSeparate: true, scope: 'NATIVE_AUTHORIZED_EVENT_FEED_ONLY_NOT_PORTAL_WORKER_AUTOMATION_OR_BURNDOWN', fullR02_4: false, productionEnabled: false, newUi: false }, null, 2));
  }
}
