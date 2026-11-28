import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { GiteaAdapter, OAUTH_SCOPES, validateScopes } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { ProjectCustomFields } from '../server/project-custom-fields';
import type { ProjectFieldRule } from '../shared/project-field-rules';
import { verifyProjectRuleNativeActions } from './verify-project-rule-native-actions';

export async function verifyProjectRuleHandoff(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>, startCoverage: () => string, afterHandoff?: (identity: Identity, repository: import('../shared/contracts').Repository) => Promise<void>) {
  const checks: string[] = []; let completed = false, phase = 'native actions and all old chains';
  try {
    const prior = await verifyProjectRuleNativeActions(adapter, service, owner, reader, passwords, work, restartNative, startCoverage, async (_identity, repository) => {
      const root = `/api/v1/repos/${repository.owner}/${repository.name}`, fixture = async (suffix: string, method = 'GET', body?: unknown) => {
        const r = await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }); assert.ok(r.status >= 200 && r.status < 300, `${suffix}: ${r.status}`); return r.data;
      };
      const project = await fixture('/projects', 'POST', { title: 'Explicit actor handoff', template_type: 'none', card_type: 'text_only' }), repo = await adapter.repo(owner, repository.id), url = new URL(adapter.config.portalOrigin); url.port = String(Number(url.port) + 5); const origin = url.origin;
      const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Handoff original scopes', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
      const files = { events: path.join(work, 'handoff-events.sqlite'), fields: path.join(work, 'handoff-fields.sqlite') }, fields = new ProjectCustomFields(files.fields, adapter.config.giteaUrl), db = new DatabaseSync(files.fields), scope = { key: JSON.stringify([repo.id, repo.ownerId, repo.owner, repo.name]), projectId: project.id };
      const flags = Object.fromEntries(['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP', 'MULTI_SELECT', 'ITERATIONS', 'RECURRING', 'FORMULAS', 'REQUIRED', 'FIELD_RULES', 'FIELD_RULES_CONFIG', 'FIELD_RULE_NATIVE_ACTIONS', 'FIELD_RULE_HANDOFF'].map(k => ['WEB_PROJECTS_' + k + '_ENABLED', 'true']));
      const env = { MODE: 'gitea', NODE_ENV: 'test', GITEA_URL: adapter.config.giteaUrl, PORTAL_ORIGIN: origin, GITEA_CLIENT_ID: oauth.client_id as string, GITEA_CLIENT_SECRET: oauth.client_secret as string, WEB_WRITE_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'handoff-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'handoff-campus.sqlite'), PROJECT_EVENT_DB_PATH: files.events, PROJECT_FIELDS_DB_PATH: files.fields, ...flags };
      const credentials = new Map<number, string>(); let loggingActor = 0, writes = 0, revokeBefore = false, revokeAfter = false;
      const makeApp = () => createApp({ staticRoot: false, env, fetch: async (u, init) => {
        const p = new URL(String(u)).pathname;
        if (init?.method && init.method !== 'GET' && p.startsWith('/api/v1/repos/')) writes++;
        if (revokeBefore && p.endsWith('/events/reliable')) { revokeBefore = false; await service.setMember(owner, repository, reader.user.login, 'read'); }
        if (revokeAfter && p.endsWith('/membership/reliable') && db.prepare("SELECT 1 FROM project_rule_handoff_records WHERE status='accepted' AND json_extract(data,'$.to.id')=?").get(reader.user.id)) { revokeAfter = false; await service.setMember(owner, repository, reader.user.login, 'read'); }
        const r = await fetch(u, init); if (p === '/login/oauth/access_token' && r.status === 200) { const token = await r.clone().json() as any; if (token.scope !== undefined) validateScopes(token.scope); credentials.set(loggingActor, token.access_token); } if (p === '/login/oauth/introspect' && r.status === 200) { const value = await r.clone().json() as any; assert.equal(value.active, true); validateScopes(value.scope); } return r;
      } });
      let app = await makeApp(); const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true }), pages: Page[] = [];
      const login = async (actor: Identity) => {
        loggingActor = actor.user.id; const p = await browser.newPage(); pages.push(p); p.setDefaultTimeout(30000);
        const redirect = await p.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(redirect.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
        const callback = p.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await p.goto(target.href); await p.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await p.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await p.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
        const consent = p.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await p.waitForURL(origin + '/'); assert.ok(credentials.get(actor.user.id)); return p;
      };
      const api = async (p: Page, method: 'GET' | 'POST', suffix: string, body?: unknown, expected: number | number[] = 200) => {
        const me = await (await p.request.get(origin + '/api/portal/v1/me')).json(), r = await p.request.fetch(`${origin}/api/portal/v1/repos/${repo.id}/projects/${project.id}${suffix}`, { method, timeout: 300000, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { data: JSON.stringify(body) }) }); assert.ok((Array.isArray(expected) ? expected : [expected]).includes(r.status()), `${r.status()}: ${(await r.text()).slice(0, 1400)}`); return r.json();
      };
      const configure = async (p: Page, actor: Identity, rules: ProjectFieldRule[], enabled: boolean) => { const state = await api(p, 'GET', '/field-rules'); return api(p, 'POST', '/field-rules/configure', { actorId: actor.user.id, confirm: true, revision: state.policy?.revision || 0, fieldRevision: state.currentFieldRevision, rules, enabled }); };
      const offer = (p: Page, from: Identity, to: Identity, expected = 200) => api(p, 'POST', '/field-rules/handoffs/offer', { actorId: from.user.id, confirm: true, revision: fields.fieldRulePolicy(scope)!.revision, fieldRevision: fields.revision(scope), to: { id: to.user.id, login: to.user.login } }, expected);
      const resolve = (p: Page, actor: Identity, id: string, action: 'cancel' | 'accept', expected: number | number[] = 200) => api(p, 'POST', '/field-rules/handoffs/' + id + '/' + action, { actorId: actor.user.id, confirm: true, revision: 1, fieldRevision: fields.revision(scope), ...(action === 'accept' ? { skipBacklog: true } : {}) }, expected);
      const edit = async (id: number) => { const c = await fixture(`/projects/${project.id}/membership/reliable?target_id=${id}`); await fixture(`/projects/${project.id}/membership/reliable`, 'POST', { operation: 'attach', target_id: id, position: { unassigned: true }, expected_revision: c.revision }); };
      const issue = () => fixture('/issues', 'POST', { title: 'Current actor handoff event' });
      const source = `import{ProjectCustomFields}from './server/project-custom-fields.ts';import{ProjectEventStore}from './server/project-event-store.ts';import{ProjectFieldRuleWorker,projectFieldRuleFeatures}from './server/project-field-rule-worker.ts';import{GiteaAdapter,OAUTH_SCOPES}from './server/gitea.ts';const e=process.env,a=new GiteaAdapter({giteaUrl:e.GITEA_URL,clientId:'',clientSecret:'',portalOrigin:''}),i={user:{id:Number(e.ACTOR),login:'',name:''},accessToken:e.TOKEN,oauthScopes:[...OAUTH_SCOPES]};i.user=await a.currentUser(i);const f=new ProjectCustomFields(e.PROJECT_FIELDS_DB_PATH,e.GITEA_URL),s=new ProjectEventStore(e.PROJECT_EVENT_DB_PATH),w=new ProjectFieldRuleWorker(a,s,f,Number(e.REPO),Number(e.PROJECT),async id=>({identity:i,repo:await a.repo(i,id)}),projectFieldRuleFeatures(e));try{let r;for(let n=0;n<1000;n++){r=await w.tick();if(r.state!=='processed')break;}if(r.state!=='idle'&&r.state!=='disabled')throw Error('Not settled');process.stdout.write(JSON.stringify(r));}finally{f.close();s.close()}`;
      const child = (actor: Identity) => JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', source], { env: { ...process.env, ...env, ACTOR: String(actor.user.id), TOKEN: credentials.get(actor.user.id)!, REPO: String(repo.id), PROJECT: String(project.id) }, encoding: 'utf8', timeout: 300000, windowsHide: true }));
      try {
        phase = 'registered dual-actor original-scope OAuth'; await app.listen({ host: '127.0.0.1', port: Number(url.port) }); let a = await login(reader), b = await login(owner);
        phase = 'source pause, cancellation and exact target'; const points = (await api(a, 'POST', '/custom-fields', { revision: 0, name: 'Actor points', type: 'number' })).fields[0].id;
        const rules: ProjectFieldRule[] = [{ id: randomUUID(), name: 'Future membership', trigger: 'member-added', kind: 'any', actions: [{ fieldId: points, mode: 'fill-missing', value: 5 }], assignee: { id: reader.user.id, login: reader.user.login } }];
        await configure(a, reader, rules, true); await configure(a, reader, rules, false); const first = (await offer(a, reader, owner)).handoff;
        await api(b, 'GET', '/field-rules/handoffs/' + first.id); await resolve(b, owner, first.id, 'cancel', 409); await resolve(a, reader, first.id, 'accept', 409); await resolve(a, reader, first.id, 'cancel'); assert.equal(fields.fieldRulePolicy(scope)!.actor, reader.user.id);
        checks.push('fresh registered original-four-scope source and designated target OAuth; only paused source offers/cancels, recipient cannot cancel and source cannot accept; terminal audit remains');
        phase = 'new actor skips backlog and cannot silently enable'; const queued = await issue(); await edit(queued.id); const second = (await offer(a, reader, owner)).handoff, h = fields.history(scope), old = fields.fieldRulePolicy(scope)!;
        const raced = await Promise.all([resolve(b, owner, second.id, 'accept', [200, 409]), resolve(b, owner, second.id, 'accept', [200, 409])]); assert.equal(raced.filter(v => v.handoff?.status === 'accepted').length, 1); assert.equal(raced.filter(v => v.error).length, 1);
        checks.push('simultaneous real public target accept requests have one committed winner, the other reports conflict without a second transfer or dispatch');
        const policy = fields.fieldRulePolicy(scope)!; assert.equal(policy.actor, owner.user.id); assert.notEqual(policy.stream, old.stream); assert.equal(policy.enabled, false); assert.ok(policy.after > old.after); assert.deepEqual(fields.history(scope), h); assert.equal(child(owner).state, 'disabled'); await api(a, 'GET', '/field-rules', undefined, 409);
        await configure(b, owner, rules, true); assert.equal(child(owner).state, 'idle'); assert.equal(fields.get(scope).cards[queued.id], undefined); assert.deepEqual((await fixture('/issues/' + queued.number)).assignees || [], []);
        checks.push('target independently catches up actual native backlog at same epoch, new stream starts at new head, old policy/audit retained; transfer remains disabled and explicit enable does not replay old effects');
        phase = 'target independent worker executes only new occurrence'; const future = await issue(); await edit(future.id); assert.equal(child(owner).state, 'idle'); assert.equal(fields.get(scope).cards[future.id].values[points], 5); assert.deepEqual((await fixture('/issues/' + future.number)).assignees.map((u: any) => u.id), [reader.user.id]); assert.equal(fields.pendingFieldRule(scope), undefined);
        assert.ok(db.prepare("SELECT 1 FROM project_field_rule_receipts WHERE status='verified' AND json_extract(data,'$.ruleRevision')=? AND json_extract(data,'$.assignment.target_id')=?").get(fields.fieldRulePolicy(scope)!.revision, future.id));
        checks.push('separate Node worker with target original-scope credential alone consumes future membership and verifies mixed field plus native conditional assignment; source binding remains rejected');
        phase = 'precommit real recipient revocation and restoration'; await configure(b, owner, rules, false); const third = (await offer(b, owner, reader)).handoff; revokeBefore = true;
        await resolve(a, reader, third.id, 'accept', 409); assert.equal(revokeBefore, false); assert.equal(fields.fieldRuleHandoff(scope, third.id)!.status, 'offered'); assert.equal(fields.fieldRulePolicy(scope)!.actor, owner.user.id); await service.setMember(owner, repository, reader.user.login, 'write');
        checks.push('actual recipient repository write revocation during final native catchup stops transfer, retaining offered audit and source binding; no automatic accept on restoration');
        phase = 'postcommit real revocation uncertainty'; revokeAfter = true; const uncertain = await resolve(a, reader, third.id, 'accept', 409); assert.equal(uncertain.error.code, 'PROJECT_RULE_HANDOFF_UNCERTAIN'); assert.equal(revokeAfter, false); assert.equal(fields.fieldRuleHandoff(scope, third.id)!.status, 'accepted'); assert.equal(fields.fieldRulePolicy(scope)!.actor, reader.user.id); await service.setMember(owner, repository, reader.user.login, 'write');
        assert.equal((await api(a, 'GET', '/field-rules/handoffs/' + third.id)).handoff.status, 'accepted'); assert.equal(fields.fieldRulePolicy(scope)!.enabled, false);
        checks.push('actual write loss after committed transfer returns possibly-saved, not rolled back; restored current reader confirms terminal accepted record and paused new binding without effect retry');
        phase = 'closed archived cancellation and restart'; const fourth = (await offer(a, reader, owner)).handoff; await fixture(`/projects/${project.id}`, 'PATCH', { state: 'closed' }); await fixture('', 'PATCH', { archived: true }); await api(b, 'GET', '/field-rules/handoffs/' + fourth.id); await resolve(a, reader, fourth.id, 'cancel');
        await fixture('', 'PATCH', { archived: false }); await fixture(`/projects/${project.id}`, 'PATCH', { state: 'open' }); const saved = fields.fieldRulePolicy(scope), history = fields.history(scope), records = db.prepare('SELECT * FROM project_rule_handoff_records ORDER BY rowid').all();
        await restartNative(); for (const p of pages.splice(0)) await p.close(); await app.close(); app = await makeApp(); await app.listen({ host: '127.0.0.1', port: Number(url.port) }); a = await login(reader); b = await login(owner);
        assert.deepEqual((await api(a, 'GET', '/field-rules')).policy, saved); assert.deepEqual(fields.history(scope), history); assert.deepEqual(db.prepare('SELECT * FROM project_rule_handoff_records ORDER BY rowid').all(), records); await api(b, 'GET', '/field-rules', undefined, 409); assert.equal(writes, 0);
        checks.push('closed/archived current source can cancel without dispatch; actual native and app restart with renewed dual OAuth preserves every terminal offer, exact paused binding, receipts/history and old actor rejection; public endpoints do zero native business writes');
      } finally { await browser.close(); await app.close(); db.close(); fields.close(); credentials.clear(); }
      await afterHandoff?.(_identity, repository);
    });
    completed = true; return prior + `; explicit dual-actor handoff ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'project-rule-handoff.json'), JSON.stringify({ completed, phase, checks, realOAuth: true, originalScopes: true, independentTargetWorker: true, nativeBusinessRowsSeeded: false, consumerPositionsSeeded: false, nativeChanged: false, fullActorGovernance: false, fullR02_4: false, fullB: false, deployed: false }, null, 2)); }
}
