import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { SocialContext, socialFlags, socialInvalid, socialLogin, socialObject, socialPage, repositoryStar, changeRepositoryStar } from './social';
import { createHash } from 'node:crypto';
import { socialCounts } from './social-counts';
import { publicSocialList } from './public-social-lists';
import { publicActivity } from './public-activity';

export function socialRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const flags = socialFlags(options.env);
  const activity = metadataFlag(options.env, 'WEB_PUBLIC_ACTIVITY_ENABLED');
  if (activity && !flags.read) throw Error('WEB_PUBLIC_ACTIVITY_ENABLED requires WEB_SOCIAL_ENABLED=true');
  app.get('/api/portal/v1/social/users/:login/activity', async r => {
    await options.current(r);
    if (!activity) throw new PortalError(503, 'PUBLIC_ACTIVITY_DISABLED', '当前环境未开放公开用户动态。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_PUBLIC_ACTIVITY', '演示环境不模拟真实公开动态。');
    const page = socialPage(r.query), login = socialLogin((r.params as { login: string }).login);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw socialInvalid();
    return publicActivity(adapter, () => options.current(r), id => options.access(r, id), login, page);
  });
  const publicLists = metadataFlag(options.env, 'WEB_SOCIAL_PUBLIC_LISTS_ENABLED');
  if (publicLists && !flags.lists) throw Error('WEB_SOCIAL_PUBLIC_LISTS_ENABLED requires WEB_SOCIAL_LISTS_ENABLED=true');
  for (const kind of ['following', 'followers'] as const) app.get('/api/portal/v1/social/users/:login/' + kind, async r => {
    await options.current(r);
    if (!publicLists) throw new PortalError(503, 'PUBLIC_SOCIAL_LISTS_DISABLED', '当前环境未开放他人公开关系列表。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_SOCIAL', '演示环境不模拟真实公开关系列表。');
    const page = socialPage(r.query), login = socialLogin((r.params as { login: string }).login);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw socialInvalid();
    return publicSocialList(adapter, () => options.current(r), login, kind, page);
  });
  const counts = metadataFlag(options.env, 'WEB_SOCIAL_COUNTS_ENABLED');
  if (counts && !flags.lists) throw Error('WEB_SOCIAL_COUNTS_ENABLED requires WEB_SOCIAL_LISTS_ENABLED=true');
  const publicCounts = metadataFlag(options.env, 'WEB_SOCIAL_PUBLIC_COUNTS_ENABLED');
  if (publicCounts && (!publicLists || !counts)) throw Error('WEB_SOCIAL_PUBLIC_COUNTS_ENABLED requires WEB_SOCIAL_PUBLIC_LISTS_ENABLED=true and WEB_SOCIAL_COUNTS_ENABLED=true');
  app.get('/api/portal/v1/social/users/:login/counts', async r => {
    await options.current(r);
    if (!publicCounts) throw new PortalError(503, 'PUBLIC_SOCIAL_COUNTS_DISABLED', '当前环境未开放他人公开关系计数。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_SOCIAL', '演示环境不模拟真实公开关系计数。');
    socialObject(r.query, []); const login = socialLogin((r.params as { login: string }).login);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw socialInvalid();
    return socialCounts(adapter, () => options.current(r), login);
  });
  app.get('/api/portal/v1/social/counts', async r => {
    await options.current(r);
    if (!counts) throw new PortalError(503, 'SOCIAL_COUNTS_DISABLED', '当前环境未开放本人公开关系计数。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_SOCIAL', '演示环境不模拟真实关系计数。');
    socialObject(r.query, []);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw socialInvalid();
    return socialCounts(adapter, () => options.current(r));
  });
  for (const kind of ['following', 'followers'] as const) app.get('/api/portal/v1/social/' + kind, async r => {
    await options.current(r);
    if (!flags.lists) throw new PortalError(503, 'SOCIAL_DISABLED', '当前环境未开放此社交列表功能。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_SOCIAL', '演示环境不模拟真实关注列表。');
    const page = socialPage(r.query);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw socialInvalid();
    const c = await SocialContext.open(adapter, () => options.current(r), options.audit); return c.list(kind, page);
  });
  for (const target of ['repos/:id/star', 'social/users/:login', 'social/following/:login']) for (const method of (target.includes('/users/') ? ['GET'] : ['GET', 'POST']) as Array<'GET' | 'POST'>) {
    app.route({ method, url: '/api/portal/v1/' + target, bodyLimit: 16 * 1024, handler: async r => {
      const identity = await options.current(r);
      if (!(adapter instanceof GiteaAdapter) && target.startsWith('repos/') && options.env.LOCAL_DEMO_STAR_ENABLED === 'true') {
        const id = metadataId((r.params as Record<string, string>).id);
        socialObject(r.query, []);
        await adapter.repo(identity, id);
        const login = identity.user.login;
        const starred = adapter.starred.get(login)?.has(id) === true;
        const revision = createHash('sha256').update(JSON.stringify([login, id, starred])).digest('hex');
        if (method === 'GET') return { repoId: id, starred, revision, nonAtomic: true };
        const input = socialObject(r.body, ['expectedRevision', 'confirm', 'nonAtomic', 'starred']);
        if (input.confirm !== true || input.nonAtomic !== true || typeof input.starred !== 'boolean') throw socialInvalid();
        if (input.expectedRevision !== revision || input.starred === starred) throw new PortalError(409, 'SOCIAL_CHANGED', '收藏状态已变化，请重新读取。');
        const result = await adapter.setStar(identity, id, input.starred);
        return { repoId: id, starred: result, revision: createHash('sha256').update(JSON.stringify([login, id, result])).digest('hex'), nonAtomic: true };
      }
      if (!flags.read || method === 'POST' && !flags.write) throw new PortalError(503, 'SOCIAL_DISABLED', '当前环境未开放此社交读取或写入功能。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_SOCIAL', '演示环境不模拟真实Star、关注或用户资料。');
      socialObject(r.query, []); if (method === 'GET' && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw socialInvalid();
      const p = r.params as Record<string, string>;
      if (target.startsWith('repos/')) { const c = await MetadataContext.open(adapter, metadataId(p.id), id => options.access(r, id), options.audit, false); return method === 'GET' ? repositoryStar(c) : changeRepositoryStar(c, r.body); }
      const login = socialLogin(p.login), c = await SocialContext.open(adapter, () => options.current(r), options.audit);
      return target.includes('/users/') ? c.profile(login) : method === 'GET' ? c.following(login) : c.changeFollowing(login, r.body);
    } });
  }
}
