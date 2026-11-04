import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const origin = 'http://127.0.0.1:4180';
const api = 'http://127.0.0.1:4181';
const health = await (await fetch(`${api}/health`)).json();
if (health.mode !== 'demo') throw new Error('本脚本只测本机示例环境，不能用作正式容量承诺。');
const timings = []; let errors = 0;
const me = await fetch(`${api}/api/portal/v1/me`);
let cookie = me.headers.get('set-cookie').split(';')[0];
const { csrfToken } = await me.json();
const signed = await fetch(`${api}/auth/demo`, { method: 'POST', headers: { cookie, origin, 'x-csrf-token': csrfToken, 'content-type': 'application/json' }, body: JSON.stringify({ login: 'lin' }) });
if (!signed.ok) throw new Error('示例登录失败。');
cookie = signed.headers.get('set-cookie').split(';')[0];
const tree = await (await fetch(`${api}/api/portal/v1/repos/1/tree?ref=main`, { headers: { cookie } })).json();
const targets = ['/api/portal/v1/repos?scope=mine', '/api/portal/v1/repos?scope=campus', `/api/portal/v1/repos/1/tree?ref=${tree.commitSha}`, `/api/portal/v1/repos/1/file?commit=${tree.commitSha}&path=src%2Fmain.py`];
const started = performance.now();
await Promise.all(Array.from({ length: 200 }, async (_, user) => {
  // Stagger 200 logical clients over five seconds: approximately 40 requests/s.
  await new Promise(resolve => setTimeout(resolve, user * 25));
  for (let round = 0; round < 5; round++) {
    const begin = performance.now();
    try {
      const response = await fetch(`${api}${targets[(user + round) % targets.length]}`, { headers: { cookie }, signal: AbortSignal.timeout(10_000) });
      await response.arrayBuffer();
      if (!response.ok) errors++;
    } catch { errors++; }
    timings.push(performance.now() - begin);
    if (round < 4) await new Promise(resolve => setTimeout(resolve, 5000));
  }
}));
timings.sort((a, b) => a - b);
const elapsed = performance.now() - started;
const report = {
  date: new Date().toISOString(), environment: 'Windows local demo adapter, loopback HTTP; 8 small fixture repositories',
  scope: 'API read paths only, one shared demo identity; excludes real Gitea, 10000-file repositories, browser rendering, Git transfer and CI',
  hardware: { logicalCpus: os.cpus().length, cpu: os.cpus()[0]?.model, totalRamGiB: Math.round(os.totalmem() / 2 ** 30) },
  clients: 200, thinkTimeMs: 5000, requests: timings.length, errors, durationSeconds: Number((elapsed / 1000).toFixed(2)),
  requestsPerSecond: Number((timings.length / elapsed * 1000).toFixed(2)),
  p50Ms: Number(timings[Math.floor(timings.length * 0.5)].toFixed(2)), p95Ms: Number(timings[Math.floor(timings.length * 0.95)].toFixed(2)),
  maximumMs: Number(timings.at(-1).toFixed(2)), productionCapacityVerified: false
};
fs.mkdirSync(path.join(root, 'docs/evidence'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs/evidence/local-load.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (errors) process.exitCode = 1;
