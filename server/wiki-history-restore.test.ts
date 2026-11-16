import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import type { Identity } from './domain';
import { wikiHistoricalBody, restoreWikiHistoricalBody } from './wiki-history-body';
import { wikiHistoryChanged, wikiRestoreUncertain, type WikiGitReader, type WikiGitWriter } from './wiki-history-git';

const old = 'a'.repeat(40), current = 'b'.repeat(40), head = 'c'.repeat(40), child = 'e'.repeat(40);
const blob = (s: string) => createHash('sha1').update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest('hex');
async function fixture(t: { after(f: () => Promise<void>): void }) {
  const f = await issueEditingFixture(t, { SECURITY_DB_PATH: ':memory:', CAMPUS_DB_PATH: ':memory:' });
  f.repo.has_wiki = true; f.repo.created_at = '2026-11-16T00:00:00Z';
  const identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-secret', oauthScopes: [...OAUTH_SCOPES] }, refreshed = structuredClone(identity);
  const state = { head, current, body: 'PRIVATE-CURRENT\r\n正文', history: [{ sha: current, message: 'Current' }, { sha: old, message: 'Old' }], bodies: new Map([[old, 'PRIVATE-OLD\r\n正文'], [current, 'PRIVATE-CURRENT\r\n正文']]), reads: 0, writes: 0, starts: 0, beforeRead: undefined as undefined | (() => void), beforePush: undefined as undefined | (() => void), afterPush: undefined as undefined | (() => void), auditFailure: '', audits: [] as any[] };
  const summary = () => ({ sub_url: 'Home', title: 'Home', last_commit: { sha: state.current } });
  f.state.hook = (p, method, search) => {
    assert.equal(method, 'GET');
    if (p.endsWith('/wiki/pages')) return Response.json(new URLSearchParams(search).get('page') === '1' ? [summary()] : [], { headers: { 'x-total-count': '1' } });
    if (p.endsWith('/wiki/page/Home')) return Response.json({ ...summary(), content_base64: Buffer.from(state.body).toString('base64'), commit_count: state.history.length });
    if (p.endsWith('/wiki/revisions/Home')) { const page = Number(new URLSearchParams(search).get('page')); return Response.json({ count: state.history.length, commits: state.history.slice((page - 1) * 30, page * 30) }); }
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher);
  let opening = true;
  const c = await MetadataContext.open(adapter, 10, async () => { const i = opening ? identity : structuredClone(refreshed); opening = false; return { identity: i, repo: await adapter.repo(i, 10) }; }, (event, _repo, _actor, detail) => { if (state.auditFailure && event.endsWith(state.auditFailure)) throw Error('Private audit failure'); state.audits.push({ event, detail: JSON.parse(detail) }); }, false);
  const reader: WikiGitReader = async (_a, _i, _r, input, access, verify) => {
    state.reads++; state.beforeRead?.(); await access(); const proof = { ref: 'refs/heads/wiki-main', headSha: state.head, treeSha: 'd'.repeat(40), currentBlob: blob(state.body), mode: '100644', selectedBlob: blob(state.bodies.get(input.selectedSha)!), body: state.bodies.get(input.selectedSha)! };
    await verify(); await access(); return proof;
  };
  const writer: WikiGitWriter = async (_a, _i, _r, proof, access, beforePush) => {
    state.starts++; state.beforePush?.(); await beforePush(child); await access(); state.writes++;
    state.head = child; state.current = child; state.body = proof.body; state.bodies.set(child, proof.body); state.history.unshift({ sha: child, message: 'Restore' }); state.afterPush?.(); return { commitSha: child, treeSha: 'd'.repeat(40) };
  };
  const read = (id = old) => wikiHistoricalBody(c, 'Home', id, false, { executable: 'git' }, reader);
  const payload = async (id = old) => ({ commitSha: id, expectedRevision: (await read(id)).revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true });
  const restore = async (raw?: any, use = writer) => restoreWikiHistoricalBody(c, 'Home', raw ?? await payload(), false, { executable: 'git' }, reader, use);
  return { ...f, nativeState: f.state, c, identity, refreshed, state, read, payload, restore, reader, writer };
}

