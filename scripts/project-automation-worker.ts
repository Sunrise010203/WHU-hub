import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { GiteaAdapter, OAUTH_SCOPE_STRING, OAUTH_SCOPES } from '../server/gitea';
import { PortalError } from '../server/domain';
import { projectAutomationHandoffInput } from '../server/project-automation-input';
import type { Identity } from '../server/domain';
import { ProjectCustomFields, projectFieldId, projectFieldRevision } from '../server/project-custom-fields';
import { ProjectEventStore } from '../server/project-event-store';
import { ProjectAutomation, projectAutomationFeatures, runProjectAutomation } from '../server/project-automation';
import { projectAssignee } from '../server/project-assignee-contract';
import { metadataInput } from '../server/issue-metadata';
import { parseNativeReviewJSON } from '../server/native-review-thread-contract';

function resolved(file: string) {
  const absolute = path.resolve(file); let parent = absolute;
  while (!existsSync(parent)) { const next = path.dirname(parent); if (next === parent) throw Error('Cannot resolve private database path'); parent = next; }
  return path.resolve(realpathSync(parent), path.relative(parent, absolute));
}

function workerToken(env: NodeJS.ProcessEnv): string {
  const directory = env.CREDENTIALS_DIRECTORY;
  let token = env.PROJECT_AUTOMATION_TOKEN;
  if (directory !== undefined) {
    if (token !== undefined || !path.isAbsolute(directory)) throw Error('Invalid worker credential source');
    const bytes = readFileSync(path.join(directory, 'gitea-token'));
    if (bytes.length > 4096) throw Error('Invalid worker credential');
    token = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).replace(/\r?\n$/, '');
  }
  if (!token || /[\s\0\uFEFF]/.test(token) || env.PROJECT_AUTOMATION_SCOPES !== OAUTH_SCOPE_STRING) throw Error('Worker requires an explicit credential and original scope profile');
  return token;
}

