import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { issueRelations, issueGovernance, changeIssueGovernance } from './issue-governance';

export function issueGovernanceRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; requireUser(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const relations = metadataFlag(options.env, 'WEB_ISSUE_RELATIONS_ENABLED'), governance = metadataFlag(options.env, 'WEB_ISSUE_GOVERNANCE_ENABLED');
  for (const suffix of ['relations', 'governance', 'governance/lock', 'governance/pin'] as const) {
    const write = suffix.includes('/');
    app.route({ method: write ? 'POST' : 'GET', url: '/api/portal/v1/repos/:id/issues/:number/' + suffix, bodyLimit: 16 * 1024, handler: async r => {
      await options.requireUser(r);
      if (!(suffix === 'relations' ? relations : governance)) throw new PortalError(503, 'ISSUE_GOVERNANCE_DISABLED', '当前环境未开放此讨论关联或治理模块。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_GOVERNANCE', '演示环境不模拟真实讨论关联或治理操作。');
      metadataInput(r.query, []); if (!write && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
      const p = r.params as Record<string, string>, number = metadataId(p.number), c = await MetadataContext.open(adapter, metadataId(p.id), id => options.access(r, id), options.audit, false);
      return suffix === 'relations' ? issueRelations(c, number) : suffix === 'governance' ? issueGovernance(c, number) : changeIssueGovernance(c, number, suffix === 'governance/lock' ? 'lock' : 'pin', r.body);
    } });
  }
}
