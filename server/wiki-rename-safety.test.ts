import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flags = { WEB_WIKI_ENABLED: 'true', WEB_WIKI_WRITE_ENABLED: 'true' }, root = '/wiki/pages';
const confirmation = { expectedRevision: 'a'.repeat(64), confirm: true, nonAtomic: true };

test('existing Wiki edit/create/delete APIs cannot carry native destructive rename fields', async t => {
  const f = await issueEditingFixture(t, flags); f.repo.has_wiki = true;
  for (const extra of [{ title: 'Occupied' }, { name: 'Occupied' }, { targetName: 'Occupied' }, { pageName: 'Occupied' }, { rename: 'Occupied' }, { oldName: 'Guide', newName: 'Occupied' }]) {
    const response = await f.send('POST', root + '/Guide', { ...confirmation, body: 'Private original body', ...extra });
    assert.equal(response.statusCode, 400, response.body); assert.equal(response.json().error.code, 'INVALID_WIKI_REQUEST');
  }
  for (const extra of [{ title: 'Occupied' }, { oldName: 'Guide' }, { targetName: 'Occupied' }]) {
    assert.equal((await f.send('POST', root, { ...confirmation, name: 'NewPage', body: 'Private original body', ...extra })).statusCode, 400);
    assert.equal((await f.send('POST', root + '/Guide/delete', { ...confirmation, confirmHistoryRetained: true, ...extra })).statusCode, 400);
  }
  assert.equal(f.calls.filter(c => c.path.includes('/wiki/')).length, 0); assert.equal(f.writes().length, 0);
});

test('native rename NO_GO adds no enabled, rejected-placeholder or demo Wiki rename product endpoint', async t => {
  const f = await issueEditingFixture(t, flags); f.repo.has_wiki = true;
  for (const method of ['GET', 'HEAD', 'POST', 'PATCH'] as const) {
    const response = await f.send(method, root + '/Guide/rename', method === 'POST' ? { ...confirmation, targetName: 'Renamed', confirmLinksUnchanged: true } : undefined);
    assert.equal(response.statusCode, 404, response.body);
  }
  assert.equal(f.calls.filter(c => c.path.includes('/wiki/')).length, 0); assert.equal(f.writes().length, 0);
});
