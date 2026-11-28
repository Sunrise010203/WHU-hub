import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { GiteaAdapter, OAUTH_SCOPE_STRING, OAUTH_SCOPES } from '../server/gitea';
import { PortalError, type Identity } from '../server/domain';
import { ProjectCustomFields, projectFieldId } from '../server/project-custom-fields';
import { ProjectEventStore } from '../server/project-event-store';
import { ProjectAutomationRecoveryWorker, projectAutomationRecoveryFeatures } from '../server/project-automation-recovery-worker';
import { projectAutomationRecoveryInput } from '../server/project-automation-recovery-input';
import { controlProjectAutomationRecovery } from '../server/project-automation-recovery-control';
import { metadataInput } from '../server/issue-metadata';
import { parseNativeReviewJSON } from '../server/native-review-thread-contract';
function resolved(file: string) {
  const absolute = path.resolve(file); let parent = absolute;
  while (!existsSync(parent)) { const next = path.dirname(parent); if (next === parent) throw Error('Cannot resolve private database'); parent = next; }
  return path.resolve(realpathSync(parent), path.relative(parent, absolute));
}
async function main() {
  const env = process.env, features = projectAutomationRecoveryFeatures(env), args = process.argv.slice(2);
  if (!features.enabled || args.length !== 1 || !['--status', '--prepare', '--review', '--resolve', '--cancel', '--accept'].includes(args[0])) throw Error('Recovery unavailable');
  const id = (name: string) => { const v = env[name]; if (!v || !/^[1-9][0-9]*$/.test(v) || !Number.isSafeInteger(Number(v))) throw Error('Invalid identity'); return Number(v); };
  const repository = id('PROJECT_AUTOMATION_REPOSITORY_ID'), project = id('PROJECT_AUTOMATION_PROJECT_ID'), actor = id('PROJECT_AUTOMATION_ACTOR_ID');
  const files = ['PROJECT_EVENT_DB_PATH', 'PROJECT_FIELDS_DB_PATH'].map(key => {
    const file = env[key]; if (!file || !path.isAbsolute(file)) throw Error('Explicit persistent database required'); const target = resolved(file);
    for (const root of ['public', 'dist']) { const rel = path.relative(resolved(root), target); if (!rel || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) throw Error('Database must not be served'); }
    for (const [name, value] of Object.entries(env)) if (name !== key && name.endsWith('_DB_PATH') && value && value !== ':memory:' && path.relative(resolved(value), target) === '') throw Error('Distinct private databases required'); return file;
  });
  const address = new URL(env.GITEA_URL || ''); if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password || address.search || address.hash) throw Error('Invalid native origin');
  if (!env.PROJECT_AUTOMATION_TOKEN || /[\r\n\0]/.test(env.PROJECT_AUTOMATION_TOKEN) || env.PROJECT_AUTOMATION_SCOPES !== OAUTH_SCOPE_STRING) throw Error('Original-scope credential required');
  const raw = readFileSync(0); if (raw.byteLength > 32768) throw Error('Input too large'); const value = parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(raw)), action = args[0].slice(2) as 'status' | 'prepare' | 'review' | 'resolve' | 'cancel' | 'accept';
  const recoveryId = action === 'prepare' ? undefined : projectFieldId(metadataInput(value, action === 'status' ? ['recoveryId'] : ['recoveryId', 'actorId', 'confirm', 'fieldRevision', 'revision', ...(action === 'resolve' ? ['reviewId', 'pending', 'handoffs', 'reason'] : action === 'accept' ? ['reviewId', 'resolutionId', 'skipBacklog'] : [])]).recoveryId);
  const { recoveryId: _id, ...body } = value as Record<string, unknown>, input = action === 'status' ? undefined : projectAutomationRecoveryInput(action === 'prepare' ? value : body, actor, action);
  const adapter = new GiteaAdapter({ giteaUrl: address.href.replace(/\/$/, ''), clientId: '', clientSecret: '', portalOrigin: '' }), identity: Identity = { user: { id: actor, login: '', name: '' }, accessToken: env.PROJECT_AUTOMATION_TOKEN, oauthScopes: [...OAUTH_SCOPES] };
  identity.user = await adapter.currentUser(identity); if (identity.user.id !== actor) throw Error('Credential belongs to another actor');
  const access = async (id: number) => { const user = await adapter.currentUser(identity); if (user.id !== actor || user.login !== identity.user.login) throw Error('Actor changed'); return { identity, repo: await adapter.repo(identity, id) }; };
  for (const file of files) mkdirSync(path.dirname(file), { recursive: true }); const events = new ProjectEventStore(files[0]); let fields: ProjectCustomFields | undefined;
  try { fields = new ProjectCustomFields(files[1], adapter.config.giteaUrl); const worker = new ProjectAutomationRecoveryWorker(adapter, fields, repository, project, access, features, events); process.stdout.write(JSON.stringify(await controlProjectAutomationRecovery(worker, actor, recoveryId, input)) + '\n'); }
  finally { fields?.close(); events.close(); identity.accessToken = undefined; }
}
main().catch(error => { process.stderr.write(error instanceof PortalError && error.code === 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN' ? 'Recovery may already be saved: restore current authorization and reread its status; no automatic retry.\n' : 'Project recovery stopped: explicit input, current authorization or private persistence unavailable.\n'); process.exitCode = 1; });
