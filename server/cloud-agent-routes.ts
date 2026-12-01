import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { AiConfig } from './ai';
import type { createAiBudget } from './ai-budget';
import type { Collaboration } from './collaboration';
import { digestOf } from './coding-agent';
import { changedCloud, invalidCloud, signedPullEvent } from './cloud-agent-review';
import { cloudAgentService, cloudWebhook, repositoryKey, type CloudConfig } from './cloud-agent-service';
import { CloudAgentStore, type CloudJob } from './cloud-agent-store';
import { missing, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';

function status(job: CloudJob, detail = false) {
  const { id, kind, state, reason, result, created } = job;
  return { id, kind, state, reason, created,
    ...(job.kind === 'issue' ? { number: job.issue.number, baseSha: job.issue.baseSha } :
      { number: job.pull.number, baseSha: job.pull.baseSha, headSha: job.pull.headSha }),
    ...(result?.pullNumber && { pullNumber: result.pullNumber, headSha: result.headSha }),
    ...(result?.reviewId && { reviewId: result.reviewId }),
    ...(detail && job.kind === 'issue' && result && { proposal: result }) };
}

export function cloudAgentRoutes(app: FastifyInstance, adapter: GiteaAdapter, collaboration: Collaboration, config: CloudConfig, options: {
  ai: AiConfig | null; budget: ReturnType<typeof createAiBudget>; aiFetch?: typeof fetch; verifierFetch?: typeof fetch;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  actorBlocked(actor: number): boolean;
  maintenance?: boolean;
}) {
  const db = new CloudAgentStore(config.path, config.key), service = cloudAgentService(adapter, collaboration, db, config, options);
  const root = '/api/portal/v1/repos/:id/cloud-agent';
  const idFor = (request: FastifyRequest) => {
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw missing();
    return Number(id);
  };
  const access = async (request: FastifyRequest) => {
    const id = idFor(request), user = await options.access(request, id);
    const binding = config.configs.get(id);
    if (!binding || user.repo.id !== id || !user.repo.permissions.write || user.repo.archived || user.repo.empty) throw missing();
    return { id, user, binding };
  };
  app.get(root, async request => {
    const { id, user, binding } = await access(request);
    const repository = repositoryKey(user.repo), policy = db.policy(id, repository);
    const draftReady = !!binding.issue && !!binding.draft && !!config.verifier && !!options.ai && binding.tests.length > 0 && user.repo.visibility === 'private' && !user.repo.fork;
    return { policy, mayDelegate: !!binding.issue && policy.issues && !!options.ai,
      isolatedVerification: !!config.verifier && binding.tests.length > 0, draftPublication: policy.drafts && draftReady,
      ...(user.repo.permissions.admin && { mayConfigure: true, issueReady: !!binding.issue && !!options.ai,
        reviewReady: !!binding.review && !!options.ai && user.repo.visibility === 'private', draftReady }),
      items: db.list(id, user.identity.user.id, user.repo.permissions.admin).filter(job => job.repository === repository).map(job => status(job)) };
  });
  app.post(root + '/policy', { bodyLimit: 1024 }, async request => {
    const { id, user, binding } = await access(request);
    if (!user.repo.permissions.admin) throw missing();
    const v = request.body as Record<string, unknown> | null;
    if (!v || !['consent,issues,reviews,revision', 'consent,drafts,issues,reviews,revision'].includes(Object.keys(v).sort().join()) || !Number.isSafeInteger(v.revision) ||
      typeof v.issues !== 'boolean' || typeof v.reviews !== 'boolean' || v.drafts !== undefined && typeof v.drafts !== 'boolean' || v.consent !== true ||
      v.drafts === true && (!v.issues || !binding.draft || !config.verifier || !binding.tests.length || user.repo.visibility !== 'private' || user.repo.fork) ||
      v.issues && (!binding.issue || !options.ai) || v.reviews && (!binding.review || !options.ai || user.repo.visibility !== 'private')) throw invalidCloud();
    return db.setPolicy(id, Number(v.revision), { issues: v.issues, reviews: v.reviews, drafts: v.drafts === true }, repositoryKey(user.repo));
  });
  app.post(root + '/issue-preview', { bodyLimit: 8192 }, async request => {
    const { user } = await access(request);
    const { job: _, ...preview } = await service.prepareIssue(user.identity, user.repo, request.body);
    await access(request);
    return preview;
  });
  app.post(root + '/issues', { bodyLimit: 8192 }, async (request, reply) => {
    const first = await access(request);
    const v = request.body as Record<string, unknown> | null;
    if (!v || Object.keys(v).sort().join() !== 'confirm,preview,selection' || v.confirm !== true || typeof v.preview !== 'string') throw invalidCloud();
    const { job, preview } = await service.prepareIssue(first.user.identity, first.user.repo, v.selection);
    const fresh = await access(request);
    if (preview !== v.preview || first.user.identity.user.id !== fresh.user.identity.user.id ||
      first.user.repo.htmlUrl !== fresh.user.repo.htmlUrl || first.user.repo.ownerId !== fresh.user.repo.ownerId ||
      first.user.repo.createdAt !== fresh.user.repo.createdAt) throw changedCloud();
    const queued = db.enqueue(job, preview);
    return reply.code(202).send(status(queued));
  });
  const selected = async (request: FastifyRequest) => {
    const { id, user } = await access(request);
    const { task } = request.params as { task: string };
    if (!/^[a-f0-9-]{36}$/.test(task)) throw missing();
    const job = db.get(task, id);
    if (!job || job.repository !== repositoryKey(user.repo) ||
      (job.kind === 'issue' ? job.owner !== user.identity.user.id : !user.repo.permissions.admin)) throw missing();
    return job;
  };
  app.get(root + '/tasks/:task', async request => status(await selected(request), true));
  app.post(root + '/tasks/:task/cancel', { bodyLimit: 1024 }, async request => {
    const job = await selected(request);
    if (!db.cancel(job.id, job.repo, job.owner)) throw changedCloud();
    return status(db.get(job.id, job.repo)!);
  });
  if (config.reviews) void app.register(async instance => {
    // Scope byte-preserving JSON parsing to this single endpoint.
    instance.removeContentTypeParser('application/json');
    instance.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
    instance.post(cloudWebhook, { bodyLimit: 1024 * 1024 }, async (request, reply) => {
      const id = idFor(request), configured = config.configs.get(id);
      if (!configured?.review || !configured.webhook || !Buffer.isBuffer(request.body)) throw missing();
      const pull = signedPullEvent(request.body, request.headers['x-gitea-signature'], request.headers['x-gitea-event'], configured.webhook, id);
      const policy = db.policy(id);
      if (!pull || !policy.reviews) return reply.code(204).send();
      const binding = service.binding(id, 'review');
      const current = await service.readBot(id, 'review');
      await service.readPull(current, pull);
      const fresh = db.policy(id, current.repository);
      if (!fresh.reviews) return reply.code(204).send();
      if (fresh.revision !== policy.revision) throw changedCloud();
      db.enqueue({ repo: id, owner: configured.review.id, kind: 'review', repository: current.repository, policy: policy.revision, binding, pull },
        digestOf([current.repository, pull, policy.revision]));
      return reply.code(202).send({ accepted: true });
    });
  });
  let work: Promise<void> | undefined;
  const timer = options.maintenance ? undefined : setInterval(() => {
    if (work) return;
    try {
      const job = db.claim(Date.now(), 5 * 60_000);
      if (job) work = service.dispatch(job).catch(() => app.log.error('cloud agent worker failed; task lease will expire')).finally(() => { work = undefined; });
    } catch { app.log.error('cloud agent could not access its durable queue'); }
  }, 1000);
  timer?.unref();
  app.addHook('onClose', async () => { clearInterval(timer); await work; db.close(); });
}