test('historical body returns exact fixed old bytes and bound current proof, not native current bytes or Git transport/private authors', async t => {
  const f = await fixture(t), result = await f.read(); assert.equal(result.body, 'PRIVATE-OLD\r\n正文'); assert.equal(result.commitSha, old); assert.equal(result.currentCommitSha, current); assert.equal(result.wikiHeadSha, head); assert.equal(result.historyRetained, true); assert.equal(result.nonAtomic, true); assert.match(result.revision, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(result), /email|author|fixture-secret|\.wiki\.git|refs\/heads/); assert.equal(f.state.writes, 0); assert.equal(f.state.audits.length, 0);
});
test('one explicit restore is a new normal history version and ID/hash-only audit without copying old authors or reset/delete', async t => {
  const f = await fixture(t), before = structuredClone(f.state.history), result = await f.restore(); assert.equal(result.baseSha, head); assert.equal(result.restoredFrom, old); assert.equal(result.commitSha, child); assert.equal(f.state.body, 'PRIVATE-OLD\r\n正文'); assert.equal(f.state.writes, 1); assert.deepEqual(f.state.history.slice(1), before); assert.equal(f.state.audits.length, 2);
  for (const row of f.state.audits) { assert.deepEqual(Object.keys(row.detail).sort(), ['baseSha', 'commitSha', 'nameHash', 'selectedSha']); assert.equal(row.detail.commitSha, child); assert.doesNotMatch(JSON.stringify(row.detail), /PRIVATE|Home|fixture-secret/); }
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|"body"|author|email/);
});
test('foreign SHA is404 before Git, current equal body no-op422 and100-entry history refuses new restore before writer dispatch', async t => {
  const f = await fixture(t); await assert.rejects(f.read('f'.repeat(40)), (e: any) => e.status === 404); assert.equal(f.state.reads, 0);
  await assert.rejects(f.restore(await f.payload(current)), (e: any) => e.code === 'WIKI_NO_CHANGE'); assert.equal(f.state.starts, 0);
  f.state.history.push(...Array.from({ length: 98 }, (_, n) => ({ sha: (n + 1).toString(16).padStart(40, '0'), message: 'Synthetic history' })));
  await assert.rejects(f.restore(), (e: any) => e.status === 413); assert.equal(f.state.starts, 0); assert.equal(f.state.writes, 0);
});
test('stale or cross-actor revision and forged extra inputs are never dispatched', async t => {
  const f = await fixture(t), original = await f.payload();
  for (const raw of [{ ...original, body: 'PRIVATE-FORGED' }, { ...original, ref: 'main' }, { ...original, name: 'Other' }, { ...original, confirmHistoryRetained: false }, { ...original, commitSha: 'HEAD' }, { ...original, expectedRevision: '0'.repeat(64) }]) await assert.rejects(f.restore(raw));
  f.identity.accessToken = 'different-context'; f.refreshed.accessToken = 'different-context'; await assert.rejects(f.restore(original), (e: any) => e.status === 409); assert.equal(f.state.writes, 0);
});
test('unrelated Wiki head change during beforePush proof rejects stale plan without write or audit completion', async t => {
  const f = await fixture(t), input = await f.payload(); f.state.beforePush = () => { f.state.head = 'f'.repeat(40); };
  await assert.rejects(f.restore(input), (e: any) => e.code === 'WIKI_HISTORY_CHANGED'); assert.equal(f.state.writes, 0); assert.equal(f.state.audits.length, 0);
});

