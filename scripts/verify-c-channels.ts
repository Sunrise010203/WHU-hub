import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createApp } from '../server/app';
import type { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';

// C-owned independent protocol checks. Only fresh harness users and repositories.
export async function verifyCChannels(adapter: GiteaAdapter, owner: Identity, member: Identity, work: string) {
  const origin = adapter.config.giteaUrl;
  const name = `c-channels-${Date.now()}`;
  const repo = (await adapter.request<any>('/api/v1/user/repos', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, private: true, auto_init: true, default_branch: 'main' }) })).data;
  const root = `/api/v1/repos/${owner.user.login}/${name}`, collaborator = root + `/collaborators/${member.user.login}`;
  await adapter.request(collaborator, owner, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ permission: 'read' }) });
  const branch = (await adapter.request<any>(root + '/branches/main', owner)).data;
  const sha = branch.commit.id;
  const read = async (path: string, identity: Identity) => {
    const response = await fetch(origin + path, { headers: { Authorization: `token ${identity.accessToken}` }, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    const status = response.status; await response.body?.cancel(); return status;
  };
  const paths = [root, root + '/raw/README.md?ref=' + sha, root + '/archive/' + sha + '.zip'];
  const git = () => spawnSync('git', ['ls-remote', '--exit-code', `${origin}/${owner.user.login}/${name}.git`, 'HEAD'], {
    cwd: work, encoding: 'utf8', timeout: 20_000, windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`${member.user.login}:${member.accessToken}`).toString('base64')}`, GIT_CONFIG_KEY_1: 'credential.helper', GIT_CONFIG_VALUE_1: '' },
  });
  for (const path of paths) assert.equal(await read(path, member), 200, 'Authorized native protocol fixture failed');
  const allowed = git(); assert.equal(allowed.status, 0, 'Authorized HTTP Git fixture failed'); assert.ok(allowed.stdout.includes(sha));
  await adapter.request(collaborator, owner, { method: 'DELETE' });
  const rejected = [];
  for (const path of paths) { const status = await read(path, member); assert.ok([403, 404].includes(status)); rejected.push(status); }
  const denied = git(); assert.ok(denied.status !== null && denied.status !== 0 && !denied.error, 'HTTP Git must be denied, not merely time out');
  // Owner still reads the same repository, ruling out an unavailable server.
  assert.equal(await read(root, owner), 200);
  const env = { MODE: 'gitea', NODE_ENV: 'test', GITEA_URL: origin, GITEA_CLIENT_ID: 'health-only', GITEA_CLIENT_SECRET: 'synthetic-health-only', AGENT_ENABLED: 'false' };
  const app = await createApp({ env, staticRoot: false });
  try { assert.equal((await app.inject('/health')).statusCode, 200); assert.equal((await app.inject('/ready')).statusCode, 200); assert.equal((await app.inject('/metrics')).statusCode, 404); }
  finally { await app.close(); }
  const result = { complete: true, independentCReview: true, isolated: true, allowedBefore: ['native API', 'native raw', 'fixed-SHA archive', 'HTTP Git refs'], deniedAfterMemberRemoval: ['native API', 'native raw', 'fixed-SHA archive', 'HTTP Git refs'], deniedStatuses: rejected, ownerStillAuthorized: true, actualGiteaReadiness: 'PASS', ssh: 'NOT_RUN: disabled in this fixture', lfs: 'NOT_RUN: not enabled in this fixture', accountDeactivation: 'NOT_RUN: no administrator grant used', productionAcceptance: false };
  await writeFile(join(work, 'c-channel-report.json'), JSON.stringify(result, null, 2));
  return 'C independent real HTTP Git/raw/archive/API revocation and actual Gitea readiness';
}
