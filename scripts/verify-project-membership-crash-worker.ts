import { createInterface } from 'node:readline';
import { createApp } from '../server/app';

// Isolated acceptance worker; credentials arrive only over its private stdin pipe.
const input = createInterface({ input: process.stdin });
const config = await new Promise<{ env: NodeJS.ProcessEnv; holdDispatch: boolean; holdCommit: boolean }>(resolve => input.once('line', line => { resolve(JSON.parse(line)); input.close(); }));
const app = await createApp({ env: config.env, staticRoot: false, fetch: async (url, init) => {
  if (config.holdDispatch && init?.method === 'POST' && new URL(String(url)).pathname.endsWith('/membership/reliable')) {
    process.stdout.write('DISPATCH_BOUNDARY\n'); await new Promise<never>(() => {});
  }
  const response = await fetch(url, init);
  if (config.holdCommit && init?.method === 'POST' && new URL(String(url)).pathname.endsWith('/membership/reliable') && response.status === 200) {
    await response.body?.cancel(); process.stdout.write('COMMIT_BOUNDARY\n'); await new Promise<never>(() => {});
  }
  return response;
} });
await app.listen({ host: '127.0.0.1', port: Number(new URL(config.env.PORTAL_ORIGIN!).port) });
process.stdout.write('READY\n');
