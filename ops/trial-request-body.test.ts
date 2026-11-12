import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrialRequestBody } from './trial-request-body';

test('bodyless logout is allowed without relaxing JSON for other trial writes', () => {
  assert.equal(parseTrialRequestBody('/auth/logout', ''), undefined);
  assert.throws(() => parseTrialRequestBody('/auth/demo', ''));
  assert.throws(() => parseTrialRequestBody('/api/portal/v1/repos', ''));
  assert.throws(() => parseTrialRequestBody('/auth/logout', '{'));
  assert.deepEqual(parseTrialRequestBody('/auth/demo', '{"login":"lin"}'), { login: 'lin' });
});
