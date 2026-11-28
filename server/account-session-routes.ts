import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AccountSession, AccountSessionState } from '../shared/account';
import { PortalError, type Identity } from './domain';
import { accountInvalid, accountObject, accountPage, type AccountAudit } from './account';
import { accountNoBody } from './account-routes';
import { requireManagementGrant } from './management-auth';
import type { PortalSessionProof, PortalSessionStore } from './account-session-store';

export interface AccountSessionRecord { id: string; managementId: string; createdAt: number; expiresAt: number; identity?: Identity }
export function accountSessionRoutes(app: FastifyInstance, options: {
  supported: boolean; flags: { read: boolean; write: boolean }; sessions: Map<string, AccountSessionRecord>;
  session(request: FastifyRequest): AccountSessionRecord; current(request: FastifyRequest): Promise<Identity>; audit: AccountAudit;
  shared?: { store: PortalSessionStore; proof(session: AccountSessionRecord): PortalSessionProof; clearCurrent(reply: FastifyReply): void };
}) {
  const root = '/api/portal/v1/account/sessions';
  const context = async (request: FastifyRequest, write = false) => {
    const identity = await options.current(request);
    if (!options.flags.read || write && !options.flags.write) throw new PortalError(503, 'ACCOUNT_DISABLED', '当前环境未开放此账户功能。');
    if (!options.supported) throw new PortalError(422, 'UNSUPPORTED_ACCOUNT', '演示环境不模拟真实账户管理。');
    requireManagementGrant(identity, 'write:user');
    const session = options.session(request), now = Date.now();
    const own = [...options.sessions.values()].filter(s => s.identity?.user.id === identity.user.id && s.expiresAt > now);
    return { identity, session, own };
  };
  app.get(root, async request => {
    const { identity, session, own } = await context(request), page = accountPage(request.query); accountNoBody(request);
    if (options.shared) {
      const result = options.shared.store.list(identity.user.id, page);
      const items: AccountSession[] = result.items.map(s => ({ id: s.managementId, createdAt: new Date(s.createdAt).toISOString(), expiresAt: new Date(s.expiresAt).toISOString(), current: s.managementId === session.managementId }));
      return { items, page, hasMore: result.hasMore };
    }
    own.sort((a, b) => b.createdAt - a.createdAt || a.managementId.localeCompare(b.managementId));
    const items: AccountSession[] = own.slice((page - 1) * 20, page * 20).map(s => ({ id: s.managementId, createdAt: new Date(s.createdAt).toISOString(), expiresAt: new Date(s.expiresAt).toISOString(), current: s === session }));
    return { items, page, hasMore: own.length > page * 20 };
  });
  app.get(root + '/:id', async (request): Promise<AccountSessionState> => {
    const { identity, session } = await context(request); accountObject(request.query, []); accountNoBody(request);
    const { id } = request.params as { id: string }; if (!/^[A-Za-z0-9_-]{32}$/.test(id)) throw accountInvalid();
    if (!options.shared) throw new PortalError(503, 'SHARED_SESSIONS_DISABLED', '当前环境未开放共享会话状态查询。');
    const value = options.shared.store.get(identity.user.id, id);
    return { id: value.managementId, createdAt: new Date(value.createdAt).toISOString(), expiresAt: new Date(value.expiresAt).toISOString(), current: value.managementId === session.managementId,
      status: value.revokedAt !== null ? 'revoked' : value.expiresAt <= Date.now() ? 'expired' : 'active', revokedAt: value.revokedAt === null ? null : new Date(value.revokedAt).toISOString() };
  });
  for (const others of [false, true]) app.route({ method: others ? 'POST' : 'DELETE', url: root + (others ? '/revoke-others' : '/:id'), handler: async (request, reply) => {
    const { identity, session, own } = await context(request, true); accountObject(request.query, []);
    if (accountObject(request.body, ['confirm']).confirm !== true) throw accountInvalid();
    const id = (request.params as { id?: string }).id;
    if (!others && (typeof id !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(id))) throw accountInvalid();
    if (options.shared) {
      const result = options.shared.store.revoke(options.shared.proof(session), others ? { others: true } : { id: id! });
      const targets = own.filter(s => others ? s !== session : s.managementId === id);
      for (const target of targets) { options.sessions.delete(target.id); target.identity = undefined; }
      if (result.currentRevoked) options.shared.clearCurrent(reply);
      return result;
    }
    const targets = others ? own.filter(s => s !== session) : own.filter(s => s.managementId === id);
    if (!others && !targets.length) throw new PortalError(404, 'NOT_FOUND', '会话不存在或不可管理。');
    options.audit('account.sessions.revoked', identity.user.id, `count:${targets.length};current:${targets.includes(session)}`);
    for (const target of targets) { options.sessions.delete(target.id); target.identity = undefined; }
    return { revoked: targets.length, currentRevoked: targets.includes(session) };
  } });
}
