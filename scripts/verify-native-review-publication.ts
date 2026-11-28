import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { APIRequestContext } from '@playwright/test';
import type { Repository } from '../shared/contracts';
import type { NativeReviewContext, ReviewThreadSnapshot } from '../shared/native-review-threads';
import type { Identity } from '../server/domain';
import type { GiteaCollaboration } from '../server/collaboration';
import type { GiteaAdapter } from '../server/gitea';

export async function verifyNativeReviewPublication(options: {
  adapter: GiteaAdapter; service: GiteaCollaboration; owner: Identity; author: Identity; reviewer: Identity; reader: Identity; work: string;
  sessions: Map<number, { page: { request: APIRequestContext }; headers: { Origin: string; 'X-CSRF-Token': string } }>;
  requests: Array<{ path: string; method: string; status: number | null }>; loseNextResponse(): void;
}) {
  const { adapter, service, owner, author, reviewer, reader, work, sessions, requests } = options;
  const checks: string[] = [], rounds: unknown[] = [], hash = (v: unknown) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');
  const evidence: Record<string, unknown> = {}; let completed = false;
  const save = () => writeFileSync(path.join(work, 'native-publication-portal.json'), JSON.stringify({ completed, realOAuth: true, checks, rounds, evidence, nativeProductChanged: false, testOnlyReceiveBarrier: true }, null, 2));
  const until = async (label: string, check: () => Promise<boolean>) => {
    const end = Date.now() + 60000;
    while (Date.now() < end) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 50)); }
    throw Error('Timed out: ' + label);
  };
  const native = async (who: Identity, r: Repository, suffix: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>(`/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}` + suffix, who, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const target = await service.create(owner, { name: 'native-publication-root', description: 'Synthetic publisher contention', visibility: 'private' });
  for (const who of [author, reader]) await service.setMember(owner, target, who.user.login, 'read');
  await service.setMember(owner, target, reviewer.user.login, 'write');
  const fork = await native(author, target, '/forks', { name: 'native-publication-source' }); let source = await adapter.repo(author, fork.id);
  await until('source fork', async () => { source = await adapter.repo(author, fork.id); return !source.empty; });
  await service.setMember(author, source, reviewer.user.login, 'write'); await service.setMember(author, source, reader.user.login, 'read');
  await native(author, source, '/contents/race.txt', { branch: 'main', message: 'Initial race content', content: Buffer.from('first\r\nsecond\r\nlast-no-newline').toString('base64') });
  const pull = await native(author, target, '/pulls', { title: 'Synthetic independent publishers', base: 'main', head: `${source.owner}:main` });
  await until('initial PR', async () => (await native(reviewer, target, `/pulls/${pull.number}`)).mergeable === true);
  const hidden = await native(reviewer, target, `/pulls/${pull.number}/reviews`, { event: 'PENDING', commit_id: pull.head.sha, body: 'PRIVATE-PUBLICATION-DRAFT', comments: [{ path: 'race.txt', new_position: 1, old_position: 0, body: 'PRIVATE-PUBLICATION-LINE' }] });
  const oldFile = await native(author, source, '/contents/race.txt?ref=main');
  const advanced = await native(author, source, '/contents/race.txt', { branch: 'main', sha: oldFile.sha, message: 'Make prior draft historical', content: Buffer.from('current\r\nsecond\r\nlast-no-newline').toString('base64') }, 'PUT');
  const sql = <T>(fn: (db: DatabaseSync) => T) => { const db = new DatabaseSync(path.join(work, 'data/gitea.db'), { readOnly: true }); try { return fn(db); } finally { db.close(); } };
  const hiddenRows = () => sql(db => ({ review: db.prepare('SELECT * FROM review WHERE id=?').get(hidden.id), comments: db.prepare('SELECT * FROM comment WHERE review_id=? ORDER BY id').all(hidden.id) }));
  await until('historical draft and current PR head', async () => Boolean((hiddenRows().review as any).stale) && (await native(reviewer, target, `/pulls/${pull.number}`)).head.sha === advanced.commit.sha);
  const hiddenBefore = hiddenRows(); assert.ok(hiddenBefore.comments.length >= 2); evidence.hiddenBeforeSha256 = hash(hiddenBefore);
  const route = `/api/portal/v1/repos/${target.id}/pulls/${pull.number}/review-threads`;
  const get = async (who: Identity, suffix: string) => { const r = await sessions.get(who.user.id)!.page.request.get(adapter.config.portalOrigin + route + suffix); assert.equal(r.status(), 200, (await r.text()).slice(0, 300)); return r.json(); };
  const post = async (who: Identity, suffix: string, input: unknown) => {
    const s = sessions.get(who.user.id)!, r = await s.page.request.post(adapter.config.portalOrigin + route + suffix, { headers: s.headers, data: input, timeout: 90000 });
    return { status: r.status(), data: await r.json() };
  };
  const preview = async (who: Identity, suffix: string, input: unknown) => { const r = await post(who, suffix + '/preview', input); assert.equal(r.status, 200, JSON.stringify(r.data)); return { input, expectedPreview: r.data.revision, confirm: true, nonAtomic: true }; };
  const submit = async (who: Identity, suffix: string, input: unknown, status: number) => { const r = await post(who, suffix, await preview(who, suffix, input)); assert.equal(r.status, status, JSON.stringify(r.data)); return r.data; };
  const bind = (s: ReviewThreadSnapshot) => ({ selection: s.thread.selection, expected_revision: s.thread.revision, review_id: s.thread.review_id, comment_id: s.comments[0].id, content_version: s.comments[0].content_version, commit_id: s.thread.commit_id, blob_id: s.thread.blob_id, start_line: s.thread.start_line, end_line: s.thread.end_line });
  const create = async (replacements: string[]) => {
    const current: NativeReviewContext = await get(reviewer, '/context');
    assert.equal(current.selection.pull_request_id, pull.id); evidence.portalOnlyBootstrap = true;
    const created = await submit(reviewer, '', { selection: current.selection, event: 'COMMENT', body: 'Explicit independent roots', commit_id: current.commit_id, base_commit_id: current.base_commit_id, threads: replacements.map(() => ({ path: 'race.txt', side: 'new', start_line: 1, end_line: 1, body: 'Explicit source range' })) }, 201);
    const result = [];
    for (const [i, thread] of created.threads.entries()) {
      const initial = await get(reviewer, `/${thread.id}`), made = await submit(reviewer, `/${thread.id}/suggestions`, { binding: bind(initial), replacement: replacements[i] }, 201);
      const snap = await get(reviewer, `/${thread.id}`), suffix = `/${thread.id}/suggestions/${made.id}/apply`, body = await preview(reviewer, suffix, { binding: bind(snap) });
      result.push({ thread: snap.thread, suggestion: made, suffix, body, replacement: replacements[i] });
    }
    return { current, contenders: result };
  };
  const bare = path.resolve(work, 'repositories', source.owner.toLowerCase(), source.name.toLowerCase() + '.git'), hook = path.join(bare, 'hooks/pre-receive.d/zz-publication-test');
  assert.ok(bare.startsWith(path.resolve(work, 'repositories') + path.sep)); assert.equal(existsSync(hook), false);
  const delegates = ['pre-receive', 'pre-receive.d/gitea', 'update', 'update.d/gitea', 'post-receive', 'post-receive.d/gitea'];
  const nativeHooks = () => delegates.map(p => ({ path: p, sha256: createHash('sha256').update(readFileSync(path.join(bare, 'hooks', p))).digest('hex') }));
  const hooksBefore = nativeHooks(); evidence.nativeHooks = hooksBefore;
  const gateRoot = path.join(work, 'publication-gates'); mkdirSync(gateRoot);
  try {
    for (let round = 1; round <= 3; round++) {
      const { current, contenders } = await create([`winner-a-${round}\r\n`, `winner-b-${round}\r\n`]), gate = path.join(gateRoot, String(round)); mkdirSync(gate);
      const shellGate = gate.replaceAll('\\', '/').replace(/^([A-Za-z]):/, (_, drive: string) => '/' + drive.toLowerCase()).replaceAll("'", "'\\''");
      writeFileSync(hook, `#!/bin/sh\nIFS=' ' read -r old new ref\nprintf '%s %s %s\\n' "$old" "$new" "$ref" > '${shellGate}/arrived-'"$new"\nn=0\nwhile [ ! -f '${shellGate}/release' ]; do\n  n=$((n+1))\n  [ "$n" -le 1200 ] || exit 1\n  sleep 0.05\ndone\n`, { mode: 0o755 });
      const before = requests.filter(r => r.method === 'POST' && r.path.endsWith('/apply')).length;
      const jobs = contenders.map(c => post(reviewer, c.suffix, c.body));
      const settled = Promise.allSettled(jobs);
      try {
        await until('both full HTTP publishers in native receive hooks', async () => readdirSync(gate).filter(p => p.startsWith('arrived-')).length === 2);
        const arrivals = readdirSync(gate).filter(p => p.startsWith('arrived-')).map(p => readFileSync(path.join(gate, p), 'utf8').trim().split(' '));
        assert.equal(new Set(arrivals.map(a => a[1])).size, 2); assert.ok(arrivals.every(a => a[0] === current.commit_id && a[2] === 'refs/heads/main'));
        const pending = sql(db => db.prepare('SELECT thread_id, old_head, new_head, state FROM review_suggestion_intent WHERE suggestion_id IN (?,?) ORDER BY thread_id').all(...contenders.map(c => c.suggestion.id))) as any[];
        assert.equal(pending.length, 2); assert.ok(pending.every(p => p.state === 'PUBLISHING' && p.old_head === current.commit_id));
        assert.deepEqual(pending.map(p => p.new_head).sort(), arrivals.map(a => a[1]).sort());
        assert.equal((await native(author, source, '/branches/main')).commit.id, current.commit_id);
      } finally { writeFileSync(path.join(gate, 'release'), 'explicit test release\n'); }
      const results = await settled; const responses = results.map(r => { assert.equal(r.status, 'fulfilled'); return (r as PromiseFulfilledResult<Awaited<ReturnType<typeof post>>>).value; });
      assert.deepEqual(responses.map(r => r.status).sort(), [200, 503]); assert.equal(responses.find(r => r.status === 503)!.data.outcome, 'UNKNOWN');
      assert.equal(requests.filter(r => r.method === 'POST' && r.path.endsWith('/apply')).length, before + 2);
      const head = (await native(author, source, '/branches/main')).commit.id;
      const found = await Promise.all(contenders.map(c => get(reader, `/${c.thread.id}/suggestions/${c.suggestion.id}`)));
      assert.deepEqual(found.map(s => s.intent.state).sort(), ['APPLIED', 'REJECTED']);
      const winner = found.findIndex(s => s.intent.state === 'APPLIED'); assert.equal(head, found[winner].intent.new_head); assert.equal(responses[winner].status, 200);
      const commit = await native(author, source, `/git/commits/${head}`); assert.deepEqual(commit.parents.map((p: any) => p.sha), [current.commit_id]);
      const content = await native(author, source, `/contents/race.txt?ref=${head}`); assert.equal(Buffer.from(content.content, 'base64').toString('utf8'), contenders[winner].replacement + 'second\r\nlast-no-newline');
      for (const c of contenders) {
        const snap = await get(reader, `/${c.thread.id}`); assert.equal(snap.thread.commit_id, c.thread.commit_id); assert.equal(snap.thread.blob_id, c.thread.blob_id); assert.equal(snap.thread.outdated, true); assert.equal(snap.thread.revision, c.thread.revision + 2);
        assert.equal(sql(db => (db.prepare('SELECT active_intent_id FROM review_thread WHERE id=?').get(c.thread.id) as any).active_intent_id), 0);
      }
      assert.deepEqual(hiddenRows(), hiddenBefore); assert.deepEqual(nativeHooks(), hooksBefore);
      rounds.push({ round, oldHead: current.commit_id, head, threads: contenders.map(c => c.thread.id), states: found.map(s => s.intent.state), nativePosts: 2, portalStatuses: responses.map(r => r.status), bothNativeHooksObserved: true, bothDurableIntentsObserved: true, hiddenUnchanged: true });
      checks.push(`independent full HTTP contention round ${round}: exactly one publication, one explicit rejection`); save(); console.log('PASS native publication: ' + checks.at(-1));
      await until('updated PR head', async () => (await native(reviewer, target, `/pulls/${pull.number}`)).head.sha === head);
    }
    unlinkSync(hook);
    const { current, contenders: [c] } = await create(['lost-response\r\n']);
    const before = requests.filter(r => r.method === 'POST' && r.path.endsWith('/apply')).length;
    options.loseNextResponse(); const unknown = await post(reviewer, c.suffix, c.body); assert.equal(unknown.status, 503); assert.equal(unknown.data.outcome, 'UNKNOWN');
    const dispatched = requests.filter(r => r.method === 'POST' && r.path.endsWith('/apply')); assert.equal(dispatched.length, before + 1); assert.equal(dispatched.at(-1)!.status, 200);
    const found = await get(reader, `/${c.thread.id}/suggestions/${c.suggestion.id}`); assert.equal(found.intent.state, 'APPLIED');
    const head = (await native(author, source, '/branches/main')).commit.id; assert.equal(head, found.intent.new_head); assert.equal(found.intent.old_head, current.commit_id);
    const intentBefore = sql(db => db.prepare('SELECT * FROM review_suggestion_intent WHERE id=?').get(found.intent.id));
    const receipt = await submit(reader, `/${c.thread.id}/suggestion-intents/${found.intent.id}/recover`, {}, 200); assert.deepEqual(receipt, found.intent);
    assert.deepEqual(sql(db => db.prepare('SELECT * FROM review_suggestion_intent WHERE id=?').get(found.intent.id)), intentBefore);
    assert.equal((await native(author, source, '/branches/main')).commit.id, head); assert.equal(requests.filter(r => r.method === 'POST' && r.path.endsWith('/apply')).length, before + 1);
    assert.deepEqual(hiddenRows(), hiddenBefore); assert.deepEqual(nativeHooks(), hooksBefore); evidence.hiddenAfterSha256 = hash(hiddenRows());
    evidence.lostNative200 = true; evidence.lostResponseIntent = found.intent; evidence.testHookRemoved = true;
    checks.push('actual native200 apply response lost: portal UNKNOWN, read discovery and explicit reader recovery without replay'); console.log('PASS native publication: ' + checks.at(-1)); completed = true;
    return `Independent-thread real OAuth HTTP publication: ${checks.length} groups (three contention rounds and actual native200 response loss)`;
  } finally {
    for (const entry of readdirSync(gateRoot)) { const release = path.join(gateRoot, entry, 'release'); if (!existsSync(release)) writeFileSync(release, 'cleanup release\n'); }
    if (existsSync(hook)) unlinkSync(hook); save();
  }
}
