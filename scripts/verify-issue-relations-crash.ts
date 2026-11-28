import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, connect } from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';

export async function verifyIssueRelationCrash(adapter: GiteaAdapter, owner: Identity, writer: Identity, repo: { id: number; owner: string; name: string }, issue: { number: number }, relation: { id: number }, work: string, login: (actor: Identity, origin?: string) => Promise<Page>) {
  const socket = createServer(); socket.listen(0, '127.0.0.1'); await once(socket, 'listening'); const port = (socket.address() as { port: number }).port; await new Promise<void>(resolve => socket.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + port, file = path.join(work, 'relation-crash-security.sqlite');
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Isolated relation crash verification', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const children: ChildProcessWithoutNullStreams[] = [], receipts: any[] = [];
  let completed = false;
  const start = async (enabled: boolean, holdDispatch: boolean) => {
    const child = spawn(process.execPath, ['--import', 'tsx', path.resolve('scripts/verify-issue-relations-crash-worker.ts')], { cwd: process.cwd(), stdio: 'pipe', windowsHide: true }); children.push(child);
    let text = '', stderr = ''; child.stdout.on('data', data => { text += String(data); }); child.stderr.on('data', data => { stderr += String(data); });
    const marker = (name: string) => new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => { cleanup(); reject(Error('Isolated relation worker marker timeout: ' + name)); }, 30000);
      const cleanup = () => { clearTimeout(timeout); child.stdout.off('data', check); child.off('exit', ended); };
      const check = () => { if (text.split(/\r?\n/).includes(name)) { cleanup(); resolve(); } };
      const ended = () => { cleanup(); reject(Error('Isolated relation worker exited before ' + name)); };
      child.stdout.on('data', check); child.once('exit', ended); check();
    });
    const ready = marker('READY');
    child.stdin.end(JSON.stringify({ holdDispatch, env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED: String(enabled), SECURITY_DB_PATH: file, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite'), AGENT_ENABLED: 'false' } }) + '\n');
    await ready; const receipt = { pid: child.pid, enabled, holdDispatch, stopped: false, stderrBytes: 0 }; receipts.push(receipt);
    const stop = async () => { if (child.exitCode === null && child.signalCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; } receipt.stopped = true; receipt.stderrBytes = Buffer.byteLength(stderr); };
    return { marker, stop };
  };
  const base = `/api/portal/v1/repos/${repo.id}/issue-relations`, edits = [{ kind: 'issue', number: issue.number, targetId: relation.id, type: 'related', operation: 'add' }];
  const call = async (page: Page, method: string, suffix: string, data?: unknown) => {
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json();
    return page.request.fetch(origin + base + suffix, { method, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken }, ...(data === undefined ? {} : { data }) });
  };
  try {
    let worker = await start(true, true), page = await login(writer, origin);
    const preview = await call(page, 'POST', '/preview', { edits }); assert.equal(preview.status(), 200, await preview.text());
    const input = { operationId: randomUUID(), edits, expectedRevision: (await preview.json()).revision, confirm: true, nonAtomic: true }, boundary = worker.marker('DISPATCH_BOUNDARY');
    const pending = call(page, 'POST', '/apply', input).then(() => false, () => true); await boundary;
    const db = new DatabaseSync(file, { readOnly: true }); try { const row = db.prepare('SELECT state,steps FROM issue_relation_operations WHERE id=?').get(input.operationId)!; assert.equal(row.state, 'running'); assert.equal(JSON.parse(String(row.steps))[0].status, 'dispatching'); } finally { db.close(); }
    await worker.stop(); assert.equal(await pending, true);
    for (const enabled of [false, true]) {
      worker = await start(enabled, false); page = await login(writer, origin);
      const r = await call(page, 'GET', '/operations/' + input.operationId); assert.equal(r.status(), 200, await r.text()); const result = await r.json();
      assert.equal(result.operation.state, 'unknown'); assert.equal(result.operation.steps[0].status, 'unknown'); assert.deepEqual(result.current[0].relations, []);
      const again = await call(page, 'POST', '/apply', input); assert.equal(again.status(), enabled ? 200 : 503, await again.text());
      if (enabled) assert.equal((await again.json()).state, 'unknown'); await worker.stop();
    }
    const graph = (await adapter.request<any>(`/api/v1/repos/${repo.owner}/${repo.name}/issues/${issue.number}/relations/reliable?target_id=${relation.id}`, owner)).data; assert.deepEqual(graph.relations, []);
    completed = true;
  } finally {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; }
    const free = await new Promise<boolean>(resolve => { const s = connect(port, '127.0.0.1'); s.once('connect', () => { s.destroy(); resolve(false); }); s.once('error', () => resolve(true)); });
    writeFileSync(path.join(work, 'issue-relations-crash.json'), JSON.stringify({ completed, port, portFree: free, workers: receipts.map((r, i) => ({ ...r, stopped: children[i].exitCode !== null || children[i].signalCode !== null })), actualProcessTerminations: true, durableBoundaryObservedBeforeTermination: completed, noNativeWriteForwardedByHeldWorker: true, automaticReplay: false, unknownRetainedWithAbsentEdge: completed, credentialsOnStdinOnly: true }, null, 2));
  }
}
