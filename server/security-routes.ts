import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AutomationInfo, ProtectionInput, Repository, SecurityJob } from '../shared/contracts';
import { PortalError, validCommit, validRef, type Identity } from './domain';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { SecurityService } from './security-service';
import { SecurityStore } from './security-store';
import { scanSnapshot } from './security-scanner';

export function securityConfig(env: NodeJS.ProcessEnv, mode: string, origin: string) {
  const dbPath = env.SECURITY_DB_PATH || ':memory:', token = env.AUTOMATION_TOKEN || '', secret = env.AUTOMATION_WEBHOOK_SECRET || '';
  const ids = env.AUTOMATION_REPO_IDS ? env.AUTOMATION_REPO_IDS.split(',') : [];
  if (ids.some(id => !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) || ids.length > 100 || new Set(ids).size !== ids.length) throw new Error('AUTOMATION_REPO_IDS must contain up to 100 unique positive repository IDs');
  if (![undefined, '', 'true', 'false'].includes(env.SECURITY_OSV_ENABLED)) throw new Error('SECURITY_OSV_ENABLED must be true or false');
  const configured = !!(token || secret || ids.length);
  if (configured && (mode !== 'gitea' || !token || /\s/.test(token) || token.length > 4096 || secret.length < 32 || secret.length > 256 || /[\x00-\x1f\x7f]/.test(secret) || !ids.length || dbPath === ':memory:')) throw new Error('Automation requires Gitea, a non-admin token, 32+ character webhook secret, repository allowlist and persistent SECURITY_DB_PATH');
  if (dbPath !== ':memory:') {
    const path = resolve(dbPath);
    for (const dir of ['dist', 'public']) { const rel = relative(resolve(dir), path); if (!rel || (!rel.startsWith('..') && !isAbsolute(rel))) throw new Error('Security database must not be inside a static directory'); }
  }
  return { dbPath, token, secret, ids: ids.map(Number), configured, dependencies: env.SECURITY_OSV_ENABLED === 'true', origin };
}
export function webhookSecret(master: string, repo: number) { return createHmac('sha256', master).update(`luojia-security:${repo}`).digest('hex'); }
export function verifyWebhook(raw: Buffer, signature: unknown, secret: string) {
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  return timingSafeEqual(createHmac('sha256', secret).update(raw).digest(), Buffer.from(signature, 'hex'));
}
const invalid = () => new PortalError(400, 'INVALID_SECURITY', '安全设置参数无效，请检查输入并刷新后重试。');
function number(value: unknown): number { if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw invalid(); return Number(value); }
function body(request: FastifyRequest, keys: string[]): Record<string, unknown> {
  const value = request.body;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
export async function securityRoutes(app: FastifyInstance, adapter: DemoAdapter | GiteaAdapter, env: NodeJS.ProcessEnv, origin: string, options: {
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  fetcher?: typeof fetch;
}) {
  const config = securityConfig(env, adapter instanceof GiteaAdapter ? 'gitea' : 'demo', origin);
  if (config.dbPath !== ':memory:') mkdirSync(dirname(resolve(config.dbPath)), { recursive: true });
  const store = new SecurityStore(config.dbPath), service = new SecurityService(adapter, origin);
  const tasks = new Set<Promise<void>>(); let closed = false;
  const bot: Identity = { user: { id: 0, login: '', name: '' }, accessToken: config.token };
  const contexts = ['luojia/secrets', 'luojia/dependencies'];
  const idFor = (request: FastifyRequest) => number((request.params as { id: string }).id);
  const query = (request: FastifyRequest) => request.query as Record<string, string>;
  async function access(request: FastifyRequest, role?: 'write' | 'admin') {
    const result = await options.access(request, idFor(request));
    if (role && !result.repo.permissions[role]) throw new PortalError(403, 'SECURITY_PERMISSION', '此操作需要项目写入或管理员权限。');
    return result;
  }
  async function botAccess(id: number) {
    if (!config.configured || !config.ids.includes(id) || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'AUTOMATION_DISABLED', '此项目尚未配置获准的自动扫描账号与签名接收。');
    const { data: user } = await adapter.request<{ is_admin?: boolean }>('/api/v1/user', bot);
    if (user.is_admin !== false) throw new PortalError(503, 'AUTOMATION_ADMIN', '自动扫描必须确认使用非站点管理员账号。');
    bot.user = await adapter.currentUser(bot);
    const repo = await adapter.repo(bot, id);
    if (!repo.permissions.write) throw new PortalError(403, 'AUTOMATION_PERMISSION', '扫描账号缺少该项目的状态发布权限。');
    return { identity: bot, repo };
  }
  async function run(job: SecurityJob, verify: () => Promise<{ identity: Identity; repo: Repository }>, retry: boolean) {
    try {
      let current = await verify();
      for (const context of contexts) await service.publish(current.identity, current.repo, job.commitSha, context, 'pending');
      const snapshot = await adapter.snapshot(current.identity, job.repoId, job.commitSha);
      const report = await scanSnapshot(snapshot, job.commitSha, config.dependencies, options.fetcher, async () => { await verify(); });
      current = await verify();
      store.saveReport(job.id, report); store.audit(job.repoId, 'scan.result', current.identity.user.login, job.commitSha, job.id, `secrets:${report.secrets.state};dependencies:${report.dependencies.state}`);
      await service.publish(current.identity, current.repo, job.commitSha, contexts[0], report.secrets.state);
      await service.publish(current.identity, current.repo, job.commitSha, contexts[1], report.dependencies.state);
      store.finish(job);
    } catch {
      // Failed scans must not leave a success behind. No upstream error body or source is persisted.
      try { const current = await verify(); for (const context of contexts) await service.publish(current.identity, current.repo, job.commitSha, context, 'error'); } catch { /* Revoked tokens cannot publish; pending/missing checks remain blocking. */ }
      store.fail(store.get(job.id)!, retry);
    }
  }
  function track(work: Promise<void>) { tasks.add(work); void work.then(() => tasks.delete(work), () => tasks.delete(work)); return work; }
  const timer = setInterval(() => {
    if (closed || !config.configured) return;
    try { while (tasks.size < 2) { const job = store.claim(); if (!job) break; track(run(job, () => botAccess(job.repoId), true)); } } catch { app.log.error('Security queue unavailable; no scan accepted or successful status published.'); }
  }, 500);
  timer.unref();
  app.addHook('onClose', async () => { closed = true; clearInterval(timer); await Promise.allSettled([...tasks]); store.close(); });
  const root = '/api/portal/v1/repos/:id/security';
  app.get(`${root}/info`, async request => {
    const { repo } = await access(request);
    return { configured: config.configured, allowed: config.configured && config.ids.includes(repo.id), persistent: config.dbPath !== ':memory:', dependencyQueries: config.dependencies, receiver: service.receiver(repo.id) } satisfies AutomationInfo;
  });
  app.get(`${root}/checks`, async request => { const { identity, repo } = await access(request); return service.checks(identity, repo, validCommit(query(request).commit)); });
  app.get(`${root}/gate`, async request => { const { identity, repo } = await access(request); return service.gate(identity, repo, validCommit(query(request).commit), validRef(query(request).branch)); });
  app.get(`${root}/jobs`, async request => { const { repo } = await access(request); return { items: store.jobs(repo.id) }; });
  app.get(`${root}/audit`, async request => { const { repo } = await access(request, 'admin'), page = number(query(request).page || '1'); if (page > 10000) throw invalid(); return { ...store.events(repo.id, page), page }; });
  app.post(`${root}/scan`, async (request, reply) => {
    const { identity, repo } = await access(request, 'write'), input = body(request, ['commit', 'consentDependencies']);
    const sha = validCommit(input.commit);
    if (input.consentDependencies !== true && config.dependencies) throw new PortalError(400, 'DEPENDENCY_CONSENT', '请确认同意将锁定依赖的包名、版本和生态发送至 OSV。');
    if (tasks.size >= 2) throw new PortalError(429, 'SCAN_BUSY', '当前已有两个扫描任务，请稍后重试。');
    // Validate the immutable revision before accepting a job or publishing statuses.
    await adapter.tree(identity, repo.id, sha, '');
    if (tasks.size >= 2) throw new PortalError(429, 'SCAN_BUSY', '当前已有两个扫描任务，请稍后重试。');
    const result = store.enqueue(repo.id, sha, 'manual', identity.user.login), job = store.claim(result.job.id);
    if (job) await track(run(job, () => access(request, 'write'), false));
    return reply.code(job ? 200 : 202).send(store.get(result.job.id));
  });
  app.get(`${root}/protections`, async request => { const { identity, repo } = await access(request, 'admin'); return { items: await service.protections(identity, repo) }; });
  for (const method of ['PUT', 'DELETE'] as const) app.route({ method, url: `${root}/protection`, handler: async request => {
    const { identity, repo } = await access(request, 'admin'), input = body(request, ['branch', 'contexts', 'approvals', 'expected']);
    const branch = validRef(input.branch);
    if (input.expected !== null && (typeof input.expected !== 'string' || !/^[a-f0-9]{64}$/.test(input.expected))) throw invalid();
    const contexts = input.contexts;
    if (!Array.isArray(contexts) || !contexts.length || contexts.length > 20 || new Set(contexts).size !== contexts.length || contexts.some(c => typeof c !== 'string' || !c.trim() || c.length > 100 || /[\x00-\x1f\x7f*?\[\]]/.test(c)) || !Number.isInteger(input.approvals) || Number(input.approvals) < 0 || Number(input.approvals) > 6) throw invalid();
    await service.protect(identity, repo, { branch, contexts, approvals: Number(input.approvals), expected: input.expected } as ProtectionInput, method === 'DELETE');
    store.audit(repo.id, method === 'DELETE' ? 'protection.deleted' : 'protection.saved', identity.user.login, '', null, branch);
    return { ok: true };
  } });
  app.get(`${root}/hooks`, async request => { const { identity, repo } = await access(request, 'admin'); return { items: await service.hooks(identity, repo) }; });
  app.post(`${root}/hooks`, async request => {
    const { identity, repo } = await access(request, 'admin'), input = body(request, ['confirm', 'consentDependencies']);
    if (input.confirm !== true || config.dependencies && input.consentDependencies !== true) throw invalid();
    await botAccess(repo.id);
    await service.installHook(identity, repo, webhookSecret(config.secret, repo.id));
    store.audit(repo.id, 'webhook.installed', identity.user.login); return { ok: true };
  });
  app.delete(`${root}/hooks/:hook`, async request => {
    const { identity, repo } = await access(request, 'admin'), id = number((request.params as { hook: string }).hook);
    await service.deleteHook(identity, repo, id); store.audit(repo.id, 'webhook.deleted', identity.user.login, '', null, String(id)); return { ok: true };
  });
  await app.register(async scope => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 256 * 1024 }, (_request, bytes, done) => done(null, bytes));
    scope.post('/hooks/gitea/:id', { bodyLimit: 256 * 1024 }, async (request, reply) => {
      const id = idFor(request), raw = request.body;
      if (!config.configured || !config.ids.includes(id) || !Buffer.isBuffer(raw) || !verifyWebhook(raw, request.headers['x-gitea-signature'], webhookSecret(config.secret, id))) throw new PortalError(401, 'WEBHOOK_SIGNATURE', 'Webhook 签名或项目授权无效。');
      const event = request.headers['x-gitea-event'], delivery = request.headers['x-gitea-delivery'];
      if (typeof event !== 'string' || !['push', 'pull_request', 'ping'].includes(event) || typeof delivery !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(delivery)) throw invalid();
      let payload: Record<string, any>; try { payload = JSON.parse(raw.toString('utf8')); } catch { throw invalid(); }
      if (!payload || payload.repository?.id !== id) throw invalid();
      let sha = '';
      if (event === 'push' && payload.deleted !== true && payload.after !== '0'.repeat(40)) {
        if (typeof payload.ref !== 'string' || !payload.ref.startsWith('refs/heads/')) throw invalid(); validRef(payload.ref.slice(11)); sha = validCommit(payload.after);
      } else if (event === 'pull_request' && ['opened', 'reopened', 'synchronized', 'synchronize'].includes(payload.action)) {
        if (payload.pull_request?.head?.repo?.id !== id) { store.audit(id, 'webhook.ignored', 'gitea', '', null, '跨仓库 PR 未自动读取，请人工核对 head 仓库授权。'); return { ignored: true }; }
        sha = validCommit(payload.pull_request.head.sha);
      }
      if (!sha) { store.audit(id, 'webhook.ignored', 'gitea', '', null, event); return { ignored: true }; }
      const result = store.enqueue(id, sha, 'webhook', 'gitea', { id: delivery, event, digest: createHash('sha256').update(raw).digest('hex') });
      return reply.code(202).send({ accepted: true, duplicate: result.duplicate, jobId: result.job.id });
    });
  });
  return { service, store, async guard(identity: Identity, repo: Repository, sha: string, branch: string) {
    const gate = await service.gate(identity, repo, sha, branch);
    if (gate.blocked) { store.audit(repo.id, 'merge.blocked', identity.user.login, sha, null, gate.missing.join(',').slice(0, 1000)); throw new PortalError(409, 'CHECKS_REQUIRED', '必需检查尚未全部成功，不能合并。请检查最新提交的 CI 和扫描状态。'); }
  } };
}
