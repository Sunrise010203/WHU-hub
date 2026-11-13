import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import net from 'node:net';
import { SecurityStore } from '../server/security-store';
import { CampusStore } from '../server/campus-store';
import { OrganizationInvitations } from '../server/organization-invitations';
import { RepositoryLifecycleStore } from '../server/repository-lifecycle-store';
import { AgentStore, type StoredTask } from '../server/coding-agent';
import { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { createManagedBackup, restoreManagedBackup, type BackupPlan } from './managed-backup';

// Called only after the harness stopped its own native process and portal writers.
// No model, runner, existing user instance or production source is used.
export async function verifyCManagedRecovery(work: string, exe: string, env: NodeJS.ProcessEnv, origin: string, owner: Identity, member: Identity) {
  const root = join(dirname(work), `c-managed-recovery-${Date.now()}`);
  const sources = { portal: join(root, 'portal'), gitea: work, config: join(root, 'config'), keys: join(root, 'keys') };
  for (const directory of [root, sources.portal, sources.config, sources.keys]) await mkdir(directory);
  const nativeFixture = JSON.parse(await readFile(join(work, 'repository-recovery-fixture.json'), 'utf8'));
  const entry = nativeFixture.entry, repoId: number = entry.repositoryId;
  const key = randomBytes(32), timestamp = new Date().toISOString();
  await writeFile(join(sources.keys, 'agent.key'), key, { mode: 0o600 });
  const task: StoredTask = { id: randomUUID(), repoId, userId: owner.user.id, createdAt: timestamp, base: 'main', baseSha: nativeFixture.refs.branches[0].sha, instruction: 'C encrypted persistence fixture only', summary: 'No model or code execution', changes: [], digest: 'a'.repeat(64), state: 'proposed', branch: 'c-recovery-fixture', files: { 'proof.txt': 'C-ENCRYPTED-PERSISTENCE' } };
  const audit = new SecurityStore(join(sources.portal, 'security.sqlite'));
  try { audit.audit(repoId, 'c_restore_fixture', 'synthetic-c-reviewer'); } finally { audit.close(); }
  const campus = new CampusStore(join(sources.portal, 'campus.sqlite'));
  const assignment = { id: randomUUID(), kind: 'assignment' as const, title: 'C restore assignment', description: 'Synthetic only', criteria: 'restore exact data', teacher: owner.user, students: [member.user.login], deadline: null, createdAt: timestamp, closed: false };
  const deployment = { id: randomUUID(), repositoryId: repoId, repositoryName: 'fixture-only', repositoryOwnerId: owner.user.id, commitSha: task.baseSha, directory: '', createdAt: timestamp, fileCount: 1, bytes: 21 };
  try { campus.createTask(assignment); campus.publish(deployment, [{ path: 'index.html', mime: 'text/html', bytes: Buffer.from('<h1>C-PAGES-PROOF</h1>') }], null); } finally { campus.close(); }
  const invitations = new OrganizationInvitations(join(sources.portal, 'organization.sqlite'), origin);
  let invitation;
  try { invitation = invitations.create({ org: { id: 777, login: 'c-org-fixture', name: 'C fixture' }, team: { id: 778, orgId: 777, name: 'C team', permission: 'write', revision: 'fixture', editable: true }, issuer: owner.user, recipient: member.user }); } finally { invitations.close(); }
  const agent = new AgentStore(join(sources.portal, 'agent.sqlite'), key);
  try { agent.save(task); } finally { agent.close(); }
  await copyFile(join(work, 'lifecycle-journal.sqlite'), join(sources.portal, 'lifecycle.sqlite'));
  const environmentFile = join(sources.config, 'production.env');
  await writeFile(environmentFile, 'SECURITY_DB_PATH=/data/security.sqlite\nCAMPUS_DB_PATH=/data/campus.sqlite\nORGANIZATION_DB_PATH=/data/organization.sqlite\nAGENT_DB_PATH=/data/agent.sqlite\nREPOSITORY_LIFECYCLE_DB_PATH=/data/lifecycle.sqlite\nAGENT_ENABLED=false\nWEB_REPOSITORY_LIFECYCLE_ENABLED=false\nWEB_ORGANIZATION_WRITE_ENABLED=false\n', { mode: 0o600 });
  const plan: BackupPlan = { version: 1, environmentFile, externalDatabase: 'none', sources };
  const started = Date.now(), backup = await createManagedBackup(plan, join(root, 'backup'), true), backupMs = Date.now() - started;
  const restoreStart = Date.now(), restoredRoot = join(root, 'restored');
  const restored = await restoreManagedBackup(join(root, 'backup'), restoredRoot);
  const restoreMs = Date.now() - restoreStart;
  assert.equal(restored.databases.length, 5);
  const checks: string[] = [];
  const restoredSecurity = new SecurityStore(join(restoredRoot, 'portal/security.sqlite'));
  try { assert.ok(restoredSecurity.events(repoId).items.some(item => item.event === 'c_restore_fixture')); } finally { restoredSecurity.close(); }
  const restoredCampus = new CampusStore(join(restoredRoot, 'portal/campus.sqlite'));
  try { assert.deepEqual(restoredCampus.task(assignment.id), assignment); assert.equal(restoredCampus.active(repoId), deployment.id); assert.equal(restoredCampus.siteFile(repoId, 'index.html')?.bytes.toString(), '<h1>C-PAGES-PROOF</h1>'); } finally { restoredCampus.close(); }
  const restoredInvitations = new OrganizationInvitations(join(restoredRoot, 'portal/organization.sqlite'), origin);
  try { assert.deepEqual(restoredInvitations.get(invitation.id), invitation); assert.equal(restoredInvitations.list(member.user.id, false, 1).items.length, 1); } finally { restoredInvitations.close(); }
  const restoredAgent = new AgentStore(join(restoredRoot, 'portal/agent.sqlite'), await readFile(join(restoredRoot, 'keys/agent.key')));
  try { assert.deepEqual(restoredAgent.get(task.id, repoId, owner.user.id), task); assert.throws(() => restoredAgent.get(task.id, repoId, owner.user.id + 999)); } finally { restoredAgent.close(); }
  const lifecycle = new RepositoryLifecycleStore(join(restoredRoot, 'portal/lifecycle.sqlite'));
  try { assert.equal(lifecycle.blocked(repoId), true); assert.equal(lifecycle.bin(repoId)?.version, entry.version); } finally { lifecycle.close(); }
  checks.push('All five actual portal store formats reopened; audit, assignment, Pages bytes/active deployment, owner-bound invitation, encrypted task with independent key and recycle UUID survive');
  const nativeRoot = join(restoredRoot, 'gitea'), ini = join(nativeRoot, 'app.ini');
  await writeFile(ini, (await readFile(ini, 'utf8')).replaceAll(work.replaceAll('\\', '/'), nativeRoot.replaceAll('\\', '/')), { mode: 0o600 });
  const occupied = await new Promise<boolean>(resolve => { const socket = net.connect(Number(new URL(origin).port), '127.0.0.1'); socket.once('connect', () => { socket.destroy(); resolve(true); }); socket.once('error', () => resolve(false)); });
  if (occupied) throw Error('Dedicated restore port occupied; existing process untouched');
  const child = spawn(exe, ['web', '--work-path', nativeRoot, '--config', ini], { cwd: nativeRoot, env, stdio: 'ignore', windowsHide: true });
  try {
    const adapter = new GiteaAdapter({ giteaUrl: origin, clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4496' });
    let ready = false;
    for (let i = 0; i < 120; i++) { if (child.exitCode !== null) throw Error('Restored native failed startup'); try { assert.equal((await adapter.currentUser(owner)).id, owner.user.id); ready = true; break; } catch { await new Promise(resolve => setTimeout(resolve, 250)); } }
    assert.ok(ready);
    const repo = (await adapter.request<any>(`/api/v1/repositories/${repoId}`, owner)).data;
    assert.equal(repo.id, repoId); assert.equal(repo.private, true); assert.equal(repo.archived, true);
    const prefix = `/api/v1/repos/${repo.owner.login}/${repo.name}`;
    assert.deepEqual((await adapter.request<any[]>(prefix + '/branches', owner)).data.map(b => ({ name: b.name, sha: b.commit.id })), nativeFixture.refs.branches);
    const issue = (await adapter.request<any>(prefix + `/issues/${nativeFixture.issueNumber}`, owner)).data;
    assert.equal(issue.id, nativeFixture.issueId); assert.equal(issue.body, nativeFixture.issueBody);
    assert.ok((await adapter.request<any[]>(prefix + `/issues/${nativeFixture.issueNumber}/comments`, owner)).data.some(c => c.id === nativeFixture.commentId && c.body === nativeFixture.commentBody));
    assert.equal((await adapter.repo(member, repoId)).permissions.read, true);
    checks.push('Checksum-restored real Gitea restarts: current owner grant, same private/archived repository ID, branch SHAs, Issue/comment bodies and collaborator permission match');
  } finally { if (child.exitCode === null) { const ended = new Promise<void>(resolve => child.once('exit', () => resolve())); child.kill(); await ended; } }
  await writeFile(join(work, 'c-managed-recovery-report.json'), JSON.stringify({ complete: true, isolated: true, independentCReview: true, files: backup.files, databases: restored.databases, sqliteQuickCheck: restored.sqliteQuickCheck, backupMs, restoreMs, checks, liveCopyUsed: false, productionRpoRtoCertified: false, externalDatabaseRecovery: 'NOT_RUN', realModelOrRunnerExecuted: false }, null, 2));
  return 'C managed stopped recovery: five actual portal stores + keys + config + restarted real native business data';
}
