// A local-only profile. Never imports .env or inherits AI/cloud credentials.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = path.join(root, '.runtime/a04-local-20261107');
const local = JSON.parse(fs.readFileSync(path.join(work, 'oauth.json'), 'utf8'));
const runtime = JSON.parse(fs.readFileSync(path.join(work, 'runtime.json'), 'utf8'));
const app = await createApp({ env: {
  MODE: 'gitea', NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '4484',
  PORTAL_ORIGIN: 'http://127.0.0.1:4484', GITEA_URL: 'http://127.0.0.1:3180',
  GITEA_CLIENT_ID: local.clientId, GITEA_CLIENT_SECRET: local.clientSecret,
  WEB_WRITE_ENABLED: 'true', AUTO_PR_ENABLED: 'true', AUTO_PR_APPEND_ENABLED: 'true', AUTO_PR_GIT_PATH: runtime.git,
  WEB_REFS_ENABLED: 'true', WEB_FORKS_ENABLED: 'true', WEB_FORK_DIFF_ENABLED: 'true', WEB_FORK_REVIEWS_ENABLED: 'true',
  WEB_SUBSCRIPTIONS_ENABLED: 'true', WEB_NOTIFICATIONS_ENABLED: 'true',
  WEB_RELEASES_ENABLED: 'true', WEB_ORGANIZATION_READ_ENABLED: 'true', WEB_REPOSITORY_ARCHIVE_ENABLED: 'true',
  WEB_RELEASE_PUBLISH_ENABLED: 'true', WEB_NOTIFICATION_WRITE_ENABLED: 'true', WEB_ORGANIZATION_WRITE_ENABLED: 'true', WEB_FORK_MERGE_ENABLED: 'true',
  ORGANIZATION_DB_PATH: path.join(work, 'organization-invitations.sqlite'),
  WEB_REPOSITORY_LIFECYCLE_ENABLED: 'true', WEB_REPOSITORY_IMPORT_ENABLED: 'false',
  REPOSITORY_LIFECYCLE_DB_PATH: path.join(work, 'repository-lifecycle.sqlite'),
  WEB_ISSUE_LABELS_ENABLED: 'true', WEB_ISSUE_ASSIGNEES_ENABLED: 'true', WEB_ISSUE_MILESTONES_ENABLED: 'true',
  SECURITY_DB_PATH: path.join(work, 'security.sqlite'), AGENT_ENABLED: 'false'
} });
app.get('/local-a04/health', async () => ({ profile: 'A04_LOCAL_REAL', mode: 'gitea', origin: 'http://127.0.0.1:4484', gitea: 'http://127.0.0.1:3180', webWrite: true, autoPr: true, appendEnabled: true, issueMetadata: true, subscriptions: true, notifications: true, refs: true, forks: true, forkDiff: true, forkReviews: true, releases: true, organizations: true, archive: true }));
await app.listen({ host: '127.0.0.1', port: 4484 });
fs.writeFileSync(path.join(work, 'portal.pid.json'), JSON.stringify({ pid: process.pid, script: 'scripts/a04-local-server.ts', port: 4484 }));
console.log('A-04 真实本机门户：http://127.0.0.1:4484；上传会保存到本机 Gitea。');
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, async () => { await app.close(); process.exit(0); });
