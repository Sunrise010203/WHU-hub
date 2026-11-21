import { createInterface } from 'node:readline';
import { createApp } from '../server/app';

// Isolated acceptance worker; credentials arrive only over its private stdin pipe.
const input = createInterface({ input: process.stdin });
const config = await new Promise<{ env: NodeJS.ProcessEnv; holdDispatch: boolean }>(resolve => input.once('line', line => { resolve(JSON.parse(line)); input.close(); }));
const app = await createApp({ env: config.env, staticRoot: false, fetch: async (url, init) => {
  if (config.holdDispatch && init?.method === 'POST' && new URL(String(url)).pathname.endsWith('/dependencies/reliable')) {
    process.stdout.write('DISPATCH_BOUNDARY\n'); await new Promise<never>(() => {});
  }
  return fetch(url, init);
} });
await app.listen({ host: '127.0.0.1', port: Number(new URL(config.env.PORTAL_ORIGIN!).port) });
process.stdout.write('READY\n');
