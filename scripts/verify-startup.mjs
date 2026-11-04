import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..');
const credentials = JSON.parse(fs.readFileSync(path.join(root, '.runtime/native-gitea/local-credentials.json'), 'utf8'));
async function api(suffix) {
  const response = await fetch(`http://127.0.0.1:3180/api/v1${suffix}`, { redirect: 'error', headers: { Authorization: `Basic ${Buffer.from(`${credentials.users.lin.login}:${credentials.users.lin.password}`).toString('base64')}` } });
  assert.equal(response.status, 200); return response.json();
}
const repoPath = `/repos/${credentials.repo.owner}/${credentials.repo.name}`;
const beforeRepo = await api(repoPath);
const beforeBranch = await api(`${repoPath}/branches/${encodeURIComponent(beforeRepo.default_branch)}`);
const members = data => data.map(user => ({ id: user.id, permissions: user.permissions })).sort((a, b) => a.id - b.id);
const beforeMembers = members(await api(`${repoPath}/collaborators`));
const seed = spawnSync(process.execPath, ['scripts/seed-native.mjs'], { cwd: root, encoding: 'utf8', windowsHide: true });
assert.equal(seed.status, 0, 'Resuming seed failed. Inspect the local service without printing credentials.');
assert.deepEqual(members(await api(`${repoPath}/collaborators`)), beforeMembers);
assert.equal((await api(`${repoPath}/branches/${encodeURIComponent(beforeRepo.default_branch)}`)).commit.id, beforeBranch.commit.id);
const reuse = spawnSync(process.execPath, ['scripts/start-collaboration.mjs', '--no-browser'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000 });
assert.equal(reuse.status, 0, 'Existing service reuse failed.');
const ready = await fetch('http://127.0.0.1:4280/health').then(response => response.json());
assert.equal(ready.mode, 'gitea');
const report = { timestamp: new Date().toISOString(), version: '0.2.0', scope: 'Existing Windows local Gitea test environment only', checks: [{ name: 'Repeat startup reuses existing service', status: 'PASS' }, { name: 'Resume preparation preserves collaborator permissions', status: 'PASS' }, { name: 'Resume preparation preserves default branch commit', status: 'PASS' }], notRun: ['Clean Windows first-time download and initialization', 'Closing the visible launcher window', 'Formal school deployment'] };
fs.writeFileSync(path.join(root, 'docs/evidence/local-startup.json'), JSON.stringify(report, null, 2) + '\n');
console.log('3 local startup and data preservation checks passed. No credentials recorded.');
