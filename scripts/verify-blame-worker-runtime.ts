// Read-only preflight, never starts an engine, pulls/builds images or runs containers.
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { localDockerEnvironment, localDockerHost } from '../ops/blame-worker';

type Check = (args: string[]) => Promise<string>;
const docker: Check = args => new Promise((accept, reject) => {
  execFile('docker', ['--host', localDockerHost(), ...args], { env: localDockerEnvironment(), windowsHide: true, timeout: 5000, maxBuffer: 65536, encoding: 'utf8' }, (error, stdout) => error ? reject(new Error('Local runtime unavailable')) : accept(stdout));
});
export async function checkBlameWorkerRuntime(image = '', command: Check = docker) {
  const imageConfigured = /^[a-zA-Z0-9][a-zA-Z0-9./:_-]*@sha256:[a-f0-9]{64}$/.test(image);
  let linuxEngine = false, linuxImage = false;
  try { linuxEngine = (await command(['info', '--format', '{{.OSType}}'])).trim() === 'linux'; } catch { /* No fallback to a remote engine. */ }
  if (linuxEngine && imageConfigured) { try { linuxImage = (await command(['image', 'inspect', '--format', '{{.Os}}', image])).trim() === 'linux'; } catch { /* Never pull a missing image. */ } }
  return { checkedAt: new Date().toISOString(), status: linuxEngine && linuxImage ? 'PREFLIGHT_ONLY' : 'RESOURCE_UNAVAILABLE', localEndpoint: localDockerHost(), linuxEngine, approvedDigestConfigured: imageConfigured, preinstalledLinuxImage: linuxImage, containerExecuted: false, isolationVerified: false, portalIntegration: false, note: 'Read-only prerequisite check only. Even PREFLIGHT_ONLY is not an isolation GO. No engine start, image pull/build or container execution.' };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await checkBlameWorkerRuntime(process.env.BLAME_WORKER_IMAGE); process.stdout.write(JSON.stringify(report, null, 2) + '\n'); if (report.status === 'RESOURCE_UNAVAILABLE') process.exitCode = 2;
}
