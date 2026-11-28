import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { GiteaAdapter, OAUTH_SCOPE_STRING, OAUTH_SCOPES } from '../server/gitea';
import type { Identity } from '../server/domain';
import { ProjectCustomFields, projectFieldRevision, projectFieldId } from '../server/project-custom-fields';
import { ProjectEventStore } from '../server/project-event-store';
import { ProjectFieldRuleWorker, projectFieldRuleFeatures } from '../server/project-field-rule-worker';
import { runProjectAutomation } from '../server/project-automation';
import { metadataInput } from '../server/issue-metadata';
import { parseNativeReviewJSON } from '../server/native-review-thread-contract';
import { projectRuleHandoffInput } from '../server/project-rule-handoff-input';
import { PortalError } from '../server/domain';

function resolved(file: string) {
  const absolute = path.resolve(file); let parent = absolute;
  while (!existsSync(parent)) { const next = path.dirname(parent); if (next === parent) throw Error('Cannot resolve private database path'); parent = next; }
  return path.resolve(realpathSync(parent), path.relative(parent, absolute));
}
async function main() {
  const env = process.env, features = projectFieldRuleFeatures(env), args = process.argv.slice(2);
  if (!features.enabled || args.length > 1 || args.length === 1 && !['--configure', '--status', '--acknowledge', '--handoff-status', '--handoff-offer', '--handoff-cancel', '--handoff-accept'].includes(args[0])) throw Error('Unsupported worker invocation');
  if (args[0]?.startsWith('--handoff-') && !features.handoff) throw Error('Handoff disabled');
  const id = (name: string) => { const raw = env[name]; if (!raw || !/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw Error('Invalid worker identity'); return Number(raw); };
  const repository = id('PROJECT_FIELD_RULE_REPOSITORY_ID'), project = id('PROJECT_FIELD_RULE_PROJECT_ID'), actor = id('PROJECT_FIELD_RULE_ACTOR_ID');
  const files = ['PROJECT_EVENT_DB_PATH', 'PROJECT_FIELDS_DB_PATH'].map(key => {
    const file = env[key]; if (!file || !path.isAbsolute(file)) throw Error('Explicit absolute persistent databases required'); const target = resolved(file);
    for (const root of ['public', 'dist']) { const rel = path.relative(resolved(root), target); if (!rel || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) throw Error('Databases must not be served'); }
    for (const [name, value] of Object.entries(env)) if (name !== key && name.endsWith('_DB_PATH') && value && value !== ':memory:' && path.relative(resolved(value), target) === '') throw Error('Distinct private databases required');
    return file;
  });
  const address = new URL(env.GITEA_URL || ''); if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password || address.search || address.hash) throw Error('Invalid native origin');
  if (!env.PROJECT_FIELD_RULE_TOKEN || /[\r\n\0]/.test(env.PROJECT_FIELD_RULE_TOKEN) || env.PROJECT_FIELD_RULE_SCOPES !== OAUTH_SCOPE_STRING) throw Error('Explicit original-scope credential required');
  const adapter = new GiteaAdapter({ giteaUrl: address.href.replace(/\/$/, ''), clientId: '', clientSecret: '', portalOrigin: '' }), identity: Identity = { user: { id: actor, login: '', name: '' }, accessToken: env.PROJECT_FIELD_RULE_TOKEN, oauthScopes: [...OAUTH_SCOPES] };
  identity.user = await adapter.currentUser(identity); if (identity.user.id !== actor) throw Error('Credential actor changed');
  const access = async (id: number) => { const user = await adapter.currentUser(identity); if (user.id !== actor || user.login !== identity.user.login) throw Error('Actor changed'); return { identity, repo: await adapter.repo(identity, id) }; };
  for (const file of files) mkdirSync(path.dirname(file), { recursive: true });
  const events = new ProjectEventStore(files[0]); let fields: ProjectCustomFields | undefined;
  try {
    fields = new ProjectCustomFields(files[1], adapter.config.giteaUrl); const worker = new ProjectFieldRuleWorker(adapter, events, fields, repository, project, access, features);
    const input = (keys: string[]) => { const raw = readFileSync(0); if (raw.byteLength > 32768) throw Error('Input too large'); return metadataInput(parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(raw)), keys); };
    if (args[0]?.startsWith('--handoff-')) {
      if (args[0] === '--handoff-status') { const v = input(['handoffId']); process.stdout.write(JSON.stringify({ actorId: actor, ...await worker.handoffStatus(projectFieldId(v.handoffId)), workerManagedExternally: true }) + '\n'); return; }
      const action = args[0] === '--handoff-offer' ? 'offer' : args[0] === '--handoff-cancel' ? 'cancel' : 'accept';
      const v = input(['revision', 'fieldRevision', 'actorId', 'confirm', ...(action === 'offer' ? ['to'] : ['handoffId']), ...(action === 'accept' ? ['skipBacklog'] : [])]);
      const { handoffId, ...body } = v, id = action === 'offer' ? undefined : projectFieldId(handoffId), confirmation = projectRuleHandoffInput(body, actor, action); let committed = false;
      try {
        const handoff = confirmation.action === 'offer' ? await worker.offerHandoff(confirmation.revision, confirmation.fieldRevision, confirmation.to, confirmation.confirm) : confirmation.action === 'cancel' ? await worker.cancelHandoff(id!, confirmation.revision, confirmation.fieldRevision, confirmation.confirm) : await worker.acceptHandoff(id!, confirmation.revision, confirmation.fieldRevision, confirmation.confirm, confirmation.skipBacklog); committed = true;
        const after = await worker.handoffStatus(handoff.id); if (after.handoff.revision !== handoff.revision || after.handoff.status !== handoff.status) throw Error('Handoff changed');
        process.stdout.write(JSON.stringify({ actorId: actor, ...after, workerManagedExternally: true }) + '\n'); return;
      } catch (error) { if (committed) throw new PortalError(409, 'PROJECT_RULE_HANDOFF_UNCERTAIN', 'Handoff may already be saved'); throw error; }
    }
    if (args[0] === '--configure') {
      const v = input(['revision', 'fieldRevision', 'rules', 'enabled', 'confirm']); if (v.confirm !== true || typeof v.enabled !== 'boolean') throw Error('Explicit configuration confirmation required');
      const p = await worker.configure(projectFieldRevision(v.revision), projectFieldRevision(v.fieldRevision), v.rules, v.enabled); process.stdout.write(JSON.stringify({ revision: p.revision, enabled: p.enabled }) + '\n'); return;
    }
    if (args[0] === '--status') { process.stdout.write(JSON.stringify(await worker.status()) + '\n'); return; }
    if (args[0] === '--acknowledge') {
      const v = input(['eventKey', 'fieldRevision', 'ruleRevision', 'confirm']); if (typeof v.eventKey !== 'string' || v.confirm !== true) throw Error('Explicit read-only confirmation required');
      const receipt = await worker.acknowledge(v.eventKey, projectFieldRevision(v.fieldRevision), projectFieldRevision(v.ruleRevision), true); process.stdout.write(JSON.stringify({ key: receipt.key, status: receipt.status, repeatsEffect: false, originalAuthorizationCertified: false }) + '\n'); return;
    }
    const stop = new AbortController(), shutdown = () => stop.abort(); process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown); let previous = '';
    try { await runProjectAutomation(worker, stop.signal, result => { const raw = JSON.stringify(result); if (raw !== previous) { process.stdout.write(raw + '\n'); previous = raw; } }); }
    finally { process.removeListener('SIGINT', shutdown); process.removeListener('SIGTERM', shutdown); }
  } finally { fields?.close(); events.close(); identity.accessToken = undefined; }
}
main().catch(error => { process.stderr.write(error instanceof PortalError && error.code === 'PROJECT_RULE_HANDOFF_UNCERTAIN' ? 'Field rule handoff may already be saved: reread its current status; no automatic retry.\n' : 'Field rule worker stopped: invalid configuration, current authorization or persistence unavailable.\n'); process.exitCode = 1; });
