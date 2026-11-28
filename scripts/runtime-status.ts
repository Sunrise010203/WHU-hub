import { loadConfig } from '../server/app';
import { loadPagesConfig } from '../server/pages';
import { pathToFileURL } from 'node:url';

export async function runtimeStatus(env: NodeJS.ProcessEnv, fetcher: typeof fetch = fetch) {
  const config = loadConfig(env);
  const checks: { name: string; result: string }[] = [];
  for (const [name, url, expected] of [
    ['portal-process', config.portalOrigin + '/health', 'ok'],
    ['portal-dependencies', config.portalOrigin + '/ready', 'ready'],
    ['gitea-health', config.giteaUrl + '/api/healthz', 'pass'],
  ]) {
    let ok = false;
    try {
      const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(3_000), headers: { Accept: 'application/json' } });
      if (!response.ok || !response.body) { await response.body?.cancel(); throw Error('Probe unavailable'); }
      const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
      for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 65536) { await reader.cancel(); throw Error('Probe response exceeds budget'); } chunks.push(part.value); }
      ok = JSON.parse(Buffer.concat(chunks).toString('utf8')).status === expected;
    } catch { /* Do not disclose upstream text or URLs. */ }
    checks.push({ name, result: ok ? 'PASS' : 'FAIL' });
  }
  if (env.PAGES_ORIGIN) {
    let ok = false;
    try {
      const pages = loadPagesConfig(env, config.portalOrigin, true);
      if (pages) {
        const response = await fetcher(pages.origin + '/', { method: 'HEAD', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(3_000) });
        const sandboxed = response.headers.get('content-security-policy')?.split(',').some(policy => {
          // A duplicate directive within one policy does not override its first occurrence.
          const sandbox = policy.split(';').map(directive => directive.trim().toLowerCase().split(/\s+/)).find(([name]) => name === 'sandbox');
          return sandbox && !sandbox.includes('allow-same-origin');
        });
        const cache = response.headers.get('cache-control')?.replace(/"(?:[^"\\]|\\.)*(?:"|$)/g, '""');
        const noStore = cache?.split(',').some(directive => directive.trim().toLowerCase() === 'no-store');
        ok = response.status === 404 && sandboxed === true && noStore === true && !response.headers.has('set-cookie');
      }
    } catch { /* Do not disclose configured origins or upstream details. */ }
    checks.push({ name: 'pages-proxy', result: ok ? 'PASS' : 'FAIL' });
  }
  return { ok: checks.every(c => c.result === 'PASS'), checks, userOAuthVerified: false, agentExecutionVerified: false };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { const result = await runtimeStatus(process.env); console.log(JSON.stringify(result, null, 2)); if (!result.ok) process.exitCode = 1; }
  catch { console.error('Runtime status refused: supply authorized portal/Gitea configuration. No values are printed.'); process.exitCode = 1; }
}
