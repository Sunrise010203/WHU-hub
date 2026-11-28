import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueBatchFixture } from './verify-issue-batch-gate';
import { withBareGit } from '../server/git-process';

export async function verifyWikiHistoryRestorePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const fixture = await prepareIssueBatchFixture(adapter, service, owner, writer);
  const f = { ...fixture, send: async (...args: Parameters<typeof fixture.send>) => {
    try { return await fixture.send(...args); } catch (e) { throw new Error(`Fixture native request failed: ${args[1] || 'GET'} ${args[0]}`, { cause: e }); }
  } }, origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', pages = '/repos/' + f.repo.id + '/wiki/pages';
  const checks: string[] = [], errors: string[] = [], requests: any[] = [], accepted: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'setup';
  const input = (title: string, body: string) => ({ title, content_base64: Buffer.from(body).toString('base64'), message: 'Synthetic Wiki history fixture' });
  const originals = new Map<string, any>(); for (const title of ['Home', 'Guide', '日本語 ガイド']) originals.set(title.replaceAll(' ', '-'), await f.send('/wiki/new', 'POST', input(title, 'FIRST-' + title + '\r\n中文\r\n'), 201));
  const second = await f.send('/wiki/page/Home', 'PATCH', input('Home', 'SECOND-Home\r\n中文\r\n')); await f.send('/wiki/page/' + encodeURIComponent('日本語-ガイド'), 'PATCH', input('日本語 ガイド', 'SECOND-JAPANESE\r\n'));
  await service.setMember(owner, f.repo, reader.user.login, 'read');
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Wiki historical body and restore acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const auditFile = path.join(work, 'wiki-restore-security.sqlite'), gitDir = path.join(work, 'repositories', f.repo.owner, f.repo.name + '.wiki.git');
  const inspect = (...args: string[]) => execFileSync('git', ['--git-dir', gitDir, ...args], { windowsHide: true });
  const head = () => inspect('rev-parse', 'HEAD').toString().trim();
  const startedId = () => { const db = new DatabaseSync(auditFile, { readOnly: true }); try { return Number(db.prepare("SELECT COALESCE(max(id),0) n FROM security_audit WHERE event='wiki.restore.started'").get()!.n); } finally { db.close(); } };
  let filters = 0, revokeAtFilter = 0, mutateAfterStarted = false, startedFloor = 0, revokeAfterApply = false, applyBase = '', histories = 0, historyMutationAt = 0; let mutateHistory: undefined | (() => Promise<void>);
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_WIKI_ENABLED: 'true', WEB_WIKI_WRITE_ENABLED: 'true', WEB_WIKI_HISTORY_ENABLED: 'true', WEB_WIKI_UNICODE_READ_ENABLED: 'true', WEB_WIKI_UNICODE_WRITE_ENABLED: 'true', WEB_WIKI_HISTORY_BODY_ENABLED: 'true', WEB_WIKI_HISTORY_RESTORE_ENABLED: 'true', SECURITY_DB_PATH: auditFile, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite'), AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin); const r = await fetch(url, init);
    if (u.pathname.startsWith('/api/')) { assert.equal(method, 'GET'); requests.push({ method, path: u.pathname, status: r.status }); }
    if (u.pathname.endsWith('.wiki.git/info/refs')) { filters++; if (filters === revokeAtFilter) { revokeAtFilter = 0; await service.setMember(owner, f.repo, writer.user.login, null); evidence.actualPrepushRevocation = true; } }
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && mutateAfterStarted && startedId() > startedFloor) { mutateAfterStarted = false; await f.send('/wiki/page/Guide', 'PATCH', input('Guide', 'CONCURRENT-REST-AFTER-LAST-PROOF')); evidence.actualConcurrentRestAfterStarted = true; }
    if (u.pathname === f.root + '/wiki/page/Home' && revokeAfterApply && r.status === 200) { const data = await r.clone().json(); if (data.last_commit.sha !== applyBase) { revokeAfterApply = false; await service.setMember(owner, f.repo, writer.user.login, null); evidence.actualPostpushRevocation = true; } }
    if (u.pathname === f.root + '/wiki/revisions/Home' && ++histories === historyMutationAt && mutateHistory) { const run = mutateHistory; mutateHistory = undefined; historyMutationAt = 0; await run(); }
    return r;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); await page.waitForLoadState('networkidle'); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const route = (name: string, sha?: string) => pages + '/' + encodeURIComponent(name) + '/history/' + (sha ?? 'restore');
  const call = async (s: Session, method: 'GET' | 'POST', target: string, body?: any, status = 200) => { const r = await s.page.request.fetch(api + target, { method, headers: s.headers, ...(body === undefined ? {} : { data: body }), timeout: 180000 }); assert.equal(r.status(), status, await r.text()); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const read = (s: Session, name = 'Home', sha = originals.get(name).last_commit.sha) => call(s, 'GET', route(name, sha));
  const payload = (proof: any) => ({ commitSha: proof.commitSha, expectedRevision: proof.revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true });
  const restore = async (s: Session, name: string, sha: string) => { const proof = await read(s, name, sha), before = head(), r = await call(s, 'POST', route(name), payload(proof)); assert.equal(r.baseSha, before); assert.equal(head(), r.commitSha); assert.equal(inspect('rev-list', '--parents', '-n', '1', r.commitSha).toString().trim(), `${r.commitSha} ${before}`); assert.equal(inspect('diff-tree', '--no-commit-id', '--name-only', '-r', '-z', before, r.commitSha).toString(), encodeURIComponent(name) + '.md\0'); accepted.push(r); return r; };
  const errorOnly = (r: any) => { assert.deepEqual(Object.keys(r), ['error']); assert.doesNotMatch(JSON.stringify(r), /FIRST|SECOND|PRIVATE|wikiHeadSha|currentCommitSha|revision|"body"/); };
  const step = async (label: string, run: () => Promise<void>) => { phase = label; console.log('START Wiki history restore OAuth: ' + label); await run(); checks.push(label); console.log('PASS Wiki history restore OAuth: ' + label); };
  const stableIssue = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, labels: r.labels, assignees: r.assignees.map((u: any) => u.id), milestone: r.milestone, ref: r.ref, is_locked: r.is_locked, assets: r.assets });
  const stablePull = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, head: [r.head.repo.id, r.head.ref, r.head.sha], base: [r.base.repo.id, r.base.ref, r.base.sha], merged: r.merged });
  const normalRefs = await f.send('/git/refs'), issues = await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), pull = stablePull(await f.send('/pulls/' + f.pull.number));
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(writer), c = await login(reader);
    await step('actual four-scope reader obtains exact selected old ASCII and percent-encoded Unicode bytes but cannot restore or use foreign page SHA', async () => {
      const before = head(); assert.equal((await adapter.repo(reader, f.repo.id)).permissions.write, false);
      for (const name of ['Home', '日本語-ガイド']) { const proof = await read(c, name); assert.equal(proof.body, Buffer.from(originals.get(name).content_base64, 'base64').toString()); assert.equal(proof.commitSha, originals.get(name).last_commit.sha); assert.doesNotMatch(JSON.stringify(proof), /email|author|commiter|\.wiki\.git|refs\/heads/); await call(c, 'POST', route(name), payload(proof), 403); }
      await call(c, 'GET', route('Home', originals.get('Guide').last_commit.sha), undefined, 404); assert.equal(head(), before); evidence.realFixedBodyRead = true;
    });
    await step('nonadmin OAuth writer restores ASCII CRLF and Unicode spaced-title body as a single normal child while every unrelated file stays intact', async () => {
      assert.equal((await adapter.repo(writer, f.repo.id)).permissions.admin, false); const guide = await f.send('/wiki/page/Guide');
      await restore(b, 'Home', originals.get('Home').last_commit.sha); await restore(b, '日本語-ガイド', originals.get('日本語-ガイド').last_commit.sha);
      const jp = await f.send('/wiki/page/' + encodeURIComponent('日本語-ガイド')); assert.equal(jp.title, '日本語 ガイド'); assert.equal(jp.content_base64, originals.get('日本語-ガイド').content_base64); assert.deepEqual(await f.send('/wiki/page/Guide'), guide);
      const h = await call(b, 'GET', pages + '/Home/history'); assert.ok(h.commits.some((r: any) => r.sha === second.last_commit.sha)); assert.ok(h.commits.some((r: any) => r.sha === originals.get('Home').last_commit.sha)); evidence.realNormalChildAndPreservedHistory = true;
    });
    await step('explicit second historical version restores again without resetting or erasing prior restores; same body refuses and actor-bound/stale proofs cannot be reused', async () => {
      const oldProof = await read(b), currentProof = await read(b, 'Home', accepted[0].commitSha), before = head(); await call(b, 'POST', route('Home'), payload(currentProof), 422); await call(a, 'POST', route('Home'), payload(oldProof), 409); assert.equal(head(), before);
      await restore(b, 'Home', second.last_commit.sha); const restored = accepted.at(-1)!; await call(b, 'POST', route('Home'), payload(oldProof), 409); assert.equal(head(), restored.commitSha); evidence.repeatedRestoreAndBoundProof = true;
    });
    await step('real native REST change after started audit and final Git proof triggers exact-old-Wiki-head lease409 with no overwrite or compensation', async () => {
      const proof = await read(b), home = await f.send('/wiki/page/Home'); startedFloor = startedId(); mutateAfterStarted = true;
      errorOnly(await call(b, 'POST', route('Home'), payload(proof), 409)); assert.equal(mutateAfterStarted, false); assert.equal((await f.send('/wiki/page/Home')).last_commit.sha, home.last_commit.sha); assert.equal(Buffer.from((await f.send('/wiki/page/Guide')).content_base64, 'base64').toString(), 'CONCURRENT-REST-AFTER-LAST-PROOF');
      evidence.actualRestRaceRefused = true;
    });
    await step('actual simultaneous two different historical selections on one Wiki head have one normal child and one409', async () => {
      await f.send('/wiki/page/Home', 'PATCH', input('Home', 'THIRD-CURRENT'));
      const plans = await Promise.all([originals.get('Home').last_commit.sha, second.last_commit.sha].map(sha => read(b, 'Home', sha))), before = head();
      const rs = await Promise.all(plans.map(p => b.page.request.post(api + route('Home'), { headers: b.headers, data: payload(p), timeout: 180000 }))); const statuses = rs.map(r => r.status()); assert.deepEqual([...statuses].sort(), [200, 409], JSON.stringify(await Promise.all(rs.map(r => r.text()))));
      const won = await rs.find(r => r.status() === 200)!.json(); accepted.push(won); assert.equal(inspect('rev-list', '--parents', '-n', '1', won.commitSha).toString().trim(), `${won.commitSha} ${before}`); assert.equal(head(), won.commitSha); evidence.concurrentRestore = { statuses, before, winner: won.commitSha };
    });
    await step('loaded immutable historical body is discarded when unrelated current Wiki changes or private native reader revocation happens during final verification', async () => {
      histories = 0; historyMutationAt = 8; mutateHistory = async () => { await f.send('/wiki/page/Guide', 'PATCH', input('Guide', 'CONCURRENT-LOADED-HISTORY')); };
      errorOnly(await call(c, 'GET', route('Home', originals.get('Home').last_commit.sha), undefined, 409)); assert.equal(mutateHistory, undefined);
      histories = 0; historyMutationAt = 8; mutateHistory = async () => { await service.setMember(owner, f.repo, reader.user.login, null); };
      errorOnly(await call(c, 'GET', route('Home', originals.get('Home').last_commit.sha), undefined, 404)); assert.equal(mutateHistory, undefined); await service.setMember(owner, f.repo, reader.user.login, 'read'); evidence.realLoadedBodyDiscard = true;
    });
    await step('actual prepush revoke prevents write; actual applied Git restore followed by private native revocation is503 unknown and owner independently verifies one child', async () => {
      await f.send('/wiki/page/Home', 'PATCH', input('Home', 'BEFORE-REVOKE')); const proof = await read(b), before = head(); filters = 0; revokeAtFilter = 3;
      errorOnly(await call(b, 'POST', route('Home'), payload(proof), 404)); assert.equal(revokeAtFilter, 0); assert.equal(head(), before); await service.setMember(owner, f.repo, writer.user.login, 'write');
      const next = await read(b); applyBase = (await f.send('/wiki/page/Home')).last_commit.sha; revokeAfterApply = true; const unknown = await call(b, 'POST', route('Home'), payload(next), 503); errorOnly(unknown); assert.equal(unknown.error.code, 'WIKI_RESTORE_UNCERTAIN'); assert.equal(revokeAfterApply, false);
      const after = head(), native = await f.send('/wiki/page/Home'); assert.notEqual(after, before); assert.equal(native.last_commit.sha, after); assert.equal(native.content_base64, originals.get('Home').content_base64); assert.equal(inspect('rev-list', '--parents', '-n', '1', after).toString().trim(), `${after} ${before}`); await call(b, 'GET', route('Home', originals.get('Home').last_commit.sha), undefined, 404); await service.setMember(owner, f.repo, writer.user.login, 'write'); evidence.appliedUnknown = { before, after };
    });
    await step('exact32768-byte historical body restores through real GitHTTP and preserves native data without truncating or rewriting line endings', async () => {
      const body = 'x'.repeat(32760) + '\r\nEND\r\n!', large = await f.send('/wiki/new', 'POST', input('Large', body), 201); assert.equal(Buffer.byteLength(body), 32768); await f.send('/wiki/page/Large', 'PATCH', input('Large', 'SHORT'));
      assert.equal((await read(c, 'Large', large.last_commit.sha)).body, body); await restore(b, 'Large', large.last_commit.sha); assert.equal((await f.send('/wiki/page/Large')).content_base64, large.content_base64); evidence.realBodyBudgetBoundary = true;
    });
    await step('owner-only fixture Git setup creates empty historical body; nonadmin product restore retains exact empty bytes', async () => {
      const ref = inspect('symbolic-ref', 'HEAD').toString().trim(), remote = `${adapter.config.giteaUrl}/${f.repo.owner}/${f.repo.name}.wiki.git`; let emptySha = '';
      // These two owner PAT pushes only construct fixtures. Product calls below use real writer OAuth.
      await withBareGit({ origin: adapter.config.giteaUrl, token: owner.accessToken! }, async git => {
        const run = async (args: string[], input?: Buffer) => { const r = await git.run(args, input); assert.equal(r.code, 0); return r.out.toString().trim(); };
        let base = head(); await run(['fetch', '--quiet', '--no-tags', '--depth=1', '--filter=blob:none', remote, ref]); await run(['read-tree', base]);
        const empty = await run(['hash-object', '-w', '--stdin'], Buffer.alloc(0));
        await run(['update-index', '-z', '--index-info'], Buffer.from(`100644 ${empty}\tEmpty.md\0`));
        const commit = async (message: string) => { const tree = await run(['write-tree']); const child = await run(['-c', 'user.name=Fixture owner', '-c', 'user.email=fixture@example.invalid', 'commit-tree', tree, '-p', base], Buffer.from(message + '\n')); await run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=${ref}:${base}`, remote, `${child}:${ref}`]); base = child; return child; };
        emptySha = await commit('Synthetic empty historical body'); const current = await run(['hash-object', '-w', '--stdin'], Buffer.from('AFTER-EMPTY')); await run(['update-index', '-z', '--index-info'], Buffer.from(`100644 ${current}\tEmpty.md\0`)); await commit('Synthetic current nonempty body');
      });
      assert.equal((await read(c, 'Empty', emptySha)).body, '');
      await restore(b, 'Empty', emptySha); assert.equal((await f.send('/wiki/page/Empty')).content_base64, ''); evidence.fixtureOnlyOwnerEmptySetup = true; evidence.realEmptyRestore = true;
    });
    await step('strict input CSRF Origin archived Wiki read and disabled Wiki denial HEAD logout; normal Issue PR refs preserved and audit is ID/hash-only', async () => {
      const proof = await read(b), before = head();
      for (const headers of [{ ...b.headers, 'X-CSRF-Token': 'wrong' }, { ...b.headers, Origin: 'http://foreign.invalid' }]) assert.equal((await b.page.request.post(api + route('Home'), { headers, data: payload(proof) })).status(), 403);
      for (const extra of [{ body: 'FORGED' }, { ref: 'main' }, { path: 'Other.md' }, { authorId: owner.user.id }]) await call(b, 'POST', route('Home'), { ...payload(proof), ...extra }, 400);
      await call(c, 'GET', route('Home', originals.get('Home').last_commit.sha) + '?ref=main', undefined, 400); await f.send('', 'PATCH', { archived: true }); await read(c); await call(b, 'POST', route('Home'), payload(proof), 409); await f.send('', 'PATCH', { archived: false }); await f.send('', 'PATCH', { has_wiki: false }); await call(c, 'GET', route('Home', originals.get('Home').last_commit.sha), undefined, 422); await f.send('', 'PATCH', { has_wiki: true }); assert.equal(head(), before);
      const response = await c.page.request.head(api + route('Home', originals.get('Home').last_commit.sha), { timeout: 180000 }); assert.equal(response.status(), 200); assert.equal(await response.text(), ''); await c.page.request.post(origin + '/auth/logout', { headers: c.headers }); await call(c, 'GET', route('Home', originals.get('Home').last_commit.sha), undefined, 401);
      assert.deepEqual(await f.send('/git/refs'), normalRefs); assert.deepEqual(await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), issues); assert.deepEqual(stablePull(await f.send('/pulls/' + f.pull.number)), pull); assert.deepEqual(errors, []);
      const db = new DatabaseSync(auditFile, { readOnly: true }); try { const audit = db.prepare("SELECT event,repo,actor,detail FROM security_audit WHERE event LIKE 'wiki.restore.%' ORDER BY id").all(); assert.equal(audit.filter(r => r.event === 'wiki.restore.completed').length, accepted.length); assert.equal(audit.filter(r => r.event === 'wiki.restore.uncertain').length, 1); for (const row of audit) { assert.equal(row.repo, f.repo.id); const d = JSON.parse(String(row.detail)); assert.deepEqual(Object.keys(d).sort(), ['baseSha', 'commitSha', 'nameHash', 'selectedSha']); assert.doesNotMatch(String(row.detail), /FIRST|SECOND|Home|PRIVATE|accessToken|body|email/); assert.match(d.commitSha, /^[a-f0-9]{40}$/); } evidence.idHashOnlyAudit = audit; } finally { db.close(); }
      evidence.normalRepositoryInvariant = true;
    });
    await step('native Wiki catalog omits executable file; full catalog mismatch refuses both historical reads and restore without a product write', async () => {
      const large = await f.send('/wiki/page/Large'), proof = await read(b, 'Large', large.last_commit.sha), ref = inspect('symbolic-ref', 'HEAD').toString().trim(), remote = `${adapter.config.giteaUrl}/${f.repo.owner}/${f.repo.name}.wiki.git`, before = head();
      // Owner-only synthetic mode fixture, never a product permission bypass.
      await withBareGit({ origin: adapter.config.giteaUrl, token: owner.accessToken! }, async git => {
        const run = async (args: string[], input?: Buffer) => { const r = await git.run(args, input); assert.equal(r.code, 0); return r.out.toString().trim(); };
        await run(['fetch', '--quiet', '--no-tags', '--depth=1', '--filter=blob:none', remote, ref]); await run(['read-tree', before]);
        const blob = await run(['hash-object', '-w', '--stdin'], Buffer.from('MODE-CURRENT')); await run(['update-index', '-z', '--index-info'], Buffer.from(`100755 ${blob}\tLarge.md\0`));
        const tree = await run(['write-tree']), child = await run(['-c', 'user.name=Fixture owner', '-c', 'user.email=fixture@example.invalid', 'commit-tree', tree, '-p', before], Buffer.from('Synthetic executable Wiki file\n'));
        await run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=${ref}:${before}`, remote, `${child}:${ref}`]);
      });
      const afterFixture = head(), catalog = await f.send('/wiki/pages?page=1&limit=50'); assert.ok(!catalog.some((p: any) => p.sub_url === 'Large')); assert.equal((await f.send('/wiki/page/Large')).sub_url, 'Large');
      errorOnly(await call(b, 'GET', route('Large', large.last_commit.sha), undefined, 502)); errorOnly(await call(b, 'POST', route('Large'), payload(proof), 502)); assert.equal(head(), afterFixture);
      evidence.executableNativeCatalogDenied = { detailReadable: true, catalogOmitsTarget: true, noProductWrite: true };
    }); completed = true;
  } finally {
    await browser.close(); await app.close(); writeFileSync(path.join(work, 'wiki-history-restore-portal.json'), JSON.stringify({ completed, phase, checks, evidence, accepted, errors, nativeRestRequests: requests, productNativeRestWrites: [], realOAuth: true, exactScopes: [...OAUTH_SCOPES], realWikiGitHttp: true, mockedResponses: false, seededBusinessRows: false, fixtureLocalGitInspectorReadOnly: true, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Wiki history and restore real OAuth: ${checks.length} groups`;
}
