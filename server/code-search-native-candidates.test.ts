import test from 'node:test';
import assert from 'node:assert/strict';
import { blobHash, codeCommit, codeSearchFixture } from './code-search.test-fixture';

for (const scenario of ['verified', 'wrong path', 'authority revoked', 'changed', 'candidate limit', 'wrong bytes']) {
  test('native fixed code candidates enforce search boundaries: ' + scenario, async t => {
    const f = await codeSearchFixture(t, { WEB_CODE_SEARCH_ENABLED:'true', WEB_FIXED_CODE_CANDIDATES_ENABLED:'true' });
    const normal = f.state.hook;
    const body = Buffer.from('\ufefffirst\rneedle case\r\nlast');
    const file = 'src/文:件.ts';
    const binaryBody = Buffer.from('needle\x00');
    let catalogReads = 0;
    let contentReads = 0;
    f.state.hook = async (path, method, search) => {
      if (path.endsWith('/git/search-candidates/' + codeCommit)) {
        catalogReads++;
        assert.equal(method, 'GET');
        assert.equal(new URLSearchParams(search).get('q'), 'needle');
        assert.equal(new URLSearchParams(search).get('folder'), 'src');
        if (scenario === 'candidate limit') return new Response(null, { status: 413 });
        return Response.json({ repository_id: 10, commit_sha: codeCommit, folder: 'src', complete: true,
          paths: scenario === 'wrong path' ? ['other/not-allowed'] : scenario === 'changed' && catalogReads === 2 ? [file] : [file, 'src/binary.bin'] });
      }
      if (path.includes('/contents/')) {
        contentReads++;
        assert.equal(new URLSearchParams(search).get('ref'), codeCommit);
        const filePath = path.split('/contents/')[1].split('/').map(decodeURIComponent).join('/');
        const bytes = filePath === file ? body : binaryBody;
        if (scenario === 'authority revoked') f.code.denied.add(10);
        return Response.json({ path: filePath, mode: '100644', type: 'file',
          size: bytes.length, sha: scenario === 'wrong bytes' ? '0'.repeat(40) : blobHash(bytes),
          encoding: 'base64', content: bytes.toString('base64') });
      }
      return normal?.(path, method, search);
    };
    const r = await f.read('q=needle&targets=10:' + codeCommit + '&folder=src');
    if (scenario === 'verified') {
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().coverage, 'native-candidates');
      assert.equal(r.json().scannedFiles, 2);
      assert.equal(r.json().binaryFiles, 1);
      assert.deepEqual(r.json().files.map(({ path, matches }: { path: string; matches: unknown }) => [path, matches]), [[file, [{line:2,text:'needle case'}]]]);
      assert.equal(catalogReads, 2);
      assert.equal(contentReads, 2);
    } else {
      assert.equal(r.statusCode, scenario === 'authority revoked' ? 404 : scenario === 'candidate limit' ? 413 : scenario === 'changed' ? 409 : 502, r.body);
      assert.equal(r.json().files, undefined);
      if (scenario === 'candidate limit' || scenario === 'wrong path') assert.equal(contentReads, 0);
    }
    assert.equal(f.writes().length, 0);
  });
}