async function main() {
  const env = process.env, features = projectAutomationFeatures(env), args = process.argv.slice(2);
  if (args.length > 1 || args.length === 1 && !['--configure', '--status', '--acknowledge', '--handoff-status', '--handoff-offer', '--handoff-cancel', '--handoff-accept'].includes(args[0])) throw Error('Unsupported worker arguments');
  if (args[0]?.startsWith('--handoff-') && !features.handoff) throw Error('Handoff disabled');
  if (!features.enabled) throw Error('Project automation is disabled');
  const id = (name: string) => { const raw = env[name]; if (!raw || !/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw Error('Invalid worker identity'); return Number(raw); };
  const repository = id('PROJECT_AUTOMATION_REPOSITORY_ID'), project = id('PROJECT_AUTOMATION_PROJECT_ID'), actor = id('PROJECT_AUTOMATION_ACTOR_ID');
  const files = ['PROJECT_EVENT_DB_PATH', 'PROJECT_FIELDS_DB_PATH'].map(key => {
    const file = env[key]; if (!file || !path.isAbsolute(file)) throw Error('Explicit absolute persistent databases required'); const target = resolved(file);
    for (const root of ['public', 'dist']) { const rel = path.relative(resolved(root), target); if (!rel || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) throw Error('Databases must not be served'); }
    for (const [name, value] of Object.entries(env)) if (name !== key && name.endsWith('_DB_PATH') && value && value !== ':memory:' && path.relative(resolved(value), target) === '') throw Error('Distinct private databases required');
    return file;
  });
  const address = new URL(env.GITEA_URL || ''); if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password || address.search || address.hash) throw Error('Invalid native origin');
  const adapter = new GiteaAdapter({ giteaUrl: address.href.replace(/\/$/, ''), clientId: '', clientSecret: '', portalOrigin: '' });
  const identity: Identity = { user: { id: actor, login: '', name: '' }, accessToken: workerToken(env), oauthScopes: [...OAUTH_SCOPES] };
  identity.user = await adapter.currentUser(identity); if (identity.user.id !== actor) throw Error('Worker credential belongs to another actor');
  const access = async (id: number) => { const user = await adapter.currentUser(identity); if (user.id !== actor || user.login !== identity.user.login) throw Error('Worker actor changed'); return { identity, repo: await adapter.repo(identity, id) }; };
  for (const file of files) mkdirSync(path.dirname(file), { recursive: true });
  const events = new ProjectEventStore(files[0]), fields = new ProjectCustomFields(files[1], adapter.config.giteaUrl), worker = new ProjectAutomation(adapter, events, fields, repository, project, access, features);
  try {
    const input = (keys: string[]) => { const raw = readFileSync(0); if (raw.byteLength > 32768) throw Error('Input too large'); return metadataInput(parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(raw)), keys); };
    if (args[0]?.startsWith('--handoff-')) {
      if (args[0] === '--handoff-status') { const v = input(['handoffId']); process.stdout.write(JSON.stringify({ actorId: actor, ...await worker.handoffStatus(projectFieldId(v.handoffId)), workerManagedExternally: true }) + '\n'); return; }
      const action = args[0] === '--handoff-offer' ? 'offer' : args[0] === '--handoff-cancel' ? 'cancel' : 'accept';
      const v = input(['revision', 'fieldRevision', 'actorId', 'confirm', ...(action === 'offer' ? ['to'] : ['handoffId']), ...(action === 'accept' ? ['skipBacklog'] : [])]);
      const { handoffId, ...body } = v, id = action === 'offer' ? undefined : projectFieldId(handoffId), confirmation = projectAutomationHandoffInput(body, actor, action); let committed = false;
      try {
        const handoff = confirmation.action === 'offer' ? await worker.offerHandoff(confirmation.revision, confirmation.fieldRevision, confirmation.to, confirmation.confirm) : confirmation.action === 'cancel' ? await worker.cancelHandoff(id!, confirmation.revision, confirmation.fieldRevision, confirmation.confirm) : await worker.acceptHandoff(id!, confirmation.revision, confirmation.fieldRevision, confirmation.confirm, confirmation.skipBacklog); committed = true;
        const after = await worker.handoffStatus(handoff.id); if (after.handoff.revision !== handoff.revision || after.handoff.status !== handoff.status) throw Error('Handoff changed');
        process.stdout.write(JSON.stringify({ actorId: actor, ...after, workerManagedExternally: true }) + '\n'); return;
      } catch (error) { if (committed) throw new PortalError(409, 'PROJECT_AUTOMATION_HANDOFF_UNCERTAIN', 'Handoff may already be saved'); throw error; }
    }
    if (process.argv.slice(2).join(' ') === '--configure') {
      const raw = readFileSync(0, 'utf8'); if (Buffer.byteLength(raw) > 4096) throw Error('Configuration too large');
      const input = metadataInput(parseNativeReviewJSON(raw), ['revision', 'defaults', 'iterations', 'enabled', 'assignee']);
      if (typeof input.defaults !== 'boolean' || typeof input.enabled !== 'boolean' || !Array.isArray(input.iterations)) throw Error('Invalid configuration');
      const result = await worker.configure(projectFieldRevision(input.revision), input.defaults, input.iterations.map(projectFieldId), input.enabled, input.assignee === undefined ? undefined : projectAssignee(input.assignee)); process.stdout.write(JSON.stringify({ revision: result.revision, enabled: result.enabled }) + '\n'); return;
    }
    if (process.argv.slice(2).join(' ') === '--status') { process.stdout.write(JSON.stringify(await worker.status()) + '\n'); return; }
    if (process.argv.slice(2).join(' ') === '--acknowledge') {
      const raw = readFileSync(0, 'utf8'); if (Buffer.byteLength(raw) > 4096) throw Error('Acknowledgement too large');
      const input = metadataInput(parseNativeReviewJSON(raw), ['eventKey', 'fieldRevision', 'ruleRevision', 'confirm']);
      if (typeof input.eventKey !== 'string' || !/^[a-f0-9]{64}$/.test(input.eventKey) || input.confirm !== true) throw Error('Invalid acknowledgement');
      const receipt = await worker.acknowledge(input.eventKey, projectFieldRevision(input.fieldRevision), projectFieldRevision(input.ruleRevision), input.confirm); process.stdout.write(JSON.stringify({ key: receipt.key, status: receipt.status, repeatsEffect: false, originalAuthorizationCertified: false }) + '\n'); return;
    }
    if (process.argv.length !== 2) throw Error('Unsupported worker arguments');
    const stop = new AbortController(); const shutdown = () => stop.abort(); process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
    let previous = '';
    try { await runProjectAutomation(worker, stop.signal, result => { const raw = JSON.stringify(result); if (raw !== previous) { process.stdout.write(raw + '\n'); previous = raw; } }); }
    finally { process.removeListener('SIGINT', shutdown); process.removeListener('SIGTERM', shutdown); }
  } finally { fields.close(); events.close(); identity.accessToken = undefined; }
}
main().catch(error => { process.stderr.write(error instanceof PortalError && error.code === 'PROJECT_AUTOMATION_HANDOFF_UNCERTAIN' ? 'Fixed automation handoff may already be saved: reread its current status; no automatic retry.\n' : 'Project automation worker stopped: configuration, current authorization or persistence unavailable.\n'); process.exitCode = 1; });