const changes = [
  ['token', (f: any) => { f.refreshed.accessToken = 'changed'; }], ['grant', (f: any) => { f.refreshed.oauthScopes = ['all']; }],
  ['actor', (f: any) => { f.refreshed.user.id = 99; }], ['incarnation', (f: any) => { f.repo.created_at = '2026-11-16T00:00:01Z'; }],
  ['Wiki disabled', (f: any) => { f.repo.has_wiki = false; }], ['permission downgrade', (f: any) => { f.repo.permissions.push = false; }],
] as const;
for (const [name, change] of changes) {
  test('loaded historical read '+name+' drift discards its old body before return', async t => { const f = await fixture(t); f.state.beforeRead = () => change(f); await assert.rejects(f.read()); assert.equal(f.state.writes, 0); });
  test('prepush '+name+' change prevents any restore dispatch', async t => { const f = await fixture(t), raw = await f.payload(); f.state.beforePush = () => change(f); await assert.rejects(f.restore(raw)); assert.equal(f.state.writes, 0); });
  test('applied restore '+name+' change is unknown with one preserved new version and actual attempted child audit', async t => { const f = await fixture(t), raw = await f.payload(); f.state.afterPush = () => change(f); await assert.rejects(f.restore(raw), (e: any) => e.code === 'WIKI_RESTORE_UNCERTAIN'); assert.equal(f.state.writes, 1); assert.equal(f.state.history.length, 3); assert.equal(f.state.body, 'PRIVATE-OLD\r\n正文'); assert.equal(f.state.audits.at(-1).event, 'wiki.restore.uncertain'); assert.equal(f.state.audits.at(-1).detail.commitSha, child); });
}
test('99-entry current history can restore to exactly100 without pruning any old record', async t => {
  const f = await fixture(t); f.state.history.push(...Array.from({ length: 97 }, (_, n) => ({ sha: (n + 1).toString(16).padStart(40, '0'), message: 'Synthetic history' })));
  const before = structuredClone(f.state.history); await f.restore(); assert.equal(f.state.history.length, 100); assert.deepEqual(f.state.history.slice(1), before); assert.equal(f.state.writes, 1);
});
test('audit started failure means no push; completion failure is unknown and does not compensate committed body', async t => {
  const f = await fixture(t); f.state.auditFailure = 'started'; await assert.rejects(f.restore()); assert.equal(f.state.writes, 0);
  f.state.auditFailure = 'completed'; await assert.rejects(f.restore(), (e: any) => e.code === 'WIKI_RESTORE_UNCERTAIN'); assert.equal(f.state.writes, 1); assert.equal(f.state.current, child);
});
test('ambiguous Git delivery remains unknown with no retry even when the driver cannot return an acknowledged receipt', async t => {
  const f = await fixture(t); const driver: WikiGitWriter = async (...args) => { await f.writer(...args); throw wikiRestoreUncertain(); };
  await assert.rejects(f.restore(undefined, driver), (e: any) => e.code === 'WIKI_RESTORE_UNCERTAIN'); assert.equal(f.state.writes, 1); assert.equal(f.state.current, child); assert.equal(f.state.audits.at(-1).detail.commitSha, child);
});
test('known lease conflict is409 and never reported as applied or automatically retried', async t => {
  const f = await fixture(t); const driver: WikiGitWriter = async (_a, _i, _r, _p, _access, before) => { await before(child); throw wikiHistoryChanged(); };
  await assert.rejects(f.restore(undefined, driver), (e: any) => e.status === 409); assert.equal(f.state.writes, 0); assert.equal(f.state.audits.length, 1);
});
test('loaded old body is discarded when real native page/history changes during the injected Git read await', async t => {
  const f = await fixture(t); f.state.beforeRead = () => { f.state.body = 'PRIVATE-CONCURRENT'; f.state.bodies.set(current, f.state.body); };
  await assert.rejects(f.read(), (e: any) => e.status === 409); assert.equal(f.state.writes, 0);
});
test('native catalog omitting a Git file while retaining its count rejects read and restore before the Git driver', async t => {
  const f = await fixture(t), raw = await f.payload(), previous = f.nativeState.hook, reads = f.state.reads;
  f.nativeState.hook = (p, method, search) => p.endsWith('/wiki/pages') ? Response.json([], { headers: { 'x-total-count': '1' } }) : previous?.(p, method, search);
  await assert.rejects(f.read(), (e: any) => e.code === 'INVALID_WIKI_RESPONSE');
  await assert.rejects(f.restore(raw), (e: any) => e.code === 'INVALID_WIKI_RESPONSE');
  assert.equal(f.state.reads, reads); assert.equal(f.state.writes, 0); assert.equal(f.state.audits.length, 0);
});
