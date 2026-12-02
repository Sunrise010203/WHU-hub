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

test('read-only Office preview is pinned to the authenticated snapshot and independent of editing', async t => {
  const f = await fixedTreeFixture(2);
  t.after(() => f.app.close());
  const path = 'notes.docx', params = new URLSearchParams({ commit: fixedCommit, path });
  const preview = '/api/portal/v1/repos/1/office-preview?' + params;
  const source = '/api/portal/v1/repos/1/office-source?' + params;
  const office = Buffer.from([0x50, 0x4b, 3, 4, 0, 0]);
  let revoked = false;
  f.state.hook = async upstream => {
    if (upstream.pathname === '/api/v1/repositories/1' && !f.state.revoked) return Response.json({
      id: 1, owner: { id: 1, login: 'owner' }, name: 'fixture', private: true, default_branch: 'main',
      permissions: { pull: true, push: false, admin: false },
    });
    if (upstream.pathname.includes('/git/trees/')) return Response.json({
      tree: [{ ...f.entries[1], path, size: office.length }], truncated: false, total_count: 1,
    });
    if (upstream.pathname.includes('/git/blobs/')) {
      if (revoked) f.state.revoked = true;
      return Response.json({ content: office.toString('base64'), encoding: 'base64', size: office.length });
    }
  };
  assert.equal((await f.app.inject(preview)).statusCode, 401);
  assert.equal((await f.app.inject({ url: source, headers: f.headers })).statusCode, 503);
  const result = await f.app.inject({ url: preview, headers: f.headers });
  assert.equal(result.statusCode, 200, result.body);
  assert.deepEqual(result.rawPayload, office);
  assert.equal(result.headers['content-type'], 'application/octet-stream');
  assert.match(String(result.headers['content-disposition']), /^attachment/);
  assert.equal(result.headers['cache-control'], 'no-store, private');
  assert.ok(f.state.calls.some(call => call.includes('/git/commits/' + fixedCommit)));
  revoked = true;
  assert.equal((await f.app.inject({ url: preview, headers: f.headers })).statusCode, 404);
});
