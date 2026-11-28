import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { GiteaAdapter, OAUTH_SCOPES } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { ProjectAutomationStatus, ProjectAutomationAcknowledgement } from '../shared/project-automation';
import { ProjectCustomFields } from '../server/project-custom-fields';
import { ProjectEventStore } from '../server/project-event-store';
import { ProjectAutomation, projectAutomationFeatures } from '../server/project-automation';
import { verifyProjectAssigneeAutomation } from './verify-project-assignee-automation';

export async function verifyProjectAutomationHTTP(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>, startCoverage: () => string, afterHTTP?: (fields: ProjectCustomFields, scope: { key: string; projectId: number }, identity: Identity, repository: import('../shared/contracts').Repository) => Promise<void>) {
  const checks: string[] = []; let completed = false, phase = 'assignee worker regression';
  try {
    const previous = await verifyProjectAssigneeAutomation(adapter, service, owner, reader, passwords, work, restartNative, startCoverage, async (identity, repository) => {
      const nativeRoot = `/api/v1/repos/${repository.owner}/${repository.name}`, fixture = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(nativeRoot + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
      const project = await fixture('/projects', 'POST', { title: 'Public automation configuration', template_type: 'none', card_type: 'text_only' });
      const originURL = new URL(adapter.config.portalOrigin); originURL.port = String(Number(originURL.port) + 1); const origin = originURL.origin;
      const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Automation configuration original scopes', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
      const files = { events: path.join(work, 'http-events.sqlite'), fields: path.join(work, 'http-fields.sqlite') }, flags = Object.fromEntries(['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP', 'DEFAULTS', 'MULTI_SELECT', 'ITERATIONS', 'RECURRING', 'FORMULAS', 'REQUIRED', 'AUTOMATION', 'AUTOMATION_CONFIG'].map(key => ['WEB_PROJECTS_' + key + '_ENABLED', 'true']));
      const fields = new ProjectCustomFields(files.fields, adapter.config.giteaUrl), events = new ProjectEventStore(files.events), db = new DatabaseSync(files.events), currentRepo = await adapter.repo(identity, repository.id), scope = { key: JSON.stringify([currentRepo.id, currentRepo.ownerId, currentRepo.owner, currentRepo.name]), projectId: project.id };
      let revokeConfiguration = false, appNativePosts = 0, revokeAtNativeCall = 0, trace: string[] | undefined;
      const app = await createApp({ staticRoot: false, env: { MODE: 'gitea', NODE_ENV: 'test', GITEA_URL: adapter.config.giteaUrl, PORTAL_ORIGIN: origin, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_WRITE_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'http-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'http-campus.sqlite'), PROJECT_EVENT_DB_PATH: files.events, PROJECT_FIELDS_DB_PATH: files.fields, ...flags }, fetch: async (url, init) => {
        trace?.push(new URL(String(url)).pathname);
        if (revokeAtNativeCall > 0 && --revokeAtNativeCall === 0) await service.setMember(owner, repository, reader.user.login, 'read');
        const response = await fetch(url, init); if (init?.method === 'POST' && new URL(String(url)).pathname.startsWith('/api/v1/repos/')) appNativePosts++;
        if (revokeConfiguration && fields.automation(scope)?.enabled === false) { revokeConfiguration = false; await service.setMember(owner, repository, reader.user.login, 'read'); }
        return response;
      } });
      const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
      const login = async (actor: Identity) => {
        const page = await browser.newPage(); page.setDefaultTimeout(30000); const redirect = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(redirect.headers().location);
        assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]); const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
        await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
        const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
        assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); assert.equal((await (await page.request.get(origin + '/api/portal/v1/me')).json()).user.id, actor.user.id); return page;
      };
      const base = `/api/portal/v1/repos/${repository.id}/projects/${project.id}`;
      const api = async (page: Page, method: 'GET' | 'POST', suffix: string, body?: unknown, expected = 200) => {
        const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(), response = await page.request.fetch(origin + base + suffix, { method, timeout: 300000, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { data: JSON.stringify(body) }) });
        assert.equal(response.status(), expected, (await response.text()).slice(0, 1200)); assert.equal(response.headers()['cache-control'], 'no-store, private'); return response.json();
      };
      const positions = () => db.prepare('SELECT id,version,cursor FROM project_event_streams ORDER BY id').all();
      const issue = () => fixture('/issues', 'POST', { title: 'HTTP configured occurrence', body: 'PRIVATE-HTTP-AUTOMATION-BODY' });
      const join = async (id: number) => { const before = await fixture(`/projects/${project.id}/membership/reliable?target_id=${id}`); await fixture(`/projects/${project.id}/membership/reliable`, 'POST', { operation: 'attach', target_id: id, position: { unassigned: true }, expected_revision: before.revision }); };
      const ids = async (n: number) => ((await fixture('/issues/' + n)).assignees || []).map((u: any) => u.id).sort((a: number, b: number) => a - b);
      const moduleURL = (name: string) => JSON.stringify(pathToFileURL(path.resolve('server', name + '.ts')).href), features = projectAutomationFeatures(flags);
      const childSource = `import {readFileSync} from 'node:fs';import {GiteaAdapter} from ${moduleURL('gitea')};import {ProjectCustomFields} from ${moduleURL('project-custom-fields')};import {ProjectEventStore} from ${moduleURL('project-event-store')};import {ProjectAutomation} from ${moduleURL('project-automation')};const i=JSON.parse(readFileSync(0,'utf8')),a=new GiteaAdapter(i.config),e=new ProjectEventStore(i.files.events),f=new ProjectCustomFields(i.files.fields,i.config.giteaUrl),w=new ProjectAutomation(a,e,f,i.repo,i.project,async id=>{const u=await a.currentUser(i.identity);if(u.id!==i.identity.user.id)throw Error('actor changed');return {identity:i.identity,repo:await a.repo(i.identity,id)}},i.features);try{let r;for(let k=0;k<200;k++){r=await w.tick();if(r.state!=='processed')break;}process.stdout.write(JSON.stringify(r));}finally{f.close();e.close();}`;
      const child = () => JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', childSource], { input: JSON.stringify({ config: adapter.config, identity, files, repo: repository.id, project: project.id, features }), encoding: 'utf8', timeout: 180000, windowsHide: true }));
      try {
        await app.listen({ host: '127.0.0.1', port: Number(originURL.port) }); const page = await login(reader);
        phase = 'current actor HTTP setup and side-effect-free status'; const initial: ProjectAutomationStatus = await api(page, 'GET', '/automation'); assert.equal(initial.actorId, reader.user.id); assert.equal(initial.workerManagedExternally, true); assert.equal(initial.policy, undefined); assert.deepEqual(positions(), []);
        let schema = await api(page, 'POST', '/custom-fields', { revision: 0, name: 'Points', type: 'number' }); const points = schema.fields[0].id; schema = await api(page, 'POST', '/custom-fields/' + points + '/default', { revision: schema.revision, defaultValue: 5 });
        const configure = async (extra: Record<string, unknown> = {}, expected = 200) => { const s: ProjectAutomationStatus = await api(page, 'GET', '/automation'); return api(page, 'POST', '/automation/configure', { revision: s.policy?.revision || 0, fieldRevision: s.currentFieldRevision, actorId: s.actorId, confirm: true, defaults: true, iterations: [], enabled: true, assignee: { id: owner.user.id, login: owner.user.login }, ...extra }, expected); };
        let configured: ProjectAutomationStatus = await configure(); assert.equal(configured.policy!.actor, reader.user.id); const saved = positions(); for (let i = 0; i < 3; i++) await api(page, 'GET', '/automation'); assert.deepEqual(positions(), saved); assert.equal(appNativePosts, 0);
        checks.push('actual original four-scope browser OAuth configures explicit current actor and shared typed policy via registered HTTP; repeated status neither consumes events nor dispatches native writes');
        phase = 'HTTP configured independent worker effect'; const first = await issue(); await join(first.id); await api(page, 'GET', '/automation'); assert.deepEqual(await ids(first.number), []); assert.equal(fields.get(scope).cards[first.id], undefined); assert.equal(child().state, 'idle'); assert.deepEqual(await ids(first.number), [owner.user.id]); assert.equal(fields.get(scope).cards[first.id].values[points], 5);
        checks.push('registered HTTP policy is consumed by independent Node worker using same persistent files and real OAuth, while HTTP alone never executes new membership defaults or assignment');
        phase = 'HTTP pause backlog and closed archived disable'; await configure({ enabled: false }); const queued = await issue(); await join(queued.id); assert.equal(child().state, 'disabled'); assert.deepEqual(await ids(queued.number), []); await configure(); assert.equal(child().state, 'idle'); assert.deepEqual(await ids(queued.number), [owner.user.id]);
        await fixture(`/projects/${project.id}`, 'PATCH', { state: 'closed' }); await fixture('', 'PATCH', { archived: true }); await configure({ enabled: false }); await fixture('', 'PATCH', { archived: false }); await fixture(`/projects/${project.id}`, 'PATCH', { state: 'open' }); await configure();
        checks.push('actual HTTP pause holds backlog, resumption restores external worker effects, and closed Project plus archived repository still allow explicit policy disable');
        phase = 'actual cross-actor and writer revocation'; const other = await login(owner), beforeOther = positions(); await api(other, 'GET', '/automation', undefined, 409); await api(other, 'POST', '/automation/configure', { revision: fields.automation(scope)!.revision, fieldRevision: fields.revision(scope), actorId: owner.user.id, confirm: true, defaults: true, iterations: [], enabled: true }, 409); assert.deepEqual(positions(), beforeOther);
        await service.setMember(owner, repository, reader.user.login, 'read'); const rejected = await api(page, 'GET', '/automation', undefined, 409); assert.doesNotMatch(JSON.stringify(rejected), /stream|epoch|PRIVATE|defaults/); await service.setMember(owner, repository, reader.user.login, 'write'); await api(page, 'GET', '/automation');
        checks.push('real different actor including repository owner cannot take over or consume another actor policy; actual writer downgrade denies status without policy leakage and restoration resumes');
        phase = 'actual revocation at final repository authorization response'; trace = []; await api(page, 'GET', '/automation'); const lastTrace = trace; trace = undefined; assert.equal(lastTrace.at(-1), '/api/v1/repositories/' + repository.id); revokeAtNativeCall = lastTrace.length; const savedPosition = positions(); const finalRejected = await api(page, 'GET', '/automation', undefined, 409); assert.equal(revokeAtNativeCall, 0); assert.doesNotMatch(JSON.stringify(finalRejected), /stream|epoch|PRIVATE|defaults/); assert.deepEqual(positions(), savedPosition); await service.setMember(owner, repository, reader.user.login, 'write'); await api(page, 'GET', '/automation');
        checks.push('actual collaborator downgrade at the final awaited native repository request is rejected without policy or cursor exposure; no user-only await follows authorization');
        phase = 'actual configuration committed before writer revocation'; revokeConfiguration = true; const uncertain = await configure({ enabled: false }, 409); assert.equal(uncertain.error.code, 'PROJECT_AUTOMATION_CONFIG_UNCERTAIN'); assert.equal(revokeConfiguration, false); assert.equal(fields.automation(scope)!.enabled, false); await service.setMember(owner, repository, reader.user.login, 'write'); const observed = await api(page, 'GET', '/automation'); assert.equal(observed.policy.enabled, false); await configure();
        checks.push('actual writer revocation after configuration SQL commit yields explicit uncertain response; restored current HTTP observation sees saved revision without compensation or native dispatch');
        phase = 'actual lost native result resolved through HTTP observation'; const lost = await issue(); await join(lost.id); let posts = 0;
        const lossy = new GiteaAdapter(adapter.config, async (url, init) => { const response = await fetch(url, init); if (init?.method === 'POST' && new URL(String(url)).pathname.endsWith('/assignee/reliable')) { posts++; assert.equal(response.status, 200); await response.arrayBuffer(); throw Error('lost actual committed response'); } return response; });
        const worker = new ProjectAutomation(lossy, events, fields, repository.id, project.id, async id => { await adapter.currentUser(identity); return { identity, repo: await adapter.repo(identity, id) }; }, features);
        for (let i = 0; i < 200 && !fields.pendingAutomation(scope); i++) await worker.tick(); assert.equal(posts, 1); assert.deepEqual(await ids(lost.number), [owner.user.id]); assert.equal(child().state, 'unknown');
        const pending: ProjectAutomationStatus = await api(page, 'GET', '/automation'), beforeFields = fields.get(scope), receipt: ProjectAutomationAcknowledgement = await api(page, 'POST', '/automation/acknowledge', { actorId: reader.user.id, confirm: true, eventKey: pending.pending!.key, fieldRevision: pending.currentFieldRevision, ruleRevision: pending.policy!.revision });
        assert.equal(receipt.repeatsEffect, false); assert.equal(receipt.receipt.resolution!.priorStatus, 'unknown'); assert.equal(receipt.originalAuthorizationCertified, false); assert.deepEqual(receipt.receipt.resolution!.assignment!.assigneeIds, [owner.user.id]); assert.deepEqual(fields.get(scope), beforeFields); assert.equal(posts, 1); assert.equal(appNativePosts, 0); assert.equal(fields.pendingAutomation(scope), undefined); assert.equal((await fixture('/issues/' + lost.number)).body, 'PRIVATE-HTTP-AUTOMATION-BODY');
        checks.push('actual native commit with lost result is blocked across independent worker restart; registered HTTP acknowledgement only observes current assignment and retains UNKNOWN history without second native POST or field change');
        await afterHTTP?.(fields, scope, identity, repository);
      } finally { await browser.close(); await app.close(); db.close(); fields.close(); events.close(); }
    });
    completed = true; return previous + `; public automation configuration ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'project-automation-http.json'), JSON.stringify({ completed, phase, checks, realOAuth: true, originalScopes: [...OAUTH_SCOPES], actualRegisteredHTTP: true, actualIndependentWorker: true, realWriterRevocationAfterConfiguration: true, nativeBusinessRowsSeeded: false, consumerPositionsSeeded: false, credentialPersistence: false, HTTPStartsWorker: false, generalizedAutomation: false, actorMigration: false, fullR02_4: false, deployed: false }, null, 2)); }
}
