// Native-only recipient window probe. Never treats the native counter as authorized product output.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyNotificationCountGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, ownerRead: Identity, memberRead: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const send = async (p: string, actor = memberRead, method = 'GET', body?: unknown) => { const r = await fetch(adapter.config.giteaUrl + p, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); const raw = await r.text(); assert.ok(Buffer.byteLength(raw) <= 4 * 1024 * 1024); return { status: r.status, data: raw ? JSON.parse(raw) : null }; };
  const windows = (actor = memberRead) => Promise.all([1, 2, 3].map(page => send(`/api/v1/notifications?all=false&page=${page}&limit=20`, actor)));
  try {
    observations.low = await send('/api/v1/notifications?all=false&page=1&limit=20', member); assert.equal(observations.low.status, 403);
    const repo = await service.create(owner, { name: 'notification-count-native', description: '', visibility: 'private' }); observations.repoId = repo.id; await service.setMember(owner, repo, member.user.login, 'read');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
    assert.equal((await send(root + '/subscription', member, 'PUT', { subscribed: true, ignored: false })).status, 200);
    const issue = await service.open(owner, repo, 'issues', { title: 'Count fixture 1', body: 'Synthetic notification only' }); await service.comment(member, repo, issue.number, 'Independent owner thread');
    for (let n = 2; n <= 20; n++) await service.open(owner, repo, 'issues', { title: 'Count fixture ' + n, body: '' });
    assert.equal((await send(root + '/branches', owner, 'POST', { old_branch_name: 'main', new_branch_name: 'count-topic' })).status, 201);
    assert.equal((await send(root + '/contents/count.txt', owner, 'POST', { branch: 'count-topic', content: Buffer.from('count fixture').toString('base64'), message: 'Count fixture' })).status, 201);
    await service.open(owner, repo, 'pulls', { title: 'Count PR fixture', body: '', base: 'main', head: 'count-topic' });
    let pages: Awaited<ReturnType<typeof windows>> = [];
    for (let n = 0; n < 40; n++) { pages = await windows(); assert.ok(pages.every(p => p.status === 200)); if (pages.flatMap(p => p.data).length === 21) break; await new Promise(resolve => setTimeout(resolve, 200)); }
    assert.deepEqual(pages.map(p => p.data.length), [20, 1, 0]); const rows = pages.flatMap(p => p.data); assert.equal(new Set(rows.map(r => r.id)).size, 21); assert.deepEqual([...new Set(rows.map(r => r.subject.type))].sort(), ['Issue', 'Pull']);
    observations.windows = pages; observations.nativeCounter = await send('/api/v1/notifications/new'); assert.equal(observations.nativeCounter.status, 200); checks.push('existing four scopes deny; approved read notification grants drain real21 Issue/PR threads with20/1/0');
    const own = await send('/api/v1/notifications/threads/' + rows[0].id); assert.equal(own.status, 200); observations.otherActor = await send('/api/v1/notifications/threads/' + rows[0].id, ownerRead); assert.equal(observations.otherActor.status, 403);
    const stable = (values: any[]) => values.map(r => [r.id, r.unread, r.pinned, r.updated_at]).sort((a, b) => a[0] - b[0]); observations.afterRead = await windows(); assert.deepEqual(stable(observations.afterRead.flatMap((p: any) => p.data)), stable(rows)); checks.push('thread ownership is actual recipient isolation and repeated reads do not mark read or pin');
    assert.equal((await send(root, owner, 'PATCH', { archived: true })).status, 200); observations.archive = await windows(); assert.deepEqual(stable(observations.archive.flatMap((p: any) => p.data)), stable(rows)); assert.equal((await send(root + '/issues/' + issue.number)).status, 200); assert.equal((await send(root, owner, 'PATCH', { archived: false })).status, 200); checks.push('archive preserves recipient windows and current Issue aliases; reader does not need write/admin');
    await service.setMember(owner, repo, member.user.login, null); observations.revoked = await windows(); const redacted = observations.revoked.flatMap((p: any) => p.data); assert.equal(redacted.length, 21); assert.ok(redacted.every((r: any) => r.repository === null)); observations.counterAfterRevocation = await send('/api/v1/notifications/new'); observations.threadAfterRevocation = await send('/api/v1/notifications/threads/' + rows[0].id); assert.equal(observations.threadAfterRevocation.status, 200); assert.equal(observations.threadAfterRevocation.data.repository, null); checks.push('actual revocation retains native recipient threads with repository:null; raw totals are not visible Issue/PR counts'); completed = true;
    return `Notification count native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'notification-count-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY', productImplemented: false }, null, 2)); }
}
