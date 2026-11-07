import test from 'node:test';
import assert from 'node:assert/strict';
import { notificationSubjectNumber as number } from '../server/notification-subject';
const origin = 'http://127.0.0.1:4580';
test('notification subject mapping accepts exact local Issue API and HTML namespaces', () => {
  for (const prefix of ['/api/v1/repos/alice/project', '/alice/project']) assert.equal(number(origin, 'alice', 'project', 'Issue', origin + prefix + '/issues/21'), 21);
});
test('Pull notification mapping permits its underlying Issue URL but does not infer kind from URL', () => {
  for (const prefix of ['/api/v1/repos/alice/project', '/alice/project']) for (const kind of ['issues', 'pulls']) assert.equal(number(origin, 'alice', 'project', 'Pull', `${origin}${prefix}/${kind}/21`), 21);
  assert.equal(number(origin, 'alice', 'project', 'Issue', origin + '/alice/project/pulls/21'), null);
});
test('notification mapping rejects external, credentials, query, fragment and normalized traversal URLs', () => {
  for (const raw of ['https://example.invalid/alice/project/issues/21', 'http://user@127.0.0.1:4580/alice/project/issues/21', origin + '/alice/project/issues/21?token=fake', origin + '/alice/project/issues/21#x', origin + '/other/../alice/project/issues/21']) assert.equal(number(origin, 'alice', 'project', 'Issue', raw), null);
});
test('notification mapping refuses a different repository, encoded delimiter and unsupported subject', () => {
  for (const suffix of ['/alice/other/issues/21', '/alice/project-other/issues/21', '/alice%2fproject/issues/21', '/alice/project/issues/21/comments']) assert.equal(number(origin, 'alice', 'project', 'Issue', origin + suffix), null);
  assert.equal(number(origin, 'alice', 'project', 'Commit', origin + '/alice/project/issues/21'), null);
});
test('notification mapping requires canonical safe positive subject numbers and well-formed observations', () => {
  for (const suffix of ['0', '-1', '01', '1.0', '1e1', '9007199254740992', '21/', '%32%31']) assert.equal(number(origin, 'alice', 'project', 'Issue', origin + '/alice/project/issues/' + suffix), null);
  for (const raw of [null, {}, [], 'not a URL', 'x'.repeat(2049)]) assert.equal(number(origin, 'alice', 'project', 'Issue', raw), null);
});
