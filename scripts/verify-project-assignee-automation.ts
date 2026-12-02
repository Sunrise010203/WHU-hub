import assert from 'node:assert/strict';
import { mkdtempSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { ProjectCustomFields, projectFieldBody } from '../server/project-custom-fields';
import { ProjectEventStore } from '../server/project-event-store';
import { ProjectAutomation, projectAutomationFeatures } from '../server/project-automation';
import { verifyProjectAutomation } from './verify-project-automation';

export async function verifyProjectAssigneeAutomation(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>, startCoverage: () => string, afterAssignee?: (identity: Identity, repository: import('../shared/contracts').Repository) => Promise<void>) {
  const checks: string[] = [], states: string[] = []; let completed = false, phase = 'existing field rule regression';
  try {
    const previous = await verifyProjectAutomation(adapter, service, owner, reader, passwords, work, restartNative, startCoverage, async (identity, repository) => {
      const root = `/api/v1/repos/${repository.owner}/${repository.name}`, fixture = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
      const project = await fixture('/projects', 'POST', { title: 'Automatic conditional assignee', template_type: 'none', card_type: 'text_only' });
      const files = { events: path.join(work, 'assignee-events.sqlite'), fields: path.join(work, 'assignee-fields.sqlite') }, events = new ProjectEventStore(files.events), fields = new ProjectCustomFields(files.fields, adapter.config.giteaUrl), db = new DatabaseSync(files.fields);
      const repo = await adapter.repo(identity, repository.id), scope = { key: JSON.stringify([repo.id, repo.ownerId, repo.owner, repo.name]), projectId: project.id };
      const flags = Object.fromEntries(['AUTOMATION', 'READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP', 'DEFAULTS', 'MULTI_SELECT', 'ITERATIONS', 'RECURRING', 'FORMULAS', 'REQUIRED'].map(key => ['WEB_PROJECTS_' + key + '_ENABLED', 'true'])), features = projectAutomationFeatures(flags);
      const access = async (id: number) => { const user = await adapter.currentUser(identity); assert.equal(user.id, identity.user.id); return { identity, repo: await adapter.repo(identity, id) }; };
      const worker = new ProjectAutomation(adapter, events, fields, repo.id, project.id, access, features);
      const credentialDirectory = mkdtempSync(path.join(work, 'assignee-credential-'));
      const credentialPath = path.join(credentialDirectory, 'gitea-token');
      const env = { ...process.env, ...flags, GITEA_URL: adapter.config.giteaUrl, PROJECT_EVENT_DB_PATH: files.events, PROJECT_FIELDS_DB_PATH: files.fields, PROJECT_AUTOMATION_REPOSITORY_ID: String(repo.id), PROJECT_AUTOMATION_PROJECT_ID: String(project.id), PROJECT_AUTOMATION_ACTOR_ID: String(identity.user.id), PROJECT_AUTOMATION_TOKEN: undefined, PROJECT_AUTOMATION_SCOPES: OAUTH_SCOPE_STRING, CREDENTIALS_DIRECTORY: credentialDirectory };
      const cli = (option: string, input?: unknown) => JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/project-automation-worker.ts', option], { env, ...(input === undefined ? {} : { input: JSON.stringify(input) }), encoding: 'utf8', timeout: 120000, windowsHide: true }));
      const configured = (enabled = true, assignee = { id: owner.user.id, login: owner.user.login }) => cli('--configure', { revision: fields.automation(scope)?.revision || 0, defaults: true, iterations: [], enabled, assignee });
      const join = async (id: number) => { const before = await fixture(`/projects/${project.id}/membership/reliable?target_id=${id}`); await fixture(`/projects/${project.id}/membership/reliable`, 'POST', { operation: 'attach', target_id: id, position: { unassigned: true }, expected_revision: before.revision }); };
      const issue = () => fixture('/issues', 'POST', { title: 'Automatic conditional occurrence', body: 'PRIVATE-ASSIGNEE-WORKER-BODY' });
      const ids = async (n: number) => { const value = (await fixture('/issues/' + n)).assignees; assert.ok(value === null || Array.isArray(value)); return (value || []).map((u: any) => u.id).sort((a: number, b: number) => a - b); };
      const receipts = () => db.prepare('SELECT data FROM project_field_automation_receipts ORDER BY rowid').all().map(row => JSON.parse(String(row.data)));
      const drain = async (w = worker) => { for (let i = 0; i < 150; i++) { const r = await w.tick(); if (r.state === 'idle') return; assert.equal(r.state, 'processed', JSON.stringify(r)); } throw Error('Worker did not catch up'); };
      const acknowledge = () => { const status = cli('--status'); return cli('--acknowledge', { eventKey: status.pending.key, fieldRevision: status.currentFieldRevision, ruleRevision: status.policy.revision, confirm: true }); };
      const moduleURL = (name: string) => JSON.stringify(pathToFileURL(path.resolve('server', name + '.ts')).href);
      const childSource = `import { readFileSync } from 'node:fs';import { GiteaAdapter } from ${moduleURL('gitea')};import { ProjectEventStore } from ${moduleURL('project-event-store')};import { ProjectCustomFields } from ${moduleURL('project-custom-fields')};import { ProjectAutomation } from ${moduleURL('project-automation')};const i=JSON.parse(readFileSync(0,'utf8')),e=new ProjectEventStore(i.files.events),f=new ProjectCustomFields(i.files.fields,i.config.giteaUrl);let crash=i.crash;const a=new GiteaAdapter(i.config,async(url,init)=>{if(crash&&init?.method==='POST'&&new URL(String(url)).pathname.endsWith('/assignee/reliable')){if(!f.pendingAutomation(i.scope)?.assignment)process.exit(78);process.exit(79);}return fetch(url,init);});const w=new ProjectAutomation(a,e,f,i.repo,i.project,async id=>{const u=await a.currentUser(i.identity);if(u.id!==i.identity.user.id)throw Error('actor changed');return {identity:i.identity,repo:await a.repo(i.identity,id)}},i.features);try{let r;for(let k=0;k<150;k++){r=await w.tick();if(r.state==='idle')break;if(r.state!=='processed')throw Error('unexpected state');}process.stdout.write(JSON.stringify(r));}finally{f.close();e.close();}`;
      const child = (crash = false) => execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', childSource], { input: JSON.stringify({ config: adapter.config, identity, files, repo: repo.id, project: project.id, features, scope, crash }), encoding: 'utf8', timeout: 120000, windowsHide: true });
      try {
        assert.equal(reader.user.id, identity.user.id);
        writeFileSync(credentialPath, reader.accessToken! + '\n', { mode: 0o600, flag: 'wx' });
        let state = fields.field(scope, undefined, 'create', projectFieldBody({ revision: 0, name: 'Points', type: 'number' }, 'create')); const points = state.fields[0].id; state = fields.default(scope, points, state.revision, 5, () => {});
        configured(); phase = 'real configured polling loop'; const first = await issue(); await join(first.id);
        const daemon = spawn(process.execPath, ['--import', 'tsx', 'scripts/project-automation-worker.ts'], { env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
        const stopped = new Promise<void>((resolve, reject) => {
          daemon.once('error', reject);
          daemon.once('close', () => resolve());
        });
        let output = '';
        daemon.stdout.setEncoding('utf8').on('data', chunk => {
          output += chunk;
          const lines = output.split('\n');
          output = lines.pop()!;
          states.push(...lines.map(line => JSON.parse(line).state));
        });
        try {
          const firstVerified = () => receipts().some(r => r.assignment?.target_id === first.id && r.status === 'verified' && r.assignmentResult.applied);
          for (let i = 0; i < 600 && daemon.exitCode === null && !firstVerified(); i++) await delay(100);
          assert.ok(firstVerified());
          await service.setMember(owner, repository, reader.user.login, 'read');
          const deniedWorker = await issue(); await join(deniedWorker.id);
          for (let i = 0; i < 100 && !states.includes('failed'); i++) await delay(100);
          assert.ok(states.includes('failed'));
          assert.deepEqual(await ids(deniedWorker.number), []);
        } finally {
          daemon.kill();
          await stopped;
          await service.setMember(owner, repository, reader.user.login, 'write');
        }
        assert.deepEqual(await ids(first.number), [owner.user.id]); assert.equal(fields.get(scope).cards[first.id].values[points], 5); assert.equal(fields.pendingAutomation(scope), undefined); assert.ok(receipts().some(r => r.assignment?.target_id === first.id && r.status === 'verified' && r.assignmentResult.applied));
        checks.push('real CLI configuration and independent daemon using credential file commit field default plus native assignee; real permission downgrade stops the daemon effect');
        phase = 'existing manual and paused mixed issue pull backlog';
        const manual = await issue(); await fixture('/issues/' + manual.number + '/assignees', 'POST', { assignees: [reader.user.login] }); await join(manual.id); await drain(); assert.deepEqual(await ids(manual.number), [reader.user.id]); assert.ok(receipts().some(r => r.assignment?.target_id === manual.id && r.assignmentResult?.applied === false));
        configured(false); const held = fields.automation(scope)!.after, queued = await issue(); await join(queued.id); const pullAPI = (await fixture('/pulls?state=all&limit=50'))[0], pull = await fixture('/issues/' + pullAPI.number); await join(pull.id); assert.equal((await worker.tick()).state, 'disabled'); assert.equal(fields.automation(scope)!.after, held); configured(); await drain(); assert.deepEqual(await ids(queued.number), [owner.user.id]); assert.deepEqual(await ids(pull.number), [owner.user.id]);
        checks.push('actual manual assignment preserved, paused queue holds position and resumed Issue/Pull membership backlog assigns without replacing existing values');
        phase = 'assignee-only no-field-change and competing live worker';
        cli('--configure', { revision: fields.automation(scope)!.revision, defaults: false, iterations: [], enabled: true, assignee: { id: owner.user.id, login: owner.user.login } });
        const alone = await issue(); await join(alone.id); const fieldRevision = fields.revision(scope), secondFields = new ProjectCustomFields(files.fields, adapter.config.giteaUrl), secondEvents = new ProjectEventStore(files.events);
        let dispatches = 0;
        const competitor = new ProjectAutomation(adapter, secondEvents, secondFields, repo.id, project.id, access, features);
        const competingAdapter = new GiteaAdapter(adapter.config, async (url, init) => { if (init?.method === 'POST' && new URL(String(url)).pathname.endsWith('/assignee/reliable')) { dispatches++; assert.equal(secondFields.pendingAutomation(scope)!.status, 'applied'); assert.equal((await competitor.tick()).state, 'unknown'); } return fetch(url, init); });
        try { await drain(new ProjectAutomation(competingAdapter, events, fields, repo.id, project.id, access, features)); } finally { secondFields.close(); secondEvents.close(); }
        assert.equal(dispatches, 1); assert.deepEqual(await ids(alone.number), [owner.user.id]); assert.equal(fields.revision(scope), fieldRevision); assert.equal(fields.get(scope).cards[alone.id], undefined); configured();
        checks.push('assignee-only real native effect leaves field revision unchanged; second live worker sees committed intent before POST and refuses a second dispatch');
        phase = 'actual candidate permission revoked before intent';
        const scanner = (await adapter.request<any>('/api/v1/users/sandbox-scanner', owner)).data; await service.setMember(owner, repository, scanner.login, 'write'); configured(true, { id: scanner.id, login: scanner.login }); const denied = await issue(); await join(denied.id); await service.setMember(owner, repository, scanner.login, null);
        for (let i = 0; i < 150; i++) { try { await worker.tick(); } catch { break; } }
        assert.equal(fields.pendingAutomation(scope), undefined); assert.deepEqual(await ids(denied.number), []); assert.equal(fields.get(scope).cards[denied.id], undefined); await service.setMember(owner, repository, scanner.login, 'write'); await drain(); assert.deepEqual(await ids(denied.number), [scanner.id]); configured();
        checks.push('actual target collaborator removal refuses before local intent or field effect; restoring current assignability resumes old event');
        phase = 'native restart and independent worker'; await restartNative(); const resumed = await issue(); await join(resumed.id); assert.equal(JSON.parse(child()).state, 'idle'); assert.deepEqual(await ids(resumed.number), [owner.user.id]); assert.ok(receipts().some(r => r.assignment?.target_id === resumed.id && r.status === 'verified'));
        checks.push('independent Node worker resumes persistent actor epoch policy intent positions after actual native restart and assigns only new membership');
        phase = 'actual process crash after intent before native HTTP'; const crashed = await issue(); await join(crashed.id); let exit = 0; try { child(true); } catch (error) { exit = (error as { status: number }).status; } assert.equal(exit, 79); assert.equal(fields.pendingAutomation(scope)!.status, 'applied'); assert.equal(fields.pendingAutomation(scope)!.assignment!.target_id, crashed.id); assert.deepEqual(await ids(crashed.number), []); const revision = fields.revision(scope); assert.equal((await worker.tick()).state, 'unknown'); assert.equal((await worker.tick()).state, 'unknown'); acknowledge(); assert.equal(fields.revision(scope), revision); assert.deepEqual(await ids(crashed.number), []); const ack = receipts().find(r => r.assignment?.target_id === crashed.id)!; assert.equal(ack.resolution.priorStatus, 'applied'); assert.deepEqual(ack.resolution.assignment.assigneeIds, []); assert.equal(ack.resolution.originalAuthorizationCertified, false);
        checks.push('real child process exits after committed intent before POST; restart blocks replay and explicit CLI GET-only acknowledgement records empty assignment without dispatch');
        phase = 'actual native commit then writer revocation'; const uncertain = await issue(); await join(uncertain.id); let posts = 0, revoke = true;
        const hooked = new GiteaAdapter(adapter.config, async (url, init) => { const response = await fetch(url, init); if (init?.method === 'POST' && new URL(String(url)).pathname.endsWith('/assignee/reliable')) { posts++; if (revoke) { revoke = false; await service.setMember(owner, repository, reader.user.login, 'read'); } } return response; });
        const guarded = new ProjectAutomation(hooked, events, fields, repo.id, project.id, access, features); for (let i = 0; i < 150 && !fields.pendingAutomation(scope); i++) await guarded.tick(); assert.equal(posts, 1); assert.equal(fields.pendingAutomation(scope)!.status, 'unknown'); assert.equal(fields.pendingAutomation(scope)!.assignmentResult!.applied, true); assert.deepEqual(await ids(uncertain.number), [owner.user.id]); await service.setMember(owner, repository, reader.user.login, 'write'); assert.equal((await guarded.tick()).state, 'unknown'); assert.equal((await guarded.tick()).state, 'unknown'); acknowledge(); assert.equal(posts, 1); const observed = receipts().find(r => r.assignment?.target_id === uncertain.id)!; assert.equal(observed.resolution.priorStatus, 'unknown'); assert.equal(observed.assignmentResult.applied, true); assert.deepEqual(observed.resolution.assignment.assigneeIds, [owner.user.id]); assert.equal(observed.resolution.originalAuthorizationCertified, false); assert.equal((await fixture('/issues/' + uncertain.number)).body, 'PRIVATE-ASSIGNEE-WORKER-BODY');
        checks.push('real native assignment committed then writer downgraded yields UNKNOWN; restoration and CLI read-only observation retain history without a second POST or compensation');
        phase = 'real commit with lost response'; const lost = await issue(); await join(lost.id); let lostPosts = 0;
        const lossy = new GiteaAdapter(adapter.config, async (url, init) => { const response = await fetch(url, init); if (init?.method === 'POST' && new URL(String(url)).pathname.endsWith('/assignee/reliable')) { lostPosts++; assert.equal(response.status, 200); await response.arrayBuffer(); throw Error('lost response after actual commit'); } return response; });
        const lostWorker = new ProjectAutomation(lossy, events, fields, repo.id, project.id, access, features); for (let i = 0; i < 150 && !fields.pendingAutomation(scope); i++) await lostWorker.tick(); assert.equal(lostPosts, 1); assert.equal(fields.pendingAutomation(scope)!.status, 'unknown'); assert.equal(fields.pendingAutomation(scope)!.assignmentResult, undefined); assert.deepEqual(await ids(lost.number), [owner.user.id]); assert.equal((await lostWorker.tick()).state, 'unknown'); acknowledge(); assert.equal(lostPosts, 1); assert.deepEqual(await ids(lost.number), [owner.user.id]);
        checks.push('actual native commit followed by lost HTTP result records UNKNOWN without invented proof; later read-only acknowledgement observes assignment and never retries');
        phase = 'configuration changed after durable intent before dispatch'; const cancelled = await issue(); await join(cancelled.id); let cancelledPosts = 0, pause = true;
        const pausing = new GiteaAdapter(adapter.config, async (url, init) => { if (pause && fields.pendingAutomation(scope)?.assignment?.target_id === cancelled.id) { pause = false; configured(false); } if (init?.method === 'POST' && new URL(String(url)).pathname.endsWith('/assignee/reliable')) cancelledPosts++; return fetch(url, init); });
        const cancelledWorker = new ProjectAutomation(pausing, events, fields, repo.id, project.id, access, features); for (let i = 0; i < 150 && !fields.pendingAutomation(scope); i++) await cancelledWorker.tick(); assert.equal(pause, false); assert.equal(cancelledPosts, 0); assert.equal(fields.pendingAutomation(scope)!.status, 'unknown'); assert.deepEqual(await ids(cancelled.number), []); acknowledge(); configured(); await drain(); assert.equal(cancelledPosts, 0); assert.deepEqual(await ids(cancelled.number), []);
        checks.push('real CLI policy pause between committed intent and native dispatch makes final policy CAS fail; UNKNOWN retained with no POST and no replay after acknowledgement or resume');
        phase = 'Pull crash readonly acknowledgement and explicit assignee removal';
        const pullContext = await fixture(`/projects/${project.id}/membership/reliable?target_id=${pull.id}`);
        await fixture(`/projects/${project.id}/membership/reliable`, 'POST', { operation: 'detach', target_id: pull.id, expected_revision: pullContext.revision });
        await fixture('/issues/' + pull.number + '/assignees', 'DELETE', { assignees: [owner.user.login] }); await join(pull.id);
        exit = 0; try { child(true); } catch (error) { exit = (error as { status: number }).status; } assert.equal(exit, 79); assert.equal(fields.pendingAutomation(scope)!.assignment!.kind, 'pull'); acknowledge(); assert.deepEqual(await ids(pull.number), []);
        cli('--configure', { revision: fields.automation(scope)!.revision, defaults: true, iterations: [], enabled: true }); assert.equal(fields.automation(scope)!.assignee, undefined);
        const unassigned = await issue(); await join(unassigned.id); await drain(); assert.deepEqual(await ids(unassigned.number), []); assert.equal(fields.get(scope).cards[unassigned.id].values[points], 5);
        checks.push('actual Pull pre-POST process crash is resolved through GET-only CLI without dispatch; removing assignee configuration retains working field-only automation');
      } finally {
        db.close(); fields.close(); events.close();
        try { unlinkSync(credentialPath); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
        rmdirSync(credentialDirectory);
      }
      await afterAssignee?.(identity, repository);
    });
    completed = true; return previous + `; automatic conditional assignee ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'project-assignee-automation.json'), JSON.stringify({ completed, phase, checks, states, realOAuth: true, actualNativeMembershipTriggers: true, realChildCrashAfterIntentBeforeHTTP: true, nativeAssigneeWorkerImplemented: true, durableDispatchIntent: true, seededBusinessRows: false, credentialPersistence: false, scope: 'NEW_MEMBERSHIP_DEFAULT_ITERATION_AND_EXPLICIT_SINGLE_ASSIGNEE_RULES_NOT_GENERAL_AUTOMATION_HISTORY_OR_BURNDOWN', fullR02_4: false, deployed: false }, null, 2)); }
}
