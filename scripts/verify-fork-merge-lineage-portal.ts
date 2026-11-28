// Real four-scope OAuth against fresh private repositories, never production credentials.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';
import { withBareGit } from '../server/git-process';

export async function verifyForkMergeLineagePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, middleOwner: Identity, leafOwner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string, nativePagesOnly = false) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], evidence: Record<string, any> = {}, requests: Array<{ path: string; method: string; status: number; fields: string[]; payload?: unknown }> = [], pageErrors: string[] = [];
  let phase = 'setup', completed = false, afterMerge: undefined | (() => Promise<void>), afterGraph: undefined | (() => Promise<void>);
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const remote = (r: Repository) => `${adapter.config.giteaUrl}/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}.git`;
  const native = async (r: Repository, suffix: string, who: Identity, data?: unknown, method = data === undefined ? 'GET' : 'POST') => (await adapter.request<any>(root(r) + suffix, who, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
  const head = async (r: Repository, who: Identity, branch = 'main') => (await native(r, '/branches/' + encodeURIComponent(branch), who)).commit.id as string;
  const status = async (r: Repository, who: Identity, suffix = '') => { const r0 = await fetch(adapter.config.giteaUrl + root(r) + suffix, { headers: { Authorization: 'Bearer ' + who.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); await r0.body?.cancel(); return r0.status; };
  const add = (r: Repository, file: string, text: string, who: Identity, branch = 'main') => native(r, '/contents/' + file, who, { branch, message: 'Synthetic merge lineage fixture', content: Buffer.from(text).toString('base64') });
  const branch = (r: Repository, who: Identity, name: string, old: string) => native(r, '/branches', who, { new_branch_name: name, old_ref_name: old });
  const primaryRefs = async (r: Repository, who: Identity) => (await native(r, '/git/refs', who)).filter((x: any) => /^refs\/(heads|tags)\//.test(x.ref)).sort((a: any, b: any) => a.ref.localeCompare(b.ref));
  const upstream = await service.create(owner, { name: 'merge-lineage-root', description: 'Disposable protected ancestor merge', visibility: 'private' });
  for (const who of [middleOwner, leafOwner, writer, reader]) await service.setMember(owner, upstream, who.user.login, who === writer ? 'write' : 'read');
  await withBareGit({ origin: adapter.config.giteaUrl, token: owner.accessToken! }, async git => {
    const run = async (args: string[], bytes?: Buffer) => { const r = await git.run(args, bytes); assert.equal(r.code, 0, r.err.toString()); return r.out.toString().trim(); };
    const old = await head(upstream, owner); await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--filter=blob:limit=65537', remote(upstream), 'refs/heads/main']);
    const chunks: string[] = [];
    for (let i = 1; i <= 1000; i++) { const message = `Synthetic preview history ${i}\n`, body = `history ${i}\n`; chunks.push(`commit refs/heads/fixture-history\ncommitter fixture <fixture@example.invalid> ${1700000000 + i} +0000\ndata ${Buffer.byteLength(message)}\n${message}${i === 1 ? `from ${old}\n` : ''}M 100644 inline history.txt\ndata ${Buffer.byteLength(body)}\n${body}\n`); }
    await run(['fast-import', '--quiet'], Buffer.from(chunks.join(''))); const next = await run(['rev-parse', 'refs/heads/fixture-history']); evidence.completeHistory = Number(await run(['rev-list', '--count', next])); assert.ok(evidence.completeHistory > 1000);
    await run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/main:${old}`, remote(upstream), `${next}:refs/heads/main`]); assert.equal(await head(upstream, owner), next);
  });
  const fork = async (r: Repository, who: Identity, name: string) => { const accepted = await native(r, '/forks', who, { name }); let repo = await adapter.repo(who, accepted.id); for (let i = 0; i < 40 && repo.empty; i++) { await new Promise(resolve => setTimeout(resolve, 250)); repo = await adapter.repo(who, accepted.id); } assert.equal(repo.empty, false); assert.equal(repo.parentId, r.id); return repo; };
  const common = await head(upstream, owner); await branch(upstream, owner, 'baseline', common);
  const middle = await fork(upstream, middleOwner, 'merge-lineage-middle');
  for (const who of [leafOwner, writer, reader]) await service.setMember(middleOwner, middle, who.user.login, who === writer ? 'write' : 'read');
  await add(middle, 'middle.txt', 'PRIVATE-MIDDLE\n', middleOwner);
  const source = await fork(middle, leafOwner, 'merge-lineage-leaf');
  for (const who of [writer, reader]) await service.setMember(leafOwner, source, who.user.login, 'read');
  await add(source, 'leaf.txt', 'PRIVATE-LEAF\n', leafOwner); const selected = await head(source, leafOwner);
  await add(upstream, 'root.txt', 'PRIVATE-ROOT\n', owner);
  const observed: Array<[string, string[]]> = [], sizes: number[] = [], fixed = await head(upstream, owner);
  for (let page = 1; page <= 83; page++) {
    const values = await native(upstream, `/commits?sha=${fixed}&page=${page}&limit=50&stat=false&verification=false&files=false`, reader); assert.ok(Array.isArray(values)); assert.ok(values.length <= 50); sizes.push(values.length);
    for (const value of values) { assert.match(value.sha, /^[a-f0-9]{40}$/); assert.ok(Array.isArray(value.parents)); observed.push([value.sha, value.parents.map((p: any) => { assert.match(p.sha, /^[a-f0-9]{40}$/); return p.sha; })]); }
    if (values.length < 50) break;
  }
  assert.ok(sizes.at(-1)! < 50); assert.equal(observed[0][0], fixed); assert.equal(new Set(observed.map(x => x[0])).size, observed.length);
  await withBareGit({ origin: adapter.config.giteaUrl, token: owner.accessToken! }, async git => {
    const fetched = await git.run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--filter=blob:limit=65537', remote(upstream), 'refs/heads/main']); assert.equal(fetched.code, 0, fetched.err.toString());
    const rev = await git.run(['rev-list', '--parents', fixed]); assert.equal(rev.code, 0, rev.err.toString());
    const expected = rev.out.toString().trim().split('\n').map(line => { const [sha, ...parents] = line.trim().split(' '); return [sha, parents] as [string, string[]]; });
    assert.deepEqual([...observed].sort((a, b) => a[0].localeCompare(b[0])), expected.sort((a, b) => a[0].localeCompare(b[0])));
  });
  evidence.nativePages = { complete: true, fixedHead: fixed, count: observed.length, pageSizes: sizes, independentlyComparedWithGitRevListParents: true };
  writeFileSync(path.join(work, 'fork-preview-pages-native.json'), JSON.stringify(evidence.nativePages, null, 2));
  console.log('OBSERVED native fixed-head commit pages match all Git SHA/parent rows: ' + observed.length);
  if (nativePagesOnly) return 'Fixed-head native commit pages match complete1000-commit Git graph; NOT product OAuth acceptance';
  const cases = new Map<string, { repo: Repository; admin: Identity; pull: any; input: any }>();
  for (const [name, repo, admin] of [['root', upstream, owner], ['middle', middle, middleOwner], ['blocked', upstream, owner], ['unknown', upstream, owner], ['deleted', upstream, owner], ['rewritten', upstream, owner]] as const) {
    await branch(repo, admin, 'merge-' + name, await head(repo, admin)); await branch(source, leafOwner, 'topic-' + name, selected);
    let pull = await native(repo, '/pulls', leafOwner, { title: 'Fictional ' + name + ' contribution', base: 'merge-' + name, head: `${source.owner}:topic-${name}` });
    for (let i = 0; pull.mergeable !== true && i < 40; i++) { await new Promise(resolve => setTimeout(resolve, 250)); pull = await native(repo, '/pulls/' + pull.number, admin); }
    assert.equal(pull.mergeable, true); assert.equal(pull.base.repo.id, repo.id); assert.equal(pull.head.repo.id, source.id);
    cases.set(name, { repo, admin, pull, input: { headRepoId: source.id, baseSha: pull.base.sha, headSha: pull.head.sha, baseBranch: pull.base.ref, headBranch: pull.head.ref, method: 'merge', confirm: true } });
  }
  const blocked = cases.get('blocked')!;
  await native(upstream, '/branch_protections', owner, { rule_name: blocked.input.baseBranch, enable_push: false, enable_force_push: false, required_approvals: 1, block_admin_merge_override: true });
  const protectionBefore = await native(upstream, '/branch_protections/' + blocked.input.baseBranch, owner), initialSourceRefs = await primaryRefs(source, leafOwner);
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Ancestor merge acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_FORK_SYNC_PREVIEW_ENABLED: 'true', WEB_FORK_DIFF_ENABLED: 'true', WEB_FORK_MERGE_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'merge-lineage-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite'), AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET', response = await fetch(url, init);
    if (p.startsWith('/api/')) requests.push({ path: p, method, status: response.status, fields: init?.body ? Object.keys(JSON.parse(String(init.body))).sort() : [], ...(method === 'POST' && p.endsWith('/merge') ? { payload: JSON.parse(String(init?.body)) } : {}) });
    if (afterMerge && p.endsWith('/merge') && method === 'POST' && response.ok) { const run = afterMerge; afterMerge = undefined; await run(); }
    if (afterGraph && p.includes('/git/commits/') && response.ok) { await response.clone().arrayBuffer(); const run = afterGraph; afterGraph = undefined; await run(); }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (label: string, run: () => Promise<void>) => { phase = label; await run(); checks.push(label); console.log('PASS Fork lineage merge OAuth: ' + label); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const login = async (who: Identity) => {
      const page = await (await browser.newContext()).newPage(); page.setDefaultTimeout(25000); page.on('pageerror', e => pageErrors.push(e.message));
      const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
      const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(who.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(who.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
      const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, who.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
    };
    const writerSession = await login(writer), readerSession = await login(reader);
    const preview = async (s = readerSession, base = upstream, baseBranch = 'main', baseSha?: string, sourceBranch = 'main', sourceSha = selected, expected = 200) => { const response = await s.page.request.get(api + `/repos/${base.id}/forks/${source.id}/sync-preview?` + new URLSearchParams({ upstreamBranch: baseBranch, upstream: baseSha ?? await head(base, base.id === upstream.id ? owner : middleOwner, baseBranch), forkBranch: sourceBranch, fork: sourceSha }), { headers: s.headers, timeout: 120000 }); const body = await response.text(); assert.equal(response.status(), expected, body.slice(0, 300)); assert.equal(response.headers()['cache-control'], 'no-store, private'); return JSON.parse(body); };
    const merge = async (name: string, expected = 200, s = writerSession, headers = s.headers, input = cases.get(name)!.input) => { const c = cases.get(name)!, response = await s.page.request.post(api + `/repos/${c.repo.id}/pulls/${c.pull.number}/fork-merge`, { headers, data: input }); const body = await response.text(); assert.equal(response.status(), expected, body.slice(0, 300)); return JSON.parse(body); };
    const writes = () => requests.filter(r => r.method !== 'GET');
    const verifyMerged = async (name: string) => { const c = cases.get(name)!, p = await native(c.repo, '/pulls/' + c.pull.number, c.admin), commit = await native(c.repo, '/git/commits/' + p.merge_commit_sha, c.admin); assert.equal(p.id, c.pull.id); assert.equal(p.merged, true); assert.equal(p.state, 'closed'); assert.equal(p.head.sha, selected); assert.equal(await head(c.repo, c.admin, c.input.baseBranch), p.merge_commit_sha); assert.deepEqual(commit.parents.map((x: any) => x.sha), [c.input.baseSha, selected]); assert.equal(await head(source, leafOwner, c.input.headBranch), selected); evidence[name + 'Merged'] = { id: p.id, mergeCommit: p.merge_commit_sha, parents: commit.parents.map((x: any) => x.sha) }; };
    await step('read-only nonowner proves original and intermediate targets through complete1000-commit REST graphs', async () => {
      for (const repo of [upstream, middle, source]) { const r = await adapter.repo(reader, repo.id); assert.equal(r.permissions.read, true); assert.equal(r.permissions.write, false); assert.equal(r.permissions.admin, false); }
      assert.equal((await preview()).state, 'both-have-unique-commits'); assert.equal((await preview(readerSession, middle)).state, 'fork-ahead');
      assert.equal((await preview(readerSession, upstream, 'baseline', common, 'baseline', common)).state, 'identical'); assert.equal(writes().length, 0);
    });
    await step('read-only and real target downgrade CSRF and stale versions deny merge before native dispatch', async () => {
      const count = writes().length; await merge('root', 403, readerSession); await merge('root', 403, writerSession, { ...writerSession.headers, 'X-CSRF-Token': '' });
      await merge('root', 409, writerSession, writerSession.headers, { ...cases.get('root')!.input, headSha: '0'.repeat(40) });
      await service.setMember(owner, upstream, writer.user.login, 'read'); await merge('root', 403); await service.setMember(owner, upstream, writer.user.login, 'write'); assert.equal(writes().length, count);
    });
    await step('actual intermediate revocation rejects preview and saved original-target merge without dispatch', async () => {
      const count = writes().length; await service.setMember(middleOwner, middle, writer.user.login, null); assert.equal(await status(middle, writer), 404); await merge('root', 404); await service.setMember(middleOwner, middle, writer.user.login, 'write');
      await service.setMember(middleOwner, middle, reader.user.login, null); assert.equal(await status(middle, reader), 404); await preview(readerSession, upstream, 'main', undefined, 'main', selected, 404); await service.setMember(middleOwner, middle, reader.user.login, 'read'); assert.equal(writes().length, count);
    });
    await step('revocation after graph bytes have arrived discards result and starts no unsafe write', async () => {
      afterGraph = async () => { await service.setMember(middleOwner, middle, reader.user.login, null); assert.equal(await status(middle, reader), 404); evidence.actualRevokeAfterGraph = true; };
      await preview(readerSession, upstream, 'main', undefined, 'main', selected, 404); assert.equal(afterGraph, undefined); await service.setMember(middleOwner, middle, reader.user.login, 'read');
    });
    await step('ordinary nonadmin writer merges exact indirect source into original and intermediate targets without deleting source', async () => {
      for (const repo of [upstream, middle]) { const r = await adapter.repo(writer, repo.id); assert.equal(r.permissions.write, true); assert.equal(r.permissions.admin, false); }
      for (const name of ['root', 'middle']) { assert.equal((await merge(name)).merged, true); await verifyMerged(name); }
      assert.deepEqual(await primaryRefs(source, leafOwner), initialSourceRefs);
    });
    await step('native405 protection refusal stays portal unknown; readonly reconciliation and later independent approval permit fresh confirmation', async () => {
      const n = writes().length, result = await merge('blocked', 409); assert.equal(result.error.code, 'FORK_MERGE_UNCERTAIN'); assert.equal(writes().length, n + 1); assert.equal(writes().at(-1)!.status, 405); const current = await native(upstream, '/pulls/' + blocked.pull.number, owner); assert.equal(current.merged, false); assert.equal(current.state, 'open'); assert.equal(await head(upstream, owner, blocked.input.baseBranch), blocked.input.baseSha); evidence.protectionNativeStatus = 405; evidence.protectionReadonlyConfirmedUnmerged = true;
      await native(upstream, `/pulls/${blocked.pull.number}/reviews`, owner, { event: 'APPROVED', body: 'Independent fictional native approval', commit_id: selected });
      const fresh = await native(upstream, '/pulls/' + blocked.pull.number, owner); assert.equal(fresh.id, blocked.pull.id); assert.equal(fresh.head.sha, selected); assert.equal(fresh.base.sha, blocked.input.baseSha);
      assert.equal((await merge('blocked')).merged, true); await verifyMerged('blocked'); assert.deepEqual(await native(upstream, '/branch_protections/' + blocked.input.baseBranch, owner), protectionBefore);
    });
    await step('merge actually applied before intermediate revocation stays unknown without second dispatch or compensation', async () => {
      const n = writes().length; afterMerge = async () => { await service.setMember(middleOwner, middle, writer.user.login, null); assert.equal(await status(middle, writer), 404); evidence.actualRevokeAfterMerge = true; };
      const result = await merge('unknown', 409); assert.equal(result.error.code, 'FORK_MERGE_UNCERTAIN'); assert.equal(afterMerge, undefined); assert.equal(writes().length, n + 1); await verifyMerged('unknown'); await service.setMember(middleOwner, middle, writer.user.login, 'write');
    });
    await step('deleted source and actual exact-lease rewrite reject saved merge versions without restoring source', async () => {
      const deleted = cases.get('deleted')!, rewritten = cases.get('rewritten')!, n = writes().length;
      await native(source, '/branches/' + deleted.input.headBranch, leafOwner, undefined, 'DELETE'); assert.equal(await status(source, leafOwner, '/branches/' + deleted.input.headBranch), 404); const p = await native(upstream, '/pulls/' + deleted.pull.number, owner); assert.equal(p.state, 'open'); assert.match(p.head.ref, /^refs\/pull\//); assert.equal((await merge('deleted', 409)).error.code, 'FORK_MERGE_CONTEXT_CHANGED');
      await withBareGit({ origin: adapter.config.giteaUrl, token: leafOwner.accessToken! }, async git => { const fetched = await git.run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--filter=blob:limit=65537', remote(source), 'refs/heads/main']); assert.equal(fetched.code, 0, fetched.err.toString()); const r = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/${rewritten.input.headBranch}:${selected}`, remote(source), `${common}:refs/heads/${rewritten.input.headBranch}`]); assert.equal(r.code, 0, r.err.toString()); });
      assert.equal(await head(source, leafOwner, rewritten.input.headBranch), common); assert.equal((await merge('rewritten', 409)).error.code, 'FORK_MERGE_CONTEXT_CHANGED'); assert.equal(await head(source, leafOwner, rewritten.input.headBranch), common); assert.equal(writes().length, n);
    });
    await step('native mutation allowlist original scopes and logout remain exact with no review submit or Git publication', async () => {
      assert.equal(writes().length, 5); assert.ok(writes().every(r => r.method === 'POST' && /\/pulls\/\d+\/merge$/.test(r.path) && JSON.stringify(r.fields) === JSON.stringify(['delete_branch_after_merge', 'do', 'force_merge', 'head_commit_id', 'merge_when_checks_succeed'])));
      for (const row of writes()) assert.deepEqual(row.payload, { do: 'merge', head_commit_id: selected, force_merge: false, merge_when_checks_succeed: false, delete_branch_after_merge: false });
      assert.equal(writes().filter(r => r.status === 405).length, 1); assert.equal(writes().filter(r => r.status === 200 || r.status === 204).length, 4); assert.deepEqual(pageErrors, []);
      assert.equal(await head(upstream, owner), fixed); assert.equal(await head(middle, middleOwner), cases.get('middle')!.input.baseSha); assert.equal(await head(source, leafOwner), selected);
      assert.equal((await writerSession.page.request.post(origin + '/auth/logout', { headers: writerSession.headers })).status(), 200); await merge('rewritten', 403);
      const anonymous = await (await writerSession.page.request.get(api + '/me')).json(); assert.equal(anonymous.user, null); await merge('rewritten', 401, writerSession, { ...writerSession.headers, 'X-CSRF-Token': anonymous.csrfToken }); assert.equal(writes().length, 5);
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    try {
      if (completed) {
        const db = new DatabaseSync(path.join(work, 'merge-lineage-security.sqlite'), { readOnly: true });
        try { const rows = db.prepare("SELECT event, actor, detail FROM security_audit WHERE event = 'fork.merged' ORDER BY rowid").all() as Array<{ event: string; actor: string; detail: string }>;
          assert.equal(rows.length, 3); for (const row of rows) { assert.equal(row.actor, String(writer.user.id)); const detail = JSON.parse(row.detail); assert.deepEqual(Object.keys(detail).sort(), ['baseRepoId', 'headRepoId', 'headSha', 'merged', 'number']); assert.equal(detail.headSha, selected); assert.equal(detail.headRepoId, source.id); } evidence.completedMergeAudits = rows.length;
        } finally { db.close(); }
      }
    } catch (error) { completed = false; throw error; } finally { writeFileSync(path.join(work, 'fork-merge-lineage-portal.json'), JSON.stringify({ completed, phase, checks, evidence, requests, pageErrors, realOAuth: true, originalScopes: OAUTH_SCOPES, fullR01_6: false, productReviewWrites: false, baseCas: false, sourceCodeExecuted: false, modelOrRunnerUsed: false }, null, 2)); }
  }
  return `Fork lineage preview/protected merge: ${checks.length} real four-scope OAuth groups; NOT base CAS or full R01.6`;
}
