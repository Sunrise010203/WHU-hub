// Fresh disposable native fixtures only. No portal feature is enabled by this probe.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyForkDiffCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, work: string) {
  const checks: string[] = [], observations: string[] = [], snapshots: Record<string, number | string> = {};
  let decision = 'NO_GO';
  const send = async <T>(root: string, suffix: string, actor: Identity, body?: unknown) => (await adapter.request<T>(root + suffix, actor, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).data;
  const rootOf = (repo: { owner: string; name: string }) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log(`PASS B fixed Fork Diff: ${name}`); };
  const encode = (text: string | Buffer) => Buffer.from(text).toString('base64');
  try {
    const version = await send<{ version: string }>('', '/api/v1/version', owner); snapshots.version = version.version;
    await step('current schema declares fixed-SHA raw comparisons and both dot modes', async () => {
      const schema = await send<any>('', '/swagger.v1.json', owner), params = schema.paths['/repos/{owner}/{repo}/compare/{basehead}'].get.parameters;
      assert.ok(params.some((p: any) => p.name === 'output' && p.enum.includes('diff')));
      assert.match(params.find((p: any) => p.name === 'basehead').description, /SHA/);
    });
    const repo = await service.create(owner, { name: 'isolated-fixed-diff-native', description: 'Disposable fixed Diff capability', visibility: 'private' }), root = rootOf(repo);
    snapshots.repoId = repo.id;
    const seed = await send<{ commit: { sha: string } }>(root, '/contents', owner, { branch: 'main', message: 'Seed fixed Diff', files: [
      { operation: 'create', path: 'edit.txt', content: encode('old editable line\n') }, { operation: 'create', path: 'delete.txt', content: encode('old delete line\n') }
    ] });
    const baseline = seed.commit.sha;
    await service.setMember(owner, repo, contributor.user.login, 'read');
    const accepted = await send<{ id: number }>(root, '/forks', contributor, { name: 'isolated-fixed-diff-native-source' });
    const fork = await adapter.repo(contributor, accepted.id), source = rootOf(fork); snapshots.forkId = fork.id;
    for (let i = 0; i < 40; i++) { const r = await send<{ commit: { id: string } }>(source, '/branches/main', contributor); if (r.commit.id === baseline) break; await new Promise(resolve => setTimeout(resolve, 250)); }
    const edit = await send<{ sha: string }>(source, `/contents/edit.txt?ref=${baseline}`, contributor), remove = await send<{ sha: string }>(source, `/contents/delete.txt?ref=${baseline}`, contributor);
    const change = await send<{ commit: { sha: string } }>(source, '/contents', contributor, { branch: 'main', message: 'Contribution fixtures', files: [
      { operation: 'update', path: 'edit.txt', sha: edit.sha, content: encode('contributor changed line\n') }, { operation: 'delete', path: 'delete.txt', sha: remove.sha },
      { operation: 'create', path: 'docs/贡献 说明.md', content: encode('unicode contribution sentinel\n') },
      { operation: 'create', path: 'image.bin', content: encode(Buffer.from([0, 1, 2, 0, 255])) }
    ] });
    const advanced = await send<{ commit: { sha: string } }>(root, '/contents/upstream-only.txt', owner, { branch: 'main', message: 'Independent upstream advance', content: encode('upstream-only sentinel\n') });
    const base = advanced.commit.sha, head = change.commit.sha; snapshots.baseSha = base; snapshots.headSha = head;
    const pull = await send<any>(root, '/pulls', contributor, { title: 'Fixed Diff capability', base: 'main', head: `${fork.owner}:main`, allow_maintainer_edit: false });
    assert.equal(pull.head.repo.id, fork.id); assert.equal(pull.head.sha, head); assert.equal(pull.base.sha, base);
    const compare = async (a: string, b: string, dots = '...') => {
      const r = await adapter.request<string>(`${root}/compare/${a}${dots}${b}?output=diff`, contributor, {}, 'text');
      assert.equal(r.status, 200); assert.match(r.headers.get('content-type') || '', /^text\/plain/i); return r.data;
    };
    let fixed = '';
    await step('full-SHA three-dot diff excludes upstream-only changes while two-dot includes them', async () => {
      fixed = await compare(base, head); const two = await compare(base, head, '..');
      assert.match(fixed, /contributor changed line/); assert.match(fixed, /unicode contribution sentinel/); assert.match(fixed, /deleted file mode/);
      assert.ok(!fixed.includes('upstream-only')); assert.match(two, /upstream-only/);
    });
    await step('binary changes are markers, not applicable binary payloads or file contents', async () => {
      assert.match(fixed, /Binary files .*image\.bin.*differ/); assert.ok(!fixed.includes('GIT binary patch'));
    });
    await step('moving both branches does not change the original fixed comparison bytes', async () => {
      await send(root, '/contents/later-upstream.txt', owner, { branch: 'main', message: 'Advance after compare', content: encode('later upstream\n') });
      await send(source, '/contents/later-source.txt', contributor, { branch: 'main', message: 'Advance after compare', content: encode('later source\n') });
      assert.equal(await compare(base, head), fixed); snapshots.fixedDiffSha256 = createHash('sha256').update(fixed).digest('hex');
    });
    await step('raw comparison retains all files and a tail sentinel beyond normal display limits', async () => {
      const files = Array.from({ length: 1005 }, (_, i) => ({ operation: 'create', path: `many/f${String(i).padStart(4, '0')}.txt`, content: encode(`file sentinel ${i}\n`) }));
      files.push({ operation: 'create', path: 'zz-long.txt', content: encode(Array.from({ length: 21050 }, (_, i) => `line ${i}`).join('\n') + '\nFINAL-LINE-SENTINEL\n') });
      // Bound each setup write; a thousand-file single write exceeds the normal 10s adapter timeout on Windows.
      let large = { commit: { sha: '' } };
      for (let offset = 0; offset < files.length; offset += 40) {
        // Fixture preparation only: longer setup budget, never a product adapter timeout change or a retry.
        const response = await fetch(adapter.config.giteaUrl + source + '/contents', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(60_000), headers: { Authorization: `Bearer ${contributor.accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ branch: 'main', message: 'Raw completeness fixture batch', files: files.slice(offset, offset + 40) }) });
        assert.equal(response.status, 201, 'disposable completeness fixture batch must be created once'); large = await response.json();
        snapshots.largeSeedCompletedFiles = Math.min(offset + 40, files.length);
      }
      const latest = await send<any>(root, `/pulls/${pull.number}`, contributor); assert.equal(latest.head.sha, large.commit.sha);
      const text = await compare(base, large.commit.sha);
      assert.equal((text.match(/^diff --git /gm) || []).length, 1011); // 4 initial changes, later-source, 1006 large files.
      for (let i = 0; i < 1005; i++) assert.ok(text.includes(`+file sentinel ${i}\n`));
      assert.ok(text.includes('+FINAL-LINE-SENTINEL\n')); snapshots.rawDiffBytes = Buffer.byteLength(text); snapshots.rawDiffLines = text.split('\n').length;
      observations.push('Raw compare exceeds 1000 files and 20000 lines without losing the tested tail. Portal still rejects over 1MiB/20000 lines. This is not an all-version capacity guarantee.');
    });
    await step('revocation denies the next fixed comparison under the contributor identity', async () => {
      await service.setMember(owner, repo, contributor.user.login, null);
      await assert.rejects(compare(base, head), (error: any) => error.status === 404);
      assert.equal((await adapter.repo(contributor, fork.id)).id, fork.id);
    });
    decision = 'GO';
    return `B fixed Fork Diff: ${checks.length} native capability checks (full-SHA three-dot semantics, binary markers, immutable bytes, completeness and revocation)`;
  } finally {
    writeFileSync(path.join(work, 'b-fork-diff-capabilities.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, decision, checks, snapshots, observations, modelOrRunnerUsed: false, scope: 'Fresh native fixture only; NOT portal/OAuth acceptance' }, null, 2));
  }
}
