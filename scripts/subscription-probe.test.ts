import test from 'node:test';
import assert from 'node:assert/strict';
import { assertNativeSubscriptionState } from './verify-subscription-capabilities';

test('subscription probe accepts a verified watching state with unrelated native fields', () => {
  assertNativeSubscriptionState({ status: 200, data: { subscribed: true, ignored: false, url: 'unused' } }, true, false);
});

test('subscription probe accepts an actually stored ignored state', () => {
  assertNativeSubscriptionState({ status: 200, data: { subscribed: false, ignored: true } }, false, true);
});

test('subscription probe rejects native200 that silently keeps watching instead of ignoring', () => {
  assert.throws(() => assertNativeSubscriptionState({ status: 200, data: { subscribed: true, ignored: false } }, false, true));
});

test('subscription probe rejects a changed subscribed flag without the requested ignored flag', () => {
  assert.throws(() => assertNativeSubscriptionState({ status: 200, data: { subscribed: false, ignored: false } }, false, true));
});

test('subscription probe does not treat404, write201 or redirects as a successful state read', () => {
  for (const status of [201, 204, 302, 403, 404, 500]) assert.throws(() => assertNativeSubscriptionState({ status, data: { subscribed: false, ignored: true } }, false, true));
});

test('subscription probe rejects missing, array, null and coerced state fields', () => {
  for (const data of [undefined, null, [], {}, { subscribed: 'false', ignored: true }, { subscribed: false, ignored: 1 }, { subscribed: false }]) assert.throws(() => assertNativeSubscriptionState({ status: 200, data }, false, true));
});

test('subscription probe verifies both subscribe and unsubscribe readbacks', () => {
  assertNativeSubscriptionState({ status: 200, data: { subscribed: true, ignored: false } }, true, false);
  assertNativeSubscriptionState({ status: 200, data: { subscribed: false, ignored: true } }, false, true);
  assert.throws(() => assertNativeSubscriptionState({ status: 200, data: { subscribed: false, ignored: true } }, true, false));
});
