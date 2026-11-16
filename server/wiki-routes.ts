import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataId, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { wikiFlags, wikiInvalid, wikiName, wikiObject, wikiIndex, wikiPage, wikiHistory, createWikiPage, editWikiPage, deleteWikiPage } from './wiki';
import { wikiHistoricalBody, restoreWikiHistoricalBody, wikiHistoryBodyFlags, wikiHistoricalSha } from './wiki-history-body';

export function wikiRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const flags = wikiFlags(options.env), historyFlags = wikiHistoryBodyFlags(options.env);
  for (const restore of [false, true]) app.route({ method: restore ? 'POST' : 'GET', url: '/api/portal/v1/repos/:id/wiki/pages/:name/history/' + (restore ? 'restore' : ':commitSha'), bodyLimit: 64 * 1024, handler: async (r) => {
    await options.current(r); if (restore ? !historyFlags.restore : !historyFlags.body) throw new PortalError(503, 'WIKI_DISABLED', '当前环境未开放Wiki历史正文或恢复。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_WIKI', '演示环境不模拟真实Wiki历史。');
    wikiObject(r.query, []); if (!restore && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw wikiInvalid();
    const p = r.params as Record<string, string>, name = wikiName(p.name, restore ? flags.unicodeWrite : flags.unicodeRead), selected = restore ? undefined : wikiHistoricalSha(p.commitSha);
    const c = await MetadataContext.open(adapter, metadataId(p.id), id => options.access(r, id), options.audit, restore);
    return restore ? restoreWikiHistoricalBody(c, name, r.body, flags.unicodeWrite, historyFlags.git) : wikiHistoricalBody(c, name, selected!, flags.unicodeRead, historyFlags.git);
  } });
  for (const suffix of ['', '/:name', '/:name/delete', '/:name/history']) for (const method of (suffix.endsWith('/history') ? ['GET'] : suffix.endsWith('/delete') ? ['POST'] : ['GET', 'POST']) as Array<'GET' | 'POST'>) {
    app.route({ method, url: '/api/portal/v1/repos/:id/wiki/pages' + suffix, bodyLimit: 64 * 1024, handler: async (r, reply) => {
      await options.current(r); if (!flags.read || method === 'POST' && !flags.write || suffix.endsWith('/history') && !flags.history) throw new PortalError(503, 'WIKI_DISABLED', '当前环境未开放此Wiki读取或写入功能。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_WIKI', '演示环境不模拟真实Wiki。');
      wikiObject(r.query, []); if (method === 'GET' && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw wikiInvalid();
      const p = r.params as Record<string, string>, name = suffix ? wikiName(p.name, method === 'GET' ? flags.unicodeRead : flags.unicodeWrite) : '', c = await MetadataContext.open(adapter, metadataId(p.id), id => options.access(r, id), options.audit, false);
      if (suffix.endsWith('/history')) return wikiHistory(c, name, flags.unicodeRead);
      if (method === 'POST' && !suffix) return reply.code(201).send(await createWikiPage(c, r.body, flags.unicodeWrite));
      return method === 'GET' ? suffix ? wikiPage(c, name, flags.unicodeRead) : wikiIndex(c, flags.unicodeRead) : suffix.endsWith('/delete') ? deleteWikiPage(c, name, r.body, flags.unicodeWrite) : editWikiPage(c, name, r.body, flags.unicodeWrite);
    } });
  }
}
