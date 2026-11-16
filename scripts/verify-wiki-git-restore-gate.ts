// Disposable native prerequisite, not product OAuth or a delivered feature.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { withBareGit } from '../server/git-process';
import { supportsFilteredFetch, classifyLeasePush } from '../server/git-append';

export async function verifyWikiGitRestoreGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, work: string) {
  const evidence: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const repo = await service.create(owner, { name: 'wiki-git-restore-native', description: '', visibility: 'private' });
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`, remote = `${adapter.config.giteaUrl}/${repo.owner}/${repo.name}.wiki.git`;
  const send = async (suffix: string, method = 'GET', body?: any) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const input = (title: string, body: string) => ({ title, content_base64: Buffer.from(body).toString('base64'), message: 'Synthetic Wiki Git restore prerequisite' });
  try {
    await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
    const original = await send('/wiki/new', 'POST', input('Home', 'FIRST\r\n中文\r\n')), selected = original.last_commit.sha;
    await send('/wiki/new', 'POST', input('Guide', 'UNRELATED'));
    await send('/wiki/page/Home', 'PATCH', input('Home', 'SECOND\r\n中文\r\n'));
    await send('/wiki/new', 'POST', input('中文指南', 'UNICODE-PATH'));
    const refs = await send('/git/refs');
    const filter = await adapter.request<Buffer>(`/${repo.owner}/${repo.name}.wiki.git/info/refs?service=git-upload-pack`, reader, { headers: { 'Git-Protocol': 'version=2' } }, 'bytes');
    assert.ok(supportsFilteredFetch(filter.data)); evidence.filterAdvertised = true;
    await withBareGit({ origin: adapter.config.giteaUrl, token: reader.accessToken! }, async git => {
      const r = await git.run(['ls-remote', '--symref', remote, 'HEAD']); assert.equal(r.code, 0); evidence.headAdvertisement = r.out.toString();
      const match = /^ref: (refs\/heads\/[^\s]+)\tHEAD\n([a-f0-9]{40})\tHEAD\n$/.exec(r.out.toString()); assert.ok(match); evidence.ref = match[1]; evidence.baseSha = match[2];
      assert.equal((await git.run(['fetch', '--quiet', '--no-tags', '--depth=1', '--filter=blob:none', remote, selected])).code, 0);
      const body = await git.run(['show', selected + ':Home.md']); assert.equal(body.code, 0); assert.equal(body.out.toString(), 'FIRST\r\n中文\r\n');
      assert.equal((await git.run(['fetch', '--quiet', '--no-tags', '--depth=1', '--filter=blob:none', remote, evidence.ref])).code, 0);
      const tree = await git.run(['ls-tree', '-rz', '--full-tree', evidence.baseSha]); assert.equal(tree.code, 0); evidence.tree = tree.out.toString(); assert.ok(tree.out.includes(Buffer.from(encodeURIComponent('中文指南') + '.md')));
    }); checks.push('ordinary read actor filtered exact historical SHA fetch and canonical percent-encoded Wiki Git path');
    await withBareGit({ origin: adapter.config.giteaUrl, token: writer.accessToken! }, async git => {
      const run = async (args: string[], input?: Buffer) => { const r = await git.run(args, input); assert.equal(r.code, 0, args.join(' ')); return r.out; };
      await run(['fetch', '--quiet', '--no-tags', '--depth=1', '--filter=blob:none', remote, evidence.ref]); assert.equal((await run(['rev-parse', 'FETCH_HEAD'])).toString().trim(), evidence.baseSha);
      await run(['read-tree', evidence.baseSha]); const blob = (await run(['hash-object', '-w', '--stdin'], Buffer.from('FIRST\r\n中文\r\n'))).toString().trim();
      await run(['update-index', '-z', '--index-info'], Buffer.from('100644 ' + blob + '\tHome.md\0')); const tree = (await run(['write-tree'])).toString().trim();
      const child = (await run(['-c', 'user.name=Fixture writer', '-c', 'user.email=fixture@example.invalid', 'commit-tree', tree, '-p', evidence.baseSha], Buffer.from('Explicit synthetic history restore\n'))).toString().trim();
      const push = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=${evidence.ref}:${evidence.baseSha}`, remote, `${child}:${evidence.ref}`]); assert.equal(classifyLeasePush(push.code, push.out.toString(), child, evidence.ref), 'accepted'); evidence.appliedCommit = child;
      const restored = await send('/wiki/page/Home'); assert.equal(Buffer.from(restored.content_base64, 'base64').toString(), 'FIRST\r\n中文\r\n'); assert.equal(restored.last_commit.sha, child); assert.equal(Buffer.from((await send('/wiki/page/Guide')).content_base64, 'base64').toString(), 'UNRELATED');
      const nextBlob = (await run(['hash-object', '-w', '--stdin'], Buffer.from('REST-RACE-MUST-NOT-OVERWRITE'))).toString().trim();
      await run(['update-index', '-z', '--index-info'], Buffer.from('100644 ' + nextBlob + '\tHome.md\0')); const nextTree = (await run(['write-tree'])).toString().trim();
      const next = (await run(['-c', 'user.name=Fixture writer', '-c', 'user.email=fixture@example.invalid', 'commit-tree', nextTree, '-p', child], Buffer.from('Rejected synthetic REST race\n'))).toString().trim();
      await send('/wiki/page/Guide', 'PATCH', input('Guide', 'CONCURRENT-REST'));
      const stale = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=${evidence.ref}:${child}`, remote, `${next}:${evidence.ref}`]); assert.equal(classifyLeasePush(stale.code, stale.out.toString(), next, evidence.ref), 'stale'); evidence.staleLeaseRejected = true;
      assert.equal(Buffer.from((await send('/wiki/page/Home')).content_base64, 'base64').toString(), 'FIRST\r\n中文\r\n');
      const history = await send('/wiki/revisions/Home?page=1'); assert.ok(history.commits.some((c: any) => c.sha === selected)); assert.equal(history.commits[0].sha, child);
    }); checks.push('nonadmin writer single normal child restore updates native page/history and stale lease rejects after concurrent REST change');
    assert.deepEqual(await send('/git/refs'), refs); await service.setMember(owner, repo, reader.user.login, null);
    await withBareGit({ origin: adapter.config.giteaUrl, token: reader.accessToken! }, async git => { assert.notEqual((await git.run(['ls-remote', remote, 'HEAD'])).code, 0); });
    checks.push('ordinary repository refs preserved and actual revoked private Git reader denied'); completed = true;
  } finally { writeFileSync(path.join(work, 'wiki-git-restore-native.json'), JSON.stringify({ completed, checks, evidence, nativeOnly: true, productImplemented: false }, null, 2)); }
  return `Wiki Git restore native: ${checks.length} groups`;
}
