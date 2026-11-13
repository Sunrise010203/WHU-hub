import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { issueTemplates } from './issue-templates';
import { issueForms, previewIssueForm } from './issue-forms';
import { submitIssueForm } from './issue-form-submit';
import { markdownIssueTemplates, previewMarkdownIssueTemplate, submitMarkdownIssueTemplate } from './markdown-issue-apply';

export function issueTemplatesRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const enabled = metadataFlag(options.env, 'WEB_ISSUE_TEMPLATES_ENABLED');
  const formsEnabled = metadataFlag(options.env, 'WEB_ISSUE_FORMS_ENABLED');
  const submitEnabled = metadataFlag(options.env, 'WEB_ISSUE_FORM_SUBMIT_ENABLED');
  const markdownEnabled = metadataFlag(options.env, 'WEB_ISSUE_MARKDOWN_APPLY_ENABLED');
  if (markdownEnabled && !enabled) throw new Error('WEB_ISSUE_MARKDOWN_APPLY_ENABLED requires WEB_ISSUE_TEMPLATES_ENABLED=true');
  if (submitEnabled && !formsEnabled) throw new Error('WEB_ISSUE_FORM_SUBMIT_ENABLED requires WEB_ISSUE_FORMS_ENABLED=true');
  if (formsEnabled && !enabled) throw new Error('WEB_ISSUE_FORMS_ENABLED requires WEB_ISSUE_TEMPLATES_ENABLED=true');
  app.get('/api/portal/v1/repos/:id/issue-templates', async r => {
    await options.current(r);
    if (!enabled) throw new PortalError(503, 'ISSUE_TEMPLATES_DISABLED', '当前环境未开放Issue模板目录。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_TEMPLATES', '演示环境不模拟真实Issue模板。');
    metadataInput(r.query, []);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw metadataInvalid();
    const c = await MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), () => {}, false); return issueTemplates(c);
  });
  const context = async (r: FastifyRequest, read: boolean, submit = false) => {
    await options.current(r);
    if (submit && !submitEnabled) throw new PortalError(503, 'ISSUE_FORM_SUBMIT_DISABLED', '当前环境未开放Issue表单提交。');
    if (!formsEnabled) throw new PortalError(503, 'ISSUE_FORMS_DISABLED', '当前环境未开放Issue表单。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_FORMS', '演示环境不模拟真实Issue表单。');
    metadataInput(r.query, []);
    if (read && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
    return MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), submit ? options.audit : () => {}, false);
  };
  app.get('/api/portal/v1/repos/:id/issue-forms', async r => issueForms(await context(r, true)));
  app.post('/api/portal/v1/repos/:id/issue-forms/submit', { bodyLimit: 131072 }, async (r, reply) => reply.code(201).send(await submitIssueForm(await context(r, false, true), r.body)));
  app.post('/api/portal/v1/repos/:id/issue-forms/preview', { bodyLimit: 131072 }, async r => previewIssueForm(await context(r, false), r.body));
  const markdownContext = async (r: FastifyRequest, read: boolean, submit = false) => {
    await options.current(r);
    if (!markdownEnabled) throw new PortalError(503, 'ISSUE_MARKDOWN_APPLY_DISABLED', '当前环境未开放Markdown Issue模板应用。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_MARKDOWN_APPLY', '演示环境不模拟真实Markdown Issue模板应用。');
    metadataInput(r.query, []);
    if (read && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
    return MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), submit ? options.audit : () => {}, false);
  };
  app.get('/api/portal/v1/repos/:id/issue-markdown-templates', async r => markdownIssueTemplates(await markdownContext(r, true)));
  app.post('/api/portal/v1/repos/:id/issue-markdown-templates/preview', { bodyLimit: 131072 }, async r => previewMarkdownIssueTemplate(await markdownContext(r, false), r.body));
  app.post('/api/portal/v1/repos/:id/issue-markdown-templates/submit', { bodyLimit: 131072 }, async (r, reply) => reply.code(201).send(await submitMarkdownIssueTemplate(await markdownContext(r, false, true), r.body)));
}
