import test from 'node:test';
import assert from 'node:assert/strict';
import { fixedCommit, fixedTreeFixture } from './fixed-tree-test-support';

const pdfPath = 'notes.pdf';
const url = '/api/portal/v1/repos/1/pdf-preview?' + new URLSearchParams({ commit: fixedCommit, path: pdfPath });
const pdf = Buffer.from('%PDF-1.4\n% fixed version fixture\n');

test('PDF preview serves the exact blob inline and checks access again after reading', async t => {
  const f = await fixedTreeFixture(2);
  t.after(() => f.app.close());
  let revoke = false;
  f.state.hook = async upstream => {
    if (upstream.pathname.includes('/git/trees/')) {
      const entry = { ...f.entries[1], type: 'blob', mode: '100644', path: pdfPath, size: pdf.length };
      return Response.json({ tree: [entry], total_count: 1, truncated: false });
    }
    if (upstream.pathname.includes('/git/blobs/')) {
      if (revoke) f.state.revoked = true;
      return Response.json({ content: pdf.toString('base64'), encoding: 'base64', size: pdf.length });
    }
  };
  const anonymous = await f.app.inject(url);
  assert.equal(anonymous.statusCode, 401);
  const response = await f.app.inject({ url, headers: f.headers });
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.rawPayload, pdf);
  assert.equal(response.headers['content-type'], 'application/pdf');
  assert.match(String(response.headers['content-disposition']), /^inline/);
  assert.equal(response.headers['cache-control'], 'no-store, private');
  revoke = true;
  const denied = await f.app.inject({ url, headers: f.headers });
  assert.equal(denied.statusCode, 404);
  assert.equal(denied.headers['content-disposition'], undefined);
  assert.ok(!denied.body.includes('%PDF-'));
});
