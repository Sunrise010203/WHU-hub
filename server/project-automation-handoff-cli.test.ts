import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fieldRuleWorkerFixture, fieldRuleFlags } from './project-field-rule-worker.test-fixture';
import { OAUTH_SCOPE_STRING } from './gitea';
import path from 'node:path';

test('independent original-scope CLI source/recipient handoff never shares credentials, replays backlog or enables implicitly', async t => {
  let f: ReturnType<typeof fieldRuleWorkerFixture>;
  const server = createServer(async (req, res) => { try { const response = await f.fetcher(f.adapter.config.giteaUrl + req.url, { method: req.method }); res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); } catch { res.writeHead(500); res.end(); } });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())));
  const address = server.address(); assert.ok(address && typeof address !== 'string'); f = fieldRuleWorkerFixture(t, 'http://127.0.0.1:' + address.port);
  const target = { id: 8, login: 'target' }; f.state.respond = u => u.pathname === '/api/v1/users/target' ? Response.json(target) : undefined;
  const env = { ...process.env, ...fieldRuleFlags, WEB_PROJECTS_AUTOMATION_ENABLED: 'true', WEB_PROJECTS_DEFAULTS_ENABLED: 'true', WEB_PROJECTS_AUTOMATION_HANDOFF_ENABLED: 'true', GITEA_URL: f.adapter.config.giteaUrl, PROJECT_AUTOMATION_REPOSITORY_ID: '1', PROJECT_AUTOMATION_PROJECT_ID: '2', PROJECT_AUTOMATION_ACTOR_ID: '4', PROJECT_AUTOMATION_TOKEN: 'SOURCE-CLI-PRIVATE-SENTINEL', PROJECT_AUTOMATION_SCOPES: OAUTH_SCOPE_STRING, PROJECT_EVENT_DB_PATH: f.files.events, PROJECT_FIELDS_DB_PATH: f.files.fields };
  const run = (arg: string, input?: unknown, extra: NodeJS.ProcessEnv = {}) => new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/project-automation-worker.ts', arg], { env: { ...env, ...extra }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let out = '', err = '';
    child.stdout.on('data', b => { out += b; }); child.stderr.on('data', b => { err += b; }); child.on('error', reject); const timer = setTimeout(() => { child.kill(); reject(Error('handoff CLI timeout')); }, 30000);
    child.on('close', code => { clearTimeout(timer); try { assert.doesNotMatch(out + err, /SOURCE-CLI-PRIVATE|TARGET-CLI-PRIVATE|accessToken/); resolve({ code, out, err }); } catch (e) { reject(e); } }); child.stdin.end(input === undefined ? '' : JSON.stringify(input));
  });
  const success = async (arg: string, input?: unknown, extra?: NodeJS.ProcessEnv) => { const r = await run(arg, input, extra); assert.equal(r.code, 0, r.err); return JSON.parse(r.out); };
  for (const bad of [{ PROJECT_EVENT_DB_PATH: f.files.fields }, { PROJECT_FIELDS_DB_PATH: path.resolve('public', 'fixed-handoff-forbidden.sqlite') }]) assert.equal((await run('--handoff-status', { handoffId: 'bad' }, bad)).code, 1);
  await success('--configure', { revision: 0, defaults: true, iterations: [], enabled: true }); await success('--configure', { revision: 1, defaults: true, iterations: [], enabled: false });
  const before = f.fields.history(f.scope), common = { actorId: 4, revision: 2, fieldRevision: 1, confirm: true };
  assert.equal((await run('--handoff-offer', { ...common, to: target }, { WEB_PROJECTS_AUTOMATION_HANDOFF_ENABLED: 'false' })).code, 1);
  const cancelled = await success('--handoff-offer', { ...common, to: target }); assert.equal(cancelled.handoff.status, 'offered');
  let revoked = false; f.state.hook = p => { if (!revoked && p.endsWith('/membership/reliable') && f.fields.automationHandoff(f.scope, cancelled.handoff.id)!.status === 'cancelled') { revoked = true; f.repo.permissions.push = false; } };
  const uncertain = await run('--handoff-cancel', { handoffId: cancelled.handoff.id, actorId: 4, revision: 1, fieldRevision: 1, confirm: true }); assert.equal(uncertain.code, 1); assert.equal(uncertain.out, ''); assert.match(uncertain.err, /may already be saved/); assert.equal(revoked, true);
  f.state.hook = undefined; f.repo.permissions.push = true; assert.equal((await success('--handoff-status', { handoffId: cancelled.handoff.id })).handoff.status, 'cancelled');
  const offered = await success('--handoff-offer', { ...common, to: target }), id = offered.handoff.id; f.close(); f.identity.user.id = 8; f.identity.user.login = 'target'; f.state.page = p => ({ ...p, actor_id: 8 });
  const recipient = { PROJECT_AUTOMATION_ACTOR_ID: '8', PROJECT_AUTOMATION_TOKEN: 'TARGET-CLI-PRIVATE-SENTINEL' };
  assert.equal((await success('--handoff-status', { handoffId: id }, recipient)).handoff.id, id); assert.equal((await run('--status', undefined, recipient)).code, 1);
  for (const bad of [{}, { skipBacklog: false }, { skipBacklog: true, actorId: 4 }, { skipBacklog: true, token: 'SECRET' }]) assert.equal((await run('--handoff-accept', { handoffId: id, actorId: 8, revision: 1, fieldRevision: 1, confirm: true, ...bad }, recipient)).code, 1);
  const accepted = await success('--handoff-accept', { handoffId: id, actorId: 8, revision: 1, fieldRevision: 1, confirm: true, skipBacklog: true }, recipient); assert.equal(accepted.handoff.status, 'accepted');
  assert.equal(f.fields.automation(f.scope)!.actor, 8); assert.equal(f.fields.automation(f.scope)!.after, 1); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.deepEqual(f.fields.history(f.scope), before);
  await success('--configure', { revision: 3, defaults: true, iterations: [], enabled: true }, recipient);
  f.identity.user.id = 4; f.identity.user.login = 'writer'; f.state.page = undefined; assert.equal((await run('--status')).code, 1); assert.equal(f.fields.pendingAutomation(f.scope), undefined); assert.ok(f.state.requests.every(p => p.startsWith('GET ')));
});
