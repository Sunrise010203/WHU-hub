import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function prepareWikiUnicodeFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity) {
  const repo = await service.create(owner, { name: 'wiki-unicode-native', description: '', visibility: 'private' }); await service.setMember(owner, repo, reader.user.login, 'read');
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`, send = async (suffix: string, method = 'GET', body?: unknown, actor = owner) => {
    const r = await fetch(adapter.config.giteaUrl + root + suffix, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null, total: r.headers.get('x-total-count') };
  };
  const pages: any[] = [];
  for (const title of ['Home', '中文指南', '日本語 ガイド', 'Café', 'Σημειώσεις']) {
    const r = await send('/wiki/new', 'POST', { title, content_base64: Buffer.from('# ' + title + '\r\nSynthetic Unicode body.\r\n').toString('base64'), message: 'Synthetic Wiki page' }); assert.equal(r.status, 201); pages.push(r.data);
  }
  return { repo, root, send, pages };
}
export async function verifyWikiUnicodeReadGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  try {
    const f = await prepareWikiUnicodeFixture(adapter, service, owner, reader); observations.created = f.pages;
    const refs = (await f.send('/git/refs')).data; observations.catalog = await f.send('/wiki/pages?page=1&limit=50', 'GET', undefined, reader); assert.equal(observations.catalog.status, 200);
    observations.reads = []; observations.histories = [];
    for (const page of f.pages) {
      const r = await f.send('/wiki/page/' + encodeURIComponent(decodeURIComponent(page.sub_url)), 'GET', undefined, reader); observations.reads.push(r); assert.equal(r.status, 200, page.sub_url); assert.equal(r.data.sub_url, page.sub_url); assert.equal(encodeURIComponent(decodeURIComponent(page.sub_url)), page.sub_url); assert.equal(r.data.content_base64, page.content_base64);
      const h = await f.send('/wiki/revisions/' + encodeURIComponent(decodeURIComponent(page.sub_url)) + '?page=1', 'GET', undefined, reader); observations.histories.push(h); assert.equal(h.status, 200); assert.equal(h.data.count, 1); assert.equal(h.data.commits[0].sha, page.last_commit.sha);
    }
    checks.push('read member resolves native Unicode percent-encoded sub_url through one decoded logical name and one fixed encoded segment with exact body and per-page history');
    const jp = f.pages.find(p => p.title === '日本語 ガイド'); assert.equal(decodeURIComponent(jp.sub_url), '日本語-ガイド'); assert.equal(decodeURIComponent(f.pages.find(p => p.title === '中文指南').sub_url), '中文指南');
    checks.push('native canonical sub_url percent-encodes Chinese NFC accented and Greek names; spaces normalize to hyphens before encoding');
    const name = '中文指南', before = (await f.send('/wiki/page/' + encodeURIComponent(name))).data;
    const edit = await f.send('/wiki/page/' + encodeURIComponent(name), 'PATCH', { title: name, content_base64: Buffer.from('# Updated 中文指南\r\n').toString('base64'), message: 'Explicit fixture update' }); assert.equal(edit.status, 200);
    observations.changedHistory = await f.send('/wiki/revisions/' + encodeURIComponent(name) + '?page=1', 'GET', undefined, reader); assert.equal(observations.changedHistory.data.count, 2); assert.equal(observations.changedHistory.data.commits[1].sha, before.last_commit.sha);
    await f.send('', 'PATCH', { archived: true }); observations.archived = await f.send('/wiki/page/' + encodeURIComponent(name), 'GET', undefined, reader); assert.equal(observations.archived.status, 200); await f.send('', 'PATCH', { archived: false });
    await f.send('', 'PATCH', { has_wiki: false }); observations.disabled = await f.send('/wiki/page/' + encodeURIComponent(name), 'GET', undefined, reader); assert.equal(observations.disabled.status, 404); await f.send('', 'PATCH', { has_wiki: true });
    checks.push('actual Unicode page edit advances only its page history; archive allows reads and disabled Wiki denies native page');
    await service.setMember(owner, f.repo, reader.user.login, null); observations.revoked = await f.send('/wiki/page/' + encodeURIComponent(name), 'GET', undefined, reader); assert.equal(observations.revoked.status, 404); assert.deepEqual((await f.send('/git/refs')).data, refs);
    assert.deepEqual((await f.send('/wiki/page/Home')).data, f.pages[0]); checks.push('actual private membership revocation hides page and normal Home plus ordinary Git refs stay unchanged');
    completed = true; return `Wiki Unicode read native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'wiki-unicode-read-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY' }, null, 2)); }
}
