import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { SubscriptionContext, subscriptionFlag, subscriptionId, subscriptionInput, subscriptionInvalid, type SubscriptionAccess, type SubscriptionAudit } from './subscriptions';

export function subscriptionRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): ReturnType<SubscriptionAccess>; audit: SubscriptionAudit;
}) {
  const enabled = subscriptionFlag(options.env);
  for (const issue of [false, true]) for (const method of ['GET', 'PUT', 'DELETE'] as const) app.route({ method, url: '/api/portal/v1/repos/:id' + (issue ? '/issues/:number/subscription' : '/subscription'), bodyLimit: 4096, handler: async request => {
    await options.requireUser(request);
    if (!enabled) throw new PortalError(503, 'SUBSCRIPTIONS_DISABLED', '当前环境未开放订阅功能。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_SUBSCRIPTIONS', '演示环境不模拟真实订阅状态。');
    const p = request.params as { id: string; number?: string }, id = subscriptionId(p.id), number = issue ? subscriptionId(p.number) : undefined;
    subscriptionInput(request.query, []);
    if (method === 'PUT' && !issue) { if (subscriptionInput(request.body, ['state']).state !== 'watching') throw subscriptionInvalid(); }
    else if (request.body !== undefined || (method === 'GET' && (Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined))) throw subscriptionInvalid();
    const context = await SubscriptionContext.open(adapter, id, repoId => options.access(request, repoId), options.audit);
    return method === 'GET' ? context.get(number) : context.change(number, method === 'PUT');
  } });
}
