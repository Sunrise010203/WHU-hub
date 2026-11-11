import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountContext, accountFlags } from './account';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { accountFixtureKey } from '../scripts/verify-account-capabilities';

const profile = { full_name: 'Alice', description: '', location: '', website: '', hide_email: true, hide_activity: false };
function fixture() {
  const identity: Identity = { user: { id: 1, login: 'alice', name: 'Alice' }, accessToken: 'fixture', oauthScopes: OAUTH_SCOPES };
  let settings = { ...profile }, keys: any[] = [], dispatched = 0;
  let after: (() => void) | undefined, fail = false, duplicate = false, denyKeys = false;
  const calls: string[] = [];
  const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost:4780', clientId: '', clientSecret: '', portalOrigin: '' }, async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; calls.push(method + ' ' + p);
    if (method !== 'GET') { dispatched++; if (fail) throw Error('lost reply'); }
    if (p === '/api/v1/user/settings') {
      if (method === 'PATCH') { settings = { ...settings, ...JSON.parse(String(init?.body)) }; after?.(); }
      return Response.json(settings);
    }
    if (p === '/api/v1/user/keys') {
      if (method === 'POST') { const body = JSON.parse(String(init?.body)); keys.push({ id: 8, title: body.title, key: body.key, read_only: false }); after?.(); return Response.json(keys[0], { status: 201 }); }
      if (denyKeys) return new Response(null, { status: 403 });
      return Response.json(duplicate ? [keys[0], keys[0]] : keys);
    }
    if (p === '/api/v1/user/keys/8' && method === 'DELETE') { keys = []; after?.(); return new Response(null, { status: 204 }); }
    throw Error('unexpected path ' + p);
  });
  return { identity, adapter, calls, current: async () => identity, get dispatched() { return dispatched; }, change: () => { settings.full_name = 'Native change'; }, key: () => { keys = [{ id: 8, title: 'Fixture', key: accountFixtureKey(), read_only: false }]; }, after: (fn: () => void) => { after = fn; }, fail: () => { fail = true; }, duplicate: () => { duplicate = true; }, denyKeys: () => { denyKeys = true; } };
}
const error = (code: string) => (e: any) => e.code === code;
test('account flags are strict, default off, and writes require reads', () => {
  assert.deepEqual(accountFlags({}), { read: false, write: false });
  assert.throws(() => accountFlags({ WEB_ACCOUNT_ENABLED: '1' }));
  assert.throws(() => accountFlags({ WEB_ACCOUNT_WRITE_ENABLED: 'true' }));
});
test('profile projection has a stable revision, private native fields never escape', async () => {
  const f = fixture(), ctx = await AccountContext.open(f.adapter, f.current), p = await ctx.profile();
  assert.equal(p.fullName, 'Alice'); assert.match(p.revision, /^[a-f0-9]{64}$/);
  assert.deepEqual(await ctx.updateProfile({ expectedRevision: p.revision, changes: { fullName: 'New name' }, confirm: true }), { ...p, fullName: 'New name', revision: (await ctx.profile()).revision });
  assert.equal(f.dispatched, 1);
});
test('profile rejects stale revision, unknown fields, credentials, unsafe URL, missing consent without dispatch', async () => {
  for (const changes of [{ email: 'x@example.invalid' }, { password: 'secret' }, { is_admin: true }, { website: 'javascript:alert(1)' }, {}, { hideEmail: 'true' }]) {
    const f = fixture(), ctx = await AccountContext.open(f.adapter, f.current), p = await ctx.profile();
    await assert.rejects(ctx.updateProfile({ expectedRevision: p.revision, changes, confirm: true }), error('INVALID_ACCOUNT_REQUEST')); assert.equal(f.dispatched, 0);
  }
  const f = fixture(), ctx = await AccountContext.open(f.adapter, f.current), p = await ctx.profile(); f.change();
  await assert.rejects(ctx.updateProfile({ expectedRevision: p.revision, changes: { fullName: 'Stale' }, confirm: true }), error('ACCOUNT_CONFLICT')); assert.equal(f.dispatched, 0);
  await assert.rejects(ctx.updateProfile({ expectedRevision: p.revision, changes: { fullName: 'No consent' } }), error('INVALID_ACCOUNT_REQUEST'));
});
test('account service rejects missing, read-only, broad and duplicate grants', async () => {
  for (const scopes of [undefined, ['read:user'], [...OAUTH_SCOPES, 'sudo'], [...OAUTH_SCOPES, 'write:user']]) {
    const f = fixture(); f.identity.oauthScopes = scopes;
    await assert.rejects(AccountContext.open(f.adapter, f.current), error('ACCOUNT_REAUTH_REQUIRED')); assert.equal(f.calls.length, 0);
  }
});
test('identity change before dispatch fails closed; late receipt and lost reply are uncertain and never retried', async () => {
  for (const mode of ['before', 'after', 'lost']) {
    const f = fixture(), ctx = await AccountContext.open(f.adapter, f.current), p = await ctx.profile();
    if (mode === 'before') f.identity.user.id = 2;
    if (mode === 'after') f.after(() => { f.identity.user.id = 2; });
    if (mode === 'lost') f.fail();
    await assert.rejects(ctx.updateProfile({ expectedRevision: p.revision, changes: { fullName: 'New' }, confirm: true }), error(mode === 'before' ? 'ACCOUNT_CONFLICT' : 'WRITE_OUTCOME_UNKNOWN'));
    assert.equal(f.dispatched, mode === 'before' ? 0 : 1);
  }
});
test('SSH creation requires full account access consent; private keys and native knobs are rejected locally', async () => {
  for (const raw of [
    { publicKey: '-----BEGIN OPENSSH PRIVATE KEY-----\nsecret' }, { publicKey: 'ssh-ed25519 invalid' },
    { publicKey: accountFixtureKey(), read_only: true }, { publicKey: accountFixtureKey(), access: 'read-only' },
  ]) {
    const f = fixture(), ctx = await AccountContext.open(f.adapter, f.current);
    await assert.rejects(ctx.addKey('ssh', { title: 'Test', access: 'account', confirm: true, ...raw }), error('INVALID_ACCOUNT_REQUEST')); assert.equal(f.dispatched, 0);
  }
  const f = fixture(), ctx = await AccountContext.open(f.adapter, f.current);
  const added = await ctx.addKey('ssh', { title: 'Test', publicKey: accountFixtureKey(), access: 'account', confirm: true });
  assert.equal(added.id, 8); assert.match(added.sshFingerprint!, /^SHA256:/); assert.equal(f.dispatched, 1);
});
test('key revocation proves current ownership from own collection and exact revision; foreign ID never dispatched', async () => {
  const f = fixture(); f.key(); const ctx = await AccountContext.open(f.adapter, f.current), own = (await ctx.keys('ssh', 1)).items[0];
  await assert.rejects(ctx.removeKey('ssh', 9, { expectedRevision: own.revision, confirm: true }), error('NOT_FOUND'));
  await assert.rejects(ctx.removeKey('ssh', 8, { expectedRevision: '0'.repeat(64), confirm: true }), error('ACCOUNT_CONFLICT')); assert.equal(f.dispatched, 0);
  assert.deepEqual(await ctx.removeKey('ssh', 8, { expectedRevision: own.revision, confirm: true }), { removed: true }); assert.equal(f.dispatched, 1);
  assert.ok(!f.calls.some(call => call.includes('/keys/9')));
});
test('ambiguous own key collection fails closed; private GPG packets cannot be disguised as public armor', async () => {
  const f = fixture(); f.key(); f.duplicate(); const ctx = await AccountContext.open(f.adapter, f.current);
  await assert.rejects(ctx.keys('ssh', 1), error('INVALID_ACCOUNT_RESPONSE'));
  const secretPacket = Buffer.from([0xc5, 1, 0]).toString('base64');
  await assert.rejects(ctx.addKey('gpg', { publicKey: `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${secretPacket}\n-----END PGP PUBLIC KEY BLOCK-----`, confirm: true }), error('INVALID_ACCOUNT_REQUEST')); assert.equal(f.dispatched, 0);
});
test('key mutations have the same late-auth/unknown receipt semantics as profile changes', async () => {
  for (const remove of [false, true]) for (const lost of [false, true]) {
    const f = fixture(); f.key(); const ctx = await AccountContext.open(f.adapter, f.current), key = (await ctx.keys('ssh', 1)).items[0];
    if (lost) f.fail(); else f.after(() => { f.identity.user.id = 2; });
    await assert.rejects(remove ? ctx.removeKey('ssh', key.id, { expectedRevision: key.revision, confirm: true }) : ctx.addKey('ssh', { title: 'New', publicKey: accountFixtureKey(), access: 'account', confirm: true }), error('WRITE_OUTCOME_UNKNOWN'));
    assert.equal(f.dispatched, 1);
  }
});
test('a missing/forbidden own-list endpoint after deletion is not proof that the selected key was deleted', async () => {
  const f = fixture(); f.key(); const ctx = await AccountContext.open(f.adapter, f.current), key = (await ctx.keys('ssh', 1)).items[0];
  f.after(f.denyKeys);
  await assert.rejects(ctx.removeKey('ssh', key.id, { expectedRevision: key.revision, confirm: true }), error('WRITE_OUTCOME_UNKNOWN'));
  assert.equal(f.dispatched, 1);
});
