import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareWikiUnicodeFixture } from './verify-wiki-unicode-read-gate';

export async function verifyWikiUnicodeWriteGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  try {
    const f = await prepareWikiUnicodeFixture(adapter, service, owner, member), refs = (await f.send('/git/refs')).data, before = f.pages.map(p => ({ name: decodeURIComponent(p.sub_url), data: p }));
    const payload = (title: string, body: string) => ({ title, content_base64: Buffer.from(body).toString('base64'), message: 'Synthetic Unicode lifecycle' });
    observations.readDenied = await f.send('/wiki/new', 'POST', payload('读者拒绝', 'Denied'), member); assert.equal(observations.readDenied.status, 403);
    await service.setMember(owner, f.repo, member.user.login, 'write'); assert.equal((await adapter.repo(member, f.repo.id)).permissions.admin, false);
    observations.created = [];
    for (const name of ['中文新页', 'CaféGuide', 'Ελληνικά', 'किताब', '文'.repeat(66) + 'Aa']) {
      const body = '# ' + name + '\r\nExplicit body.\r\n', r = await f.send('/wiki/new', 'POST', payload(name, body), member); observations.created.push(r); assert.equal(r.status, 201); assert.equal(decodeURIComponent(r.data.sub_url), name); assert.equal(r.data.title, name); assert.equal(Buffer.from(r.data.content_base64, 'base64').toString(), body);
      const read = await f.send('/wiki/page/' + encodeURIComponent(name)); assert.equal(read.status, 200); assert.deepEqual(read.data, r.data);
    }
    checks.push('ordinary nonadmin writer creates NFC Chinese accented Greek combining-mark and200byte logical names with exact encoded slug/body readback; read member403');
    const name = '日本語-ガイド', body = '# 日本語 edited\r\n', old = (await f.send('/wiki/page/' + encodeURIComponent(name))).data;
    observations.edit = await f.send('/wiki/page/' + encodeURIComponent(name), 'PATCH', payload(old.title, body), member); assert.equal(observations.edit.status, 200); assert.equal(observations.edit.data.title, old.title); assert.equal(observations.edit.data.sub_url, old.sub_url); assert.notEqual(observations.edit.data.last_commit.sha, old.last_commit.sha);
    const h = await f.send('/wiki/revisions/' + encodeURIComponent(name) + '?page=1'); assert.equal(h.data.count, 2); observations.editedHistory = h;
    const wrongMatch = await fetch(adapter.config.giteaUrl + f.root + '/wiki/page/' + encodeURIComponent(name), { method: 'PATCH', redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + member.accessToken, 'Content-Type': 'application/json', 'If-Match': '"wrong"' }, body: JSON.stringify(payload(old.title, 'Wrong If-Match still applies')) });
    observations.wrongIfMatch = { status: wrongMatch.status, data: await wrongMatch.json() }; assert.equal(observations.wrongIfMatch.status, 200); assert.equal(Buffer.from(observations.wrongIfMatch.data.content_base64, 'base64').toString(), 'Wrong If-Match still applies');
    checks.push('Unicode spaced original title forwards unchanged to single PATCH and preserves exact canonical slug while advancing per-page history');
    const selected = '中文新页', page = (await f.send('/wiki/page/' + encodeURIComponent(selected))).data;
    observations.deleted = await f.send('/wiki/page/' + encodeURIComponent(selected), 'DELETE', undefined, member); assert.equal(observations.deleted.status, 204); assert.equal((await f.send('/wiki/page/' + encodeURIComponent(selected))).status, 404);
    const bytes = execFileSync('git', ['--git-dir', path.join(work, 'repositories', f.repo.owner, f.repo.name + '.wiki.git'), 'show', page.last_commit.sha + ':' + encodeURIComponent(selected) + '.md'], { windowsHide: true }); assert.equal(bytes.toString('base64'), page.content_base64); observations.deletedHistoryRetained = true;
    checks.push('single Unicode DELETE removes only current page; native Wiki Git still retains exact historical content bytes');
    observations.duplicate = await f.send('/wiki/new', 'POST', payload('CaféGuide', 'Duplicate'), member); assert.equal(observations.duplicate.status, 400);
    await f.send('', 'PATCH', { archived: true }); observations.archive = await f.send('/wiki/new', 'POST', payload('归档拒绝', 'Denied'), member); assert.equal(observations.archive.status, 423); await f.send('', 'PATCH', { archived: false });
    await f.send('', 'PATCH', { has_wiki: false }); observations.disabled = await f.send('/wiki/new', 'POST', payload('关闭拒绝', 'Denied'), member); assert.notEqual(observations.disabled.status, 201); await f.send('', 'PATCH', { has_wiki: true });
    await service.setMember(owner, f.repo, member.user.login, null); observations.revoked = await f.send('/wiki/page/' + encodeURIComponent(name), 'PATCH', payload(old.title, 'Denied'), member); assert.equal(observations.revoked.status, 404);
    for (const p of before.filter(p => p.name !== name)) assert.deepEqual((await f.send('/wiki/page/' + encodeURIComponent(p.name))).data, p.data); assert.deepEqual((await f.send('/git/refs')).data, refs);
    checks.push('duplicate title conflict and real archive disabled Wiki revocation enforced; all unrelated original pages and ordinary refs preserved');
    completed = true; return `Wiki Unicode write native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'wiki-unicode-write-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY' }, null, 2)); }
}
