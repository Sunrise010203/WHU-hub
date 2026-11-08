import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { createBackup, restoreBackup } from './offline-backup';
import { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { RepositoryLifecycleStore } from '../server/repository-lifecycle-store';

// The harness must have stopped its own fresh Gitea and closed its portals before calling.
export async function verifyRepositoryLifecycleRecovery(work: string, exe: string, env: NodeJS.ProcessEnv, origin: string, owner: Identity, member: Identity) {
  const sibling = path.dirname(work), stamp = Date.now(), backup = path.join(sibling, `lifecycle-offline-backup-${stamp}`), destination = path.join(sibling, `lifecycle-offline-restored-${stamp}`);
  const checks: string[] = [];
  const saved = await createBackup({ gitea: work }, backup, true);
  const restored = await restoreBackup(backup, destination); assert.equal(saved.files, restored.files);
  checks.push(`stopped disposable native instance and portal journals: ${restored.files} files inventoried, checksummed and restored to fresh destination without overwriting any existing directory`);
  const root = path.join(destination, 'gitea'), ini = path.join(root, 'app.ini'), unix = (s: string) => s.replaceAll('\\', '/');
  const config = await readFile(ini, 'utf8');
  await writeFile(ini, config.replaceAll(unix(work), unix(root)), { mode: 0o600 });
  const port = Number(new URL(origin).port);
  const occupied = await new Promise<boolean>(resolve => { const s = net.connect(port, '127.0.0.1'); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('error', () => resolve(false)); });
  if (occupied) throw Error('Recovery drill port occupied; existing process was not stopped');
  const child = spawn(exe, ['web', '--work-path', root, '--config', ini], { cwd: root, env, stdio: 'ignore', windowsHide: true });
  let complete = false;
  try {
    const adapter = new GiteaAdapter({ giteaUrl: origin, clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4496' });
    let ready = false;
    for (let i = 0; i < 120; i++) {
      if (child.exitCode !== null) throw Error('Restored disposable native instance failed startup');
      try { assert.equal((await adapter.currentUser(owner)).id, owner.user.id); ready = true; break; } catch { await new Promise(resolve => setTimeout(resolve, 500)); }
    }
    assert.ok(ready);
    const fixture = JSON.parse(await readFile(path.join(root, 'repository-recovery-fixture.json'), 'utf8')), entry = fixture.entry;
    const raw = async (url: string) => (await adapter.request<any>(url, owner)).data;
    const repo = await raw(`/api/v1/repositories/${entry.repositoryId}`), prefix = `/api/v1/repos/${repo.owner.login}/${repo.name}`;
    assert.equal(repo.owner.id, owner.user.id); assert.equal(repo.name, entry.storedName); assert.equal(repo.private, true); assert.equal(repo.archived, true);
    assert.deepEqual((await raw(prefix + '/branches')).map((b: any) => ({ name: b.name, sha: b.commit.id })), fixture.refs.branches);
    assert.deepEqual(Buffer.from((await raw(prefix + '/contents/binary.dat?ref=main')).content, 'base64'), Buffer.from(fixture.binary, 'base64'));
    const issue = await raw(prefix + `/issues/${fixture.issueNumber}`); assert.equal(issue.id, fixture.issueId); assert.equal(issue.body, fixture.issueBody);
    assert.ok((await raw(prefix + `/issues/${fixture.issueNumber}/comments`)).some((c: any) => c.id === fixture.commentId && c.body === fixture.commentBody));
    assert.equal((await adapter.repo(member, entry.repositoryId)).permissions.read, true);
    checks.push('restored Gitea actually starts from copied database/config/Git paths: original user grant, repository ID/private/archive state, exact branch SHA, binary blob, Issue/comment IDs+bodies and collaborator read authorization survive');
    const store = new RepositoryLifecycleStore(path.join(root, 'lifecycle-journal.sqlite'));
    try {
      assert.equal(store.blocked(entry.repositoryId), true); assert.equal(store.bin(entry.repositoryId)?.version, entry.version); assert.equal(store.get(entry.version)?.state, 'completed');
      adapter.setRepositoryUnavailable(id => store.blocked(id)); await assert.rejects(adapter.repo(owner, entry.repositoryId));
    } finally { store.close(); }
    checks.push('restored portal journal retains exact recycle UUID/operation and excludes normal adapter reads after disaster recovery; native collaborator access is explicitly not revoked');
    complete = true;
  } finally {
    if (child.exitCode === null) { const ended = new Promise<void>(resolve => child.once('exit', () => resolve())); child.kill(); await ended; }
    await writeFile(path.join(work, 'repository-lifecycle-recovery-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), complete, isolated: true, restoredFiles: restored.files, checks, productionRpoRtoCertified: false }, null, 2));
  }
  return `${checks.length} stopped-instance real data recovery groups (${restored.files} files)`;
}
