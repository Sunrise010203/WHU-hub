import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { GiteaAdapter, OAUTH_SCOPE_STRING, OAUTH_SCOPES } from '../server/gitea';
import type { Identity } from '../server/domain';
import { ProjectCustomFields, projectFieldId, projectFieldRevision } from '../server/project-custom-fields';
import { ProjectEventStore } from '../server/project-event-store';
import { ProjectAutomation, projectAutomationFeatures, runProjectAutomation } from '../server/project-automation';
import { projectAssignee } from '../server/project-assignee-contract';
import { metadataInput } from '../server/issue-metadata';
import { parseNativeReviewJSON } from '../server/native-review-thread-contract';

async function main() {
  const env = process.env, features = projectAutomationFeatures(env);
  if (!features.enabled) throw Error('Project automation is disabled');
  const id = (name: string) => { const raw = env[name]; if (!raw || !/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw Error('Invalid worker identity'); return Number(raw); };
  const repository = id('PROJECT_AUTOMATION_REPOSITORY_ID'), project = id('PROJECT_AUTOMATION_PROJECT_ID'), actor = id('PROJECT_AUTOMATION_ACTOR_ID');
  const files = ['PROJECT_EVENT_DB_PATH', 'PROJECT_FIELDS_DB_PATH'].map(key => { const file = env[key]; if (!file || !path.isAbsolute(file)) throw Error('Worker databases must be explicit absolute persistent paths'); mkdirSync(path.dirname(file), { recursive: true }); return file; });
  const address = new URL(env.GITEA_URL || ''); if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password || address.search || address.hash) throw Error('Invalid native origin');
  if (!env.PROJECT_AUTOMATION_TOKEN || /[\r\n\0]/.test(env.PROJECT_AUTOMATION_TOKEN) || env.PROJECT_AUTOMATION_SCOPES !== OAUTH_SCOPE_STRING) throw Error('Worker requires an explicit credential and original scope profile');
  const adapter = new GiteaAdapter({ giteaUrl: address.href.replace(/\/$/, ''), clientId: '', clientSecret: '', portalOrigin: '' });
  const identity: Identity = { user: { id: actor, login: '', name: '' }, accessToken: env.PROJECT_AUTOMATION_TOKEN, oauthScopes: [...OAUTH_SCOPES] };
  identity.user = await adapter.currentUser(identity); if (identity.user.id !== actor) throw Error('Worker credential belongs to another actor');
  const access = async (id: number) => { const user = await adapter.currentUser(identity); if (user.id !== actor || user.login !== identity.user.login) throw Error('Worker actor changed'); return { identity, repo: await adapter.repo(identity, id) }; };
  const events = new ProjectEventStore(files[0]), fields = new ProjectCustomFields(files[1], adapter.config.giteaUrl), worker = new ProjectAutomation(adapter, events, fields, repository, project, access, features);
  try {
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
main().catch(() => { process.stderr.write('Project automation worker stopped: configuration, current authorization or persistence unavailable.\n'); process.exitCode = 1; });
