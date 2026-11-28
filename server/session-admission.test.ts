import test from 'node:test';
import assert from 'node:assert/strict';
import { anonymousSessionAdmission } from './session-admission';

test('anonymous admission has a fixed burst, fractional refill and bounded recovery after idle', () => {
  let now = 1000; const admit = anonymousSessionAdmission(() => now);
  for (let n = 0; n < 60; n++) assert.equal(admit(), 0);
  assert.equal(admit(), 1); now += 99; assert.equal(admit(), 1);
  now++; assert.equal(admit(), 0); assert.equal(admit(), 1);
  now += 1_000_000;
  for (let n = 0; n < 60; n++) assert.equal(admit(), 0);
  assert.equal(admit(), 1);
});

test('a clock rollback cannot refill a bucket or create additional credit', () => {
  let now = 1000; const admit = anonymousSessionAdmission(() => now);
  for (let n = 0; n < 60; n++) assert.equal(admit(), 0);
  now = 0; assert.equal(admit(), 1); now = 1000; assert.equal(admit(), 1);
  now = 1100; assert.equal(admit(), 0); assert.equal(admit(), 1);
});
