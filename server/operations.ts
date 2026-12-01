import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { PortalError } from './domain';

export function operationsRoutes(app: FastifyInstance, options: {
  env: NodeJS.ProcessEnv; giteaUrl: string; fetcher?: typeof fetch; verifyNative?: () => Promise<void>;
}) {
  const token = options.env.METRICS_TOKEN || '', maintenance = options.env.MAINTENANCE_MODE === 'true';
  if (token && token.length < 32) throw new Error('METRICS_TOKEN must contain at least 32 characters');
  if (options.env.MAINTENANCE_MODE && !['true', 'false'].includes(options.env.MAINTENANCE_MODE)) throw new Error('MAINTENANCE_MODE must be true or false');
  const started = Date.now(), times = new WeakMap<object, number>();
  const counts = new Map<string, { count: number; seconds: number }>();
  app.addHook('onRequest', async request => {
    times.set(request, performance.now());
    if (maintenance && !['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.url.split('?')[0] !== '/auth/logout') throw new PortalError(503, 'MAINTENANCE', '平台正在维护，暂时禁止写入，请稍后重试。');
  });
  app.addHook('onResponse', async (request, reply) => {
    // No raw URL, query, user, repository id or credential is ever used as a metric label.
    const route = request.routeOptions.url;
    const label = route && !route.includes('"') && counts.size < 200 ? route : 'other';
    const key = `method="${['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(request.method) ? request.method : 'OTHER'}",route="${label}",status="${Math.floor(reply.statusCode / 100)}xx"`;
    const value = counts.get(key) || { count: 0, seconds: 0 };
    value.count++; value.seconds += (performance.now() - (times.get(request) || performance.now())) / 1000; counts.set(key, value);
  });
  let readyCache: { until: number; ok: boolean } | undefined;
  let pending: Promise<boolean> | undefined;
  const check = async () => {
    if (maintenance) return false;
    if (!options.giteaUrl) return true;
    if (readyCache && readyCache.until > Date.now()) return readyCache.ok;
    if (!pending) pending = (async () => {
      let ok = false;
      try {
        // Unlike /api/v1/version, Gitea's health endpoint remains public with
        // REQUIRE_SIGNIN_VIEW. A login page or a reachable 403 is not healthy.
        // Await both checks even on failure so a health response body is always released.
        const [upstream, native] = await Promise.allSettled([
          (options.fetcher || fetch)(`${options.giteaUrl}/api/healthz`, { redirect: 'error', signal: AbortSignal.timeout(2500) }),
          options.verifyNative?.(),
        ]);
        if (upstream.status === 'rejected') throw upstream.reason;
        const response = upstream.value;
        if (response.ok) {
          const maxBytes = 64 * 1024;
          if (Number(response.headers.get('content-length')) > maxBytes) { await response.body?.cancel(); throw new Error('Health response too large'); }
          const reader = response.body?.getReader(), chunks: Uint8Array[] = []; let size = 0;
          if (reader) for (;;) {
            const chunk = await reader.read(); if (chunk.done) break;
            size += chunk.value.byteLength;
            if (size > maxBytes) { await reader.cancel(); throw new Error('Health response too large'); }
            chunks.push(chunk.value);
          }
          const health: unknown = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
          ok = native.status === 'fulfilled' && !!health && typeof health === 'object' && 'status' in health && health.status === 'pass';
        }
        else await response.body?.cancel();
      } catch { /* public result deliberately omits dependency details */ }
      readyCache = { until: Date.now() + 5000, ok }; pending = undefined; return ok;
    })();
    return pending;
  };
  app.get('/ready', async (_request, reply) => { const ok = await check(); return reply.header('Cache-Control', 'no-store').code(ok ? 200 : 503).send({ status: ok ? 'ready' : 'not-ready' }); });
  app.get('/metrics', async (request, reply) => {
    const supplied = request.headers.authorization || '', expected = `Bearer ${token}`;
    if (!token || Buffer.byteLength(supplied) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) throw new PortalError(404, 'NOT_FOUND', '页面或接口不存在。');
    const lines = ['# TYPE portal_uptime_seconds gauge', `portal_uptime_seconds ${(Date.now() - started) / 1000}`, '# TYPE portal_maintenance gauge', `portal_maintenance ${maintenance ? 1 : 0}`, '# TYPE portal_http_requests_total counter', ...[...counts].map(([key, value]) => `portal_http_requests_total{${key}} ${value.count}`), '# TYPE portal_http_duration_seconds_total counter', ...[...counts].map(([key, value]) => `portal_http_duration_seconds_total{${key}} ${value.seconds}`)];
    return reply.header('Cache-Control', 'no-store').type('text/plain; version=0.0.4').send(lines.join('\n') + '\n');
  });
}
