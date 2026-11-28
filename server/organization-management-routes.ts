import type { FastifyInstance, FastifyRequest } from 'fastify';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { GiteaAdapter } from './gitea';
import type { DemoAdapter } from './demo';
import { missing, PortalError, type Identity } from './domain';
import { OrganizationInvitations } from './organization-invitations';
import { OrganizationManagement, orgBody, orgId } from './organization-management';
import { organizationLabelRoutes } from './organization-label-routes';

export function organizationManagementRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { enabled: boolean; env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; audit(event: string, actor: number, detail: string): void }) {
  organizationLabelRoutes(app, adapter, options);
  let store: OrganizationInvitations | undefined;
  if (options.enabled && adapter instanceof GiteaAdapter) {
    const file = options.env.ORGANIZATION_DB_PATH || (options.env.NODE_ENV === 'test' ? ':memory:' : path.resolve('.runtime/organization-invitations.sqlite'));
    if (options.env.NODE_ENV === 'production' && (!options.env.ORGANIZATION_DB_PATH || file === ':memory:' || !path.isAbsolute(file))) throw Error('Production organization writes require an absolute persistent ORGANIZATION_DB_PATH');
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    store = new OrganizationInvitations(file, adapter.config.giteaUrl); app.addHook('onClose', async () => store?.close());
  }
  const id = (value: string) => { if (!/^[1-9]\d*$/.test(value)) throw new PortalError(400, 'INVALID_ORGANIZATION_REQUEST', '编号无效。'); return orgId(Number(value)); };
  type Context = { current: () => Promise<Identity>; actor: { id: number; login: string }; native: GiteaAdapter; invitations: OrganizationInvitations };
  const register = (method: 'GET' | 'POST', url: string, handler: (r: FastifyRequest, c: Context, p: Record<string, string>, page: number) => Promise<unknown>) => app.route({ method, url: '/api/portal/v1' + url, bodyLimit: 32 * 1024, handler: async request => {
    const first = await options.current(request), actor = { id: first.user.id, login: first.user.login };
    if (!options.enabled) throw new PortalError(503, 'ORGANIZATION_WRITE_DISABLED', '当前环境未开放组织写管理。');
    if (!(adapter instanceof GiteaAdapter) || !store) throw new PortalError(422, 'UNSUPPORTED_ORGANIZATION_WRITE', '演示环境不模拟真实组织写管理。');
    const current = async () => { const identity = await options.current(request); if (identity.user.id !== actor.id || identity.user.login !== actor.login) throw missing(); return identity; };
    if (method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw new PortalError(400, 'INVALID_ORGANIZATION_REQUEST', '读取不接受请求正文。');
    const query = orgBody(request.query, method === 'GET' ? url === '/org-invitations' ? ['page', 'view'] : url.endsWith('/manage') || url === '/org-invitations/:invitationId' ? [] : ['page'] : []), page = query.page === undefined ? 1 : id(String(query.page)); if (page > 10000) throw new PortalError(400, 'INVALID_ORGANIZATION_REQUEST', '页码无效。');
    const result = await handler(request, { current, actor, native: adapter, invitations: store }, request.params as Record<string, string>, page);
    try {
      await current();
      if (method === 'POST') options.audit('organization.' + url.split('/').filter(Boolean).at(-1), actor.id, JSON.stringify({ org: (request.params as any)?.org, invitation: (request.params as any)?.invitationId }));
    } catch (error) {
      // A successful handler may already have changed native membership or the invitation journal.
      if (method === 'POST') throw new PortalError(409, 'ORGANIZATION_WRITE_UNCERTAIN', '组织操作可能已经生效，请恢复原身份后只读核对原目标，不要重复提交。');
      throw error;
    }
    return result;
  } });
  const open = (c: Context, org: string) => OrganizationManagement.open(c.native, c.current, org);
  register('POST', '/orgs', (r, c) => OrganizationManagement.create(c.native, c.current, r.body));
  register('GET', '/orgs/:org/manage', async (_r, c, p) => ({ org: (await open(c, p.org)).org }));
  for (const kind of ['teams', 'members', 'repos'] as const) register('GET', `/orgs/:org/manage/${kind}`, async (_r, c, p, page) => (await open(c, p.org)).page(kind, page));
  for (const kind of ['members', 'repos'] as const) register('GET', `/orgs/:org/teams/:teamId/${kind}`, async (_r, c, p, page) => (await open(c, p.org)).teamPage(id(p.teamId), kind, page));
  register('POST', '/orgs/:org/teams', async (r, c, p) => (await open(c, p.org)).createTeam(r.body));
  register('POST', '/orgs/:org/teams/:teamId/role', async (r, c, p) => (await open(c, p.org)).teamRole(id(p.teamId), r.body));
  register('POST', '/orgs/:org/members/role', async (r, c, p) => (await open(c, p.org)).memberRole(r.body));
  register('POST', '/orgs/:org/members/remove', async (r, c, p) => (await open(c, p.org)).removeMember(r.body));
  register('POST', '/orgs/:org/teams/:teamId/members/remove', async (r, c, p) => (await open(c, p.org)).removeMember(r.body, id(p.teamId)));
  register('POST', '/orgs/:org/teams/:teamId/binding', async (r, c, p) => (await open(c, p.org)).binding(id(p.teamId), r.body));
  register('POST', '/orgs/:org/invitations', async (r, c, p) => (await open(c, p.org)).invite(r.body, c.invitations));
  register('GET', '/org-invitations', async (r, c, _p, page) => {
    const view = (r.query as any).view ?? 'received'; if (!['sent', 'received'].includes(view)) throw new PortalError(400, 'INVALID_ORGANIZATION_REQUEST', '邀请筛选无效。');
    const result = c.invitations.list(c.actor.id, view === 'sent', page);
    if (view === 'sent') for (const org of new Set(result.items.map(i => i.org.login))) await open(c, org);
    return result;
  });
  register('GET', '/org-invitations/:invitationId', async (_r, c, p) => {
    const item = c.invitations.get(p.invitationId); if (!item) throw missing();
    if (item.recipient.id === c.actor.id && item.recipient.login === c.actor.login) return item;
    if (item.issuer.id !== c.actor.id || item.issuer.login !== c.actor.login) throw missing();
    await open(c, item.org.login); return item;
  });
  for (const action of ['accept', 'decline', 'cancel', 'apply', 'reconcile'] as const) register('POST', `/org-invitations/:invitationId/${action}`, async (r, c, p) => {
    const body = orgBody(r.body, ['confirm']); if (body.confirm !== true || !/^[0-9a-f-]{36}$/.test(p.invitationId)) throw new PortalError(400, 'INVALID_ORGANIZATION_REQUEST', '邀请确认无效。');
    const item = c.invitations.get(p.invitationId); if (!item) throw missing();
    if (action === 'accept' || action === 'decline') {
      if (item.recipient.id !== c.actor.id || item.recipient.login !== c.actor.login || item.state !== 'pending') throw missing();
      return c.invitations.transition(item.id, 'pending', action === 'accept' ? 'accepted' : 'declined');
    }
    if (item.issuer.id !== c.actor.id || item.issuer.login !== c.actor.login) throw missing();
    if (action === 'cancel') {
      if (!['pending', 'accepted'].includes(item.state)) throw new PortalError(409, 'INVITATION_CONTEXT_CHANGED', '已派发的加入操作只能只读核对。');
      return c.invitations.transition(item.id, item.state, 'cancelled');
    }
    return (await open(c, item.org.login)).applyInvitation(item, c.invitations, action === 'reconcile');
  });
}

