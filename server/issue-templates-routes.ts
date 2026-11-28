import { issueTemplateConfig } from './issue-template-config';
import { issueTemplateSources } from './issue-template-sources';
import { previewTemplateManagement, submitTemplateManagement } from './issue-template-management';
import { templateGitConfig } from './issue-template-git';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { issueTemplates, selectIssueTemplate } from './issue-templates';
import { issueForms, previewIssueForm } from './issue-forms';
import { submitIssueForm } from './issue-form-submit';
import { markdownIssueTemplates, previewMarkdownIssueTemplate, submitMarkdownIssueTemplate } from './markdown-issue-apply';
import { previewTemplateMetadata, submitTemplateMetadata } from './template-metadata';

export function issueTemplatesRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const enabled = metadataFlag(options.env, 'WEB_ISSUE_TEMPLATES_ENABLED');
  const sourcesEnabled = metadataFlag(options.env, 'WEB_ISSUE_TEMPLATE_SOURCES_ENABLED');
  const projectionEnabled = metadataFlag(options.env, 'WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED');
  if (projectionEnabled && !sourcesEnabled) throw new Error('WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED requires WEB_ISSUE_TEMPLATE_SOURCES_ENABLED=true');
  if (sourcesEnabled && !enabled) throw new Error('WEB_ISSUE_TEMPLATE_SOURCES_ENABLED requires WEB_ISSUE_TEMPLATES_ENABLED=true');
  const managementEnabled = metadataFlag(options.env, 'WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED'), managementGit = templateGitConfig(options.env);
  if (managementEnabled && !sourcesEnabled) throw new Error('WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED requires WEB_ISSUE_TEMPLATE_SOURCES_ENABLED=true');
  const configEnabled = metadataFlag(options.env, 'WEB_ISSUE_TEMPLATE_CONFIG_ENABLED');
  if (configEnabled && !enabled) throw new Error('WEB_ISSUE_TEMPLATE_CONFIG_ENABLED requires WEB_ISSUE_TEMPLATES_ENABLED=true');
  const formsEnabled = metadataFlag(options.env, 'WEB_ISSUE_FORMS_ENABLED');
  const presentationEnabled = metadataFlag(options.env, 'WEB_ISSUE_FORM_PRESENTATION_ENABLED');
  if (presentationEnabled && !formsEnabled) throw new Error('WEB_ISSUE_FORM_PRESENTATION_ENABLED requires WEB_ISSUE_FORMS_ENABLED=true');
  const submitEnabled = metadataFlag(options.env, 'WEB_ISSUE_FORM_SUBMIT_ENABLED');
  const markdownEnabled = metadataFlag(options.env, 'WEB_ISSUE_MARKDOWN_APPLY_ENABLED');
  const metadataEnabled = metadataFlag(options.env, 'WEB_ISSUE_TEMPLATE_METADATA_ENABLED');
  if (metadataEnabled && (!enabled || !submitEnabled && !markdownEnabled)) throw new Error('WEB_ISSUE_TEMPLATE_METADATA_ENABLED requires templates and form submission or Markdown application');
  if (markdownEnabled && !enabled) throw new Error('WEB_ISSUE_MARKDOWN_APPLY_ENABLED requires WEB_ISSUE_TEMPLATES_ENABLED=true');
  if (submitEnabled && !formsEnabled) throw new Error('WEB_ISSUE_FORM_SUBMIT_ENABLED requires WEB_ISSUE_FORMS_ENABLED=true');
  if (formsEnabled && !enabled) throw new Error('WEB_ISSUE_FORMS_ENABLED requires WEB_ISSUE_TEMPLATES_ENABLED=true');
  app.get('/api/portal/v1/repos/:id/issue-templates', async r => {
    await options.current(r);
    if (!enabled) throw new PortalError(503, 'ISSUE_TEMPLATES_DISABLED', '当前环境未开放Issue模板目录。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_TEMPLATES', '演示环境不模拟真实Issue模板。');
    metadataInput(r.query, []);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw metadataInvalid();
    const c = await MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), () => {}, false, { templateProjection: projectionEnabled }); return issueTemplates(c);
  });
  app.get('/api/portal/v1/repos/:id/issue-template-selection', async r => {
    await options.current(r);
    if (!projectionEnabled) throw new PortalError(503, 'TEMPLATE_PROJECTION_DISABLED', '当前环境未开放完整模板选择。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_TEMPLATES', '演示环境不模拟真实Issue模板。');
    const query = metadataInput(r.query, ['fileName']);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw metadataInvalid();
    const c = await MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), () => {}, false, { templateProjection: true });
    return selectIssueTemplate(c, query.fileName);
  });
  for (const action of ['preview', 'submit'] as const) app.post('/api/portal/v1/repos/:id/issue-template-management/' + action, { bodyLimit: 131072 }, async r => {
    await options.current(r);
    if (!managementEnabled) throw new PortalError(503, 'ISSUE_TEMPLATE_MANAGEMENT_DISABLED', '当前环境未开放Issue模板管理。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_TEMPLATE_MANAGEMENT', '演示环境不模拟真实模板管理。');
    metadataInput(r.query, []);
    const c = await MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), options.audit, true, { templateProjection: projectionEnabled });
    return action === 'preview' ? previewTemplateManagement(c, r.body) : submitTemplateManagement(c, r.body, managementGit);
  });
  app.get('/api/portal/v1/repos/:id/issue-template-sources', async r => {
    await options.current(r);
    if (!sourcesEnabled) throw new PortalError(503, 'ISSUE_TEMPLATE_SOURCES_DISABLED', '当前环境未开放Issue模板源快照。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_TEMPLATE_SOURCES', '演示环境不模拟真实Issue模板源。');
    metadataInput(r.query, []);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw metadataInvalid();
    const c = await MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), () => {}, false, { templateProjection: projectionEnabled }); return issueTemplateSources(c);
  });
  app.get('/api/portal/v1/repos/:id/issue-template-config', async r => {
    await options.current(r);
    if (!configEnabled) throw new PortalError(503, 'ISSUE_TEMPLATE_CONFIG_DISABLED', '当前环境未开放Issue模板配置。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_TEMPLATE_CONFIG', '演示环境不模拟真实Issue模板配置。');
    metadataInput(r.query, []);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw metadataInvalid();
    const c = await MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), () => {}, false, { templateProjection: projectionEnabled }); return issueTemplateConfig(c);
  });
  const context = async (r: FastifyRequest, read: boolean, submit = false) => {
    await options.current(r);
    if (submit && !submitEnabled) throw new PortalError(503, 'ISSUE_FORM_SUBMIT_DISABLED', '当前环境未开放Issue表单提交。');
    if (!formsEnabled) throw new PortalError(503, 'ISSUE_FORMS_DISABLED', '当前环境未开放Issue表单。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_FORMS', '演示环境不模拟真实Issue表单。');
    metadataInput(r.query, []);
    if (read && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
    return MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), submit ? options.audit : () => {}, false, { templateProjection: projectionEnabled });
  };
  app.get('/api/portal/v1/repos/:id/issue-forms', async r => issueForms(await context(r, true), presentationEnabled));
  app.post('/api/portal/v1/repos/:id/issue-forms/submit', { bodyLimit: 131072 }, async (r, reply) => reply.code(201).send(await submitIssueForm(await context(r, false, true), r.body, presentationEnabled)));
  app.post('/api/portal/v1/repos/:id/issue-forms/preview', { bodyLimit: 131072 }, async r => previewIssueForm(await context(r, false), r.body, presentationEnabled));
  const markdownContext = async (r: FastifyRequest, read: boolean, submit = false) => {
    await options.current(r);
    if (!markdownEnabled) throw new PortalError(503, 'ISSUE_MARKDOWN_APPLY_DISABLED', '当前环境未开放Markdown Issue模板应用。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_MARKDOWN_APPLY', '演示环境不模拟真实Markdown Issue模板应用。');
    metadataInput(r.query, []);
    if (read && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
    return MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), submit ? options.audit : () => {}, false, { templateProjection: projectionEnabled });
  };
  app.get('/api/portal/v1/repos/:id/issue-markdown-templates', async r => markdownIssueTemplates(await markdownContext(r, true)));
  app.post('/api/portal/v1/repos/:id/issue-markdown-templates/preview', { bodyLimit: 131072 }, async r => previewMarkdownIssueTemplate(await markdownContext(r, false), r.body));
  app.post('/api/portal/v1/repos/:id/issue-markdown-templates/submit', { bodyLimit: 131072 }, async (r, reply) => reply.code(201).send(await submitMarkdownIssueTemplate(await markdownContext(r, false, true), r.body)));
  for (const action of ['preview', 'submit'] as const) app.post('/api/portal/v1/repos/:id/issue-template-metadata/' + action, { bodyLimit: 131072 }, async (r, reply) => {
    await options.current(r);
    if (!metadataEnabled) throw new PortalError(503, 'ISSUE_TEMPLATE_METADATA_DISABLED', '当前环境未开放模板元数据应用。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_TEMPLATE_METADATA', '演示环境不模拟真实模板元数据应用。');
    metadataInput(r.query, []); const v = metadataInput(r.body, ['format', 'fileName', 'templateRevision', 'title', 'body', 'answers', ...(action === 'submit' ? ['expectedRevision', 'confirm', 'nonAtomic'] : [])]);
    if (v.format !== 'form' && v.format !== 'markdown') throw metadataInvalid();
    if (v.format === 'form' ? !submitEnabled : !markdownEnabled) throw new PortalError(503, 'ISSUE_TEMPLATE_METADATA_DISABLED', '当前环境未开放此模板格式提交。');
    const c = await MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), options.audit, true, { templateProjection: projectionEnabled });
    return action === 'submit' ? reply.code(201).send(await submitTemplateMetadata(c, r.body, presentationEnabled)) : previewTemplateMetadata(c, r.body, presentationEnabled);
  });
}
