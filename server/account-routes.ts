import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { AccountContext, accountId, accountInvalid, accountObject, accountPage, type AccountAudit } from './account';

export function accountNoBody(request: FastifyRequest) {
  if (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined) throw accountInvalid();
}
export function accountRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  flags: { read: boolean; write: boolean }; current(request: FastifyRequest): Promise<Identity>; audit: AccountAudit;
}) {
  const root = '/api/portal/v1/account';
  const context = async (request: FastifyRequest, write = false) => {
    await options.current(request);
    if (!options.flags.read || write && !options.flags.write) throw new PortalError(503, 'ACCOUNT_DISABLED', '当前环境未开放此账户功能。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ACCOUNT', '演示环境不模拟真实账户管理。');
    return AccountContext.open(adapter, () => options.current(request), options.audit);
  };
  app.get(root + '/security', async request => {
    const ctx = await context(request); accountObject(request.query, []); accountNoBody(request); return ctx.security();
  });
  app.get(root + '/profile', async request => {
    const ctx = await context(request); accountObject(request.query, []); accountNoBody(request); return ctx.profile();
  });
  app.patch(root + '/profile', async request => {
    const ctx = await context(request, true); accountObject(request.query, []); return ctx.updateProfile(request.body);
  });
  for (const method of ['GET', 'POST', 'DELETE'] as const) app.route({ method, url: root + '/keys/:kind' + (method === 'DELETE' ? '/:id' : ''), bodyLimit: 64 * 1024, handler: async (request, reply) => {
    const ctx = await context(request, method !== 'GET'), { kind, id } = request.params as { kind: string; id?: string };
    if (kind !== 'ssh' && kind !== 'gpg') throw accountInvalid();
    if (method === 'GET') { accountNoBody(request); return ctx.keys(kind, accountPage(request.query)); }
    accountObject(request.query, []);
    if (method === 'POST') return reply.code(201).send(await ctx.addKey(kind, request.body));
    return ctx.removeKey(kind, accountId(id), request.body);
  } });
}
