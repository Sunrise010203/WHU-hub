// Only called with the fresh fictional users provisioned by verify-collaboration.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';

export function accountFixtureKey() {
  const { publicKey } = generateKeyPairSync('ed25519');
  const bytes = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  const field = (v: Buffer) => { const length = Buffer.alloc(4); length.writeUInt32BE(v.length); return Buffer.concat([length, v]); };
  return `ssh-ed25519 ${Buffer.concat([field(Buffer.from('ssh-ed25519')), field(bytes)]).toString('base64')}`;
}
export function accountFixtureGpg(login: string, git: string) {
  // MSYS agent sockets cannot use the long worktree path. Only a fresh temporary home is used.
  const gpgHome = mkdtempSync(path.join(tmpdir(), 'account-gpg-'));
  const gpg = path.resolve(path.dirname(git), '../usr/bin/gpg.exe');
  const home = gpgHome.replaceAll('\\', '/').replace(/^([A-Za-z]):/, (_, drive: string) => '/' + drive.toLowerCase());
  const run = (args: string[]) => { const r = spawnSync(gpg, ['--homedir', home, '--batch', '--pinentry-mode', 'loopback', '--passphrase', '', ...args], { encoding: 'utf8', windowsHide: true, timeout: 30000 }); assert.equal(r.status, 0, 'Isolated GPG fixture command: ' + r.stderr); return r.stdout; };
  try {
    run(['--quick-generate-key', `Account fixture <${login}@example.invalid>`, 'ed25519', 'sign', '0']);
    const armored = run(['--armor', '--export', login + '@example.invalid']); assert.ok(armored.startsWith('-----BEGIN PGP PUBLIC KEY BLOCK-----')); return armored;
  } finally {
    spawnSync(path.join(path.dirname(gpg), 'gpgconf.exe'), ['--homedir', home, '--kill', 'gpg-agent'], { windowsHide: true });
    assert.equal(path.dirname(path.resolve(gpgHome)), path.resolve(tmpdir())); assert.match(path.basename(gpgHome), /^account-gpg-/);
    rmSync(gpgHome, { recursive: true, force: true });
  }
}
export async function verifyAccountCapabilities(adapter: GiteaAdapter, alice: Identity, bob: Identity, readOnly: Identity, work: string, git: string) {
  const report: Record<string, unknown> = { isolated: true, nativeVersion: '28.2.0', authentication: 'fresh scoped fixture PAT; real OAuth verified separately', checks: [] as string[] };
  const checks = report.checks as string[];
  const send = async (actor: Identity, url: string, method = 'GET', body?: unknown) => {
    const r = await fetch(adapter.config.giteaUrl + '/api/v1' + url, { redirect: 'error', signal: AbortSignal.timeout(10000), method, headers: { Authorization: `Bearer ${actor.accessToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  try {
    const original = await send(alice, '/user/settings'); assert.equal(original.status, 200);
    const desired = { full_name: 'Account gate fixture', description: 'Synthetic only', location: 'Local test', website: 'https://example.invalid', hide_email: true, hide_activity: true };
    assert.equal((await send(readOnly, '/user/settings', 'PATCH', desired)).status, 403);
    const changed = await send(alice, '/user/settings', 'PATCH', desired); assert.equal(changed.status, 200);
    for (const [key, value] of Object.entries(desired)) assert.equal(changed.data[key], value);
    checks.push('write:user changes only own settings; read:user write rejected');
    const key = accountFixtureKey(), created = await send(alice, '/user/keys', 'POST', { title: 'Account gate SSH', key, read_only: true });
    assert.equal(created.status, 201); report.sshReadOnlyHonored = created.data.read_only === true; const id = created.data.id;
    const own = await send(alice, '/user/keys?page=1&limit=20'); assert.equal(own.status, 200); assert.ok(own.data.some((v: any) => v.id === id));
    assert.ok([403, 404].includes((await send(bob, '/user/keys/' + id, 'DELETE')).status));
    assert.equal((await send(readOnly, '/user/keys', 'POST', { title: 'Forbidden', key: accountFixtureKey() })).status, 403);
    assert.equal((await send(alice, '/user/keys/' + id, 'DELETE')).status, 204);
    checks.push('SSH creation/list/deletion and other-user/read-scope denial; read_only behavior recorded separately');
    const armored = accountFixtureGpg(alice.user.login, git);
    assert.equal((await send(readOnly, '/user/gpg_keys', 'POST', { armored_public_key: armored })).status, 403);
    const imported = await send(alice, '/user/gpg_keys', 'POST', { armored_public_key: armored });
    report.gpgImportStatus = imported.status;
    if (imported.status === 201) {
      const list = await send(alice, '/user/gpg_keys?page=1&limit=20'); assert.equal(list.status, 200); assert.ok(list.data.some((v: any) => v.id === imported.data.id));
      report.gpgForeignDeleteStatus = (await send(bob, '/user/gpg_keys/' + imported.data.id, 'DELETE')).status;
      assert.ok((await send(alice, '/user/gpg_keys?page=1&limit=20')).data.some((v: any) => v.id === imported.data.id), 'foreign actor must not remove owner key, including idempotent native 204');
      assert.equal((await send(alice, '/user/gpg_keys/' + imported.data.id, 'DELETE')).status, 204);
      checks.push('GPG public-key import/list/delete without private-key export; foreign deletion has no effect');
    }
    // Do not record response bodies: an unexpectedly successful response could contain a PAT.
    report.patBearerListStatus = (await send(alice, `/users/${alice.user.login}/tokens`)).status;
    report.patBearerCreateStatus = (await send(alice, `/users/${alice.user.login}/tokens`, 'POST', { name: 'account-gate-only', scopes: ['read:user'] })).status;
    report.patBearerGo = report.patBearerListStatus === 200 && report.patBearerCreateStatus === 201;
    const schema = await fetch(adapter.config.giteaUrl + '/swagger.v1.json').then(r => r.json());
    report.mfaSessionRestPaths = Object.keys(schema.paths).filter(p => /twofactor|webauthn|\/user\/sessions/.test(p));
    checks.push('PAT Bearer and native MFA/session REST availability recorded; real OAuth is a separate portal check');
    report.completed = true;
  } finally { writeFileSync(path.join(work, 'account-native-report.json'), JSON.stringify(report, null, 2)); }
  return `Account native gate: ${checks.length} groups; PAT/MFA limitations in account-native-report.json`;
}
