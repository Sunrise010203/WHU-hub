import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { ReleaseContext, releaseFlag, releaseId, releaseInput, releaseInvalid, type ReleaseAccess, type ReleaseAudit } from './releases';
import { writeFlag } from './management-auth';
import { downloadReleaseAsset, readReleaseAssets, releaseAssetRenameManagement, renameReleaseAsset, releaseAssetUploadManagement, uploadReleaseAsset, releaseAssetDeleteManagement, deleteReleaseAsset } from './release-assets';

export function releaseRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): ReturnType<ReleaseAccess>; audit: ReleaseAudit;
}) {
  const enabled = releaseFlag(options.env), root = '/api/portal/v1/repos/:id/releases';
  const manage = writeFlag(options.env, 'WEB_RELEASE_MANAGE_ENABLED');
  const assets = writeFlag(options.env, 'WEB_RELEASE_ASSETS_ENABLED');
  const remove = writeFlag(options.env, 'WEB_RELEASE_ASSET_DELETE_ENABLED');
  if (remove && (!enabled || !assets)) throw Error('WEB_RELEASE_ASSET_DELETE_ENABLED requires WEB_RELEASES_ENABLED=true and WEB_RELEASE_ASSETS_ENABLED=true');
  const upload = writeFlag(options.env, 'WEB_RELEASE_ASSET_UPLOAD_ENABLED');
  if (upload && (!enabled || !assets)) throw Error('WEB_RELEASE_ASSET_UPLOAD_ENABLED requires WEB_RELEASES_ENABLED=true and WEB_RELEASE_ASSETS_ENABLED=true');
  const rename = writeFlag(options.env, 'WEB_RELEASE_ASSET_RENAME_ENABLED');
  if (rename && (!enabled || !assets)) throw Error('WEB_RELEASE_ASSET_RENAME_ENABLED requires WEB_RELEASES_ENABLED=true and WEB_RELEASE_ASSETS_ENABLED=true');
  if (assets && !enabled) throw Error('WEB_RELEASE_ASSETS_ENABLED requires WEB_RELEASES_ENABLED=true');
  if (manage && !enabled) throw Error('WEB_RELEASE_MANAGE_ENABLED requires WEB_RELEASES_ENABLED=true');
  const register = (method: 'GET' | 'POST', suffix: string, handler: (c: ReleaseContext, r: FastifyRequest, release?: number) => Promise<unknown>) => {
    app.route({ method, url: root + suffix, bodyLimit: 64 * 1024, handler: async (request, reply) => {
      await options.requireUser(request);
      if (!enabled) throw new PortalError(503, 'RELEASES_DISABLED', '当前环境未开放版本发布模块。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_RELEASES', '演示环境不模拟真实版本发布。');
      const params = request.params as Record<string, string>, id = releaseId(params.id), release = params.releaseId === undefined ? undefined : releaseId(params.releaseId);
      if (method === 'POST' || release !== undefined) releaseInput(request.query, []);
      if (method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw releaseInvalid();
      const c = await ReleaseContext.open(adapter, id, repoId => options.access(request, repoId), options.audit);
      return reply.code(method === 'POST' ? 201 : 200).send(await handler(c, request, release));
    } });
  };
  register('GET', '', (c, r) => c.list(r.query));
  register('GET', '/:releaseId', (c, _r, id) => c.detail(id!));
  register('POST', '', (c, r) => c.create(r.body));
  for (const download of [false, true]) app.get(root + '/:releaseId/assets' + (download ? '/:assetId/download' : ''), async (r, reply) => {
    await options.requireUser(r);
    if (!enabled || !assets) throw new PortalError(503, 'RELEASE_ASSETS_DISABLED', '当前环境未开放版本附件读取。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_RELEASE_ASSETS', '演示环境不模拟真实附件下载。');
    releaseInput(r.query, []);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined || ['range', 'if-range', 'if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since'].some(h => r.headers[h] !== undefined)) throw releaseInvalid();
    const p = r.params as Record<string, string>, id = releaseId(p.id), release = releaseId(p.releaseId), access = (id: number) => options.access(r, id);
    if (!download) return readReleaseAssets(adapter, id, release, access);
    const value = await downloadReleaseAsset(adapter, id, release, releaseId(p.assetId), access), filename = encodeURIComponent(value.asset.name).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    return reply.type('application/octet-stream').header('Content-Disposition', `attachment; filename="release-asset-${value.asset.id}.bin"; filename*=UTF-8''${filename}`).header('X-Content-Type-Options', 'nosniff').header('X-Content-SHA256', value.sha256).send(value.bytes);
  });
  for (const [method,suffix] of [['GET','/:releaseId/assets/:assetId/rename/manage'],['POST','/:releaseId/assets/:assetId/rename']] as const) app.route({method,url:root+suffix,bodyLimit:16*1024,handler:async r=>{
    await options.requireUser(r);if(!rename)throw new PortalError(503,'RELEASE_ASSET_RENAME_DISABLED','当前环境未开放附件更名。');if(!(adapter instanceof GiteaAdapter))throw new PortalError(422,'UNSUPPORTED_RELEASE_ASSETS','演示环境不模拟真实附件更名。');releaseInput(r.query,[]);if(method==='GET'&&(r.body!==undefined||Number(r.headers['content-length']||0)>0||r.headers['transfer-encoding']!==undefined))throw releaseInvalid();
    const p=r.params as Record<string,string>,id=releaseId(p.id),release=releaseId(p.releaseId),asset=releaseId(p.assetId),access=(id:number)=>options.access(r,id);return method==='GET'?releaseAssetRenameManagement(adapter,id,release,asset,access):renameReleaseAsset(adapter,id,release,asset,access,options.audit,r.body);
  }});
  for (const [method,suffix] of [['GET','/:releaseId/assets/upload/manage'],['POST','/:releaseId/assets/upload']] as const) app.route({method,url:root+suffix,bodyLimit:2*1024*1024,handler:async(r,reply)=>{
    await options.requireUser(r);if(!upload)throw new PortalError(503,'RELEASE_ASSET_UPLOAD_DISABLED','当前环境未开放附件上传。');if(!(adapter instanceof GiteaAdapter))throw new PortalError(422,'UNSUPPORTED_RELEASE_ASSETS','演示环境不模拟真实附件上传。');releaseInput(r.query,[]);if(method==='GET'&&(r.body!==undefined||Number(r.headers['content-length']||0)>0||r.headers['transfer-encoding']!==undefined))throw releaseInvalid();
    const p=r.params as Record<string,string>,id=releaseId(p.id),release=releaseId(p.releaseId),access=(id:number)=>options.access(r,id);return method==='GET'?releaseAssetUploadManagement(adapter,id,release,access):reply.code(201).send(await uploadReleaseAsset(adapter,id,release,access,options.audit,r.body));
  }});
  for (const [method,suffix] of [['GET','/:releaseId/assets/:assetId/delete/manage'],['POST','/:releaseId/assets/:assetId/delete']] as const) app.route({method,url:root+suffix,bodyLimit:16*1024,handler:async r=>{
    await options.requireUser(r);if(!remove)throw new PortalError(503,'RELEASE_ASSET_DELETE_DISABLED','当前环境未开放附件删除。');if(!(adapter instanceof GiteaAdapter))throw new PortalError(422,'UNSUPPORTED_RELEASE_ASSETS','演示环境不模拟真实附件删除。');releaseInput(r.query,[]);if(method==='GET'&&(r.body!==undefined||Number(r.headers['content-length']||0)>0||r.headers['transfer-encoding']!==undefined))throw releaseInvalid();
    const p=r.params as Record<string,string>,id=releaseId(p.id),release=releaseId(p.releaseId),asset=releaseId(p.assetId),access=(id:number)=>options.access(r,id);return method==='GET'?releaseAssetDeleteManagement(adapter,id,release,asset,access):deleteReleaseAsset(adapter,id,release,asset,access,options.audit,r.body);
  }});
  app.post(root + '/:releaseId/publish', { bodyLimit: 128 * 1024 }, async request => {
    await options.requireUser(request);
    if (!enabled || !writeFlag(options.env, 'WEB_RELEASE_PUBLISH_ENABLED')) throw new PortalError(503, 'RELEASE_PUBLISH_DISABLED', '当前环境未开放正式版本发布。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_RELEASES', '演示环境不模拟真实版本发布。');
    releaseInput(request.query, []);
    const params = request.params as Record<string, string>;
    const context = await ReleaseContext.open(adapter, releaseId(params.id), id => options.access(request, id), options.audit);
    return context.publish(releaseId(params.releaseId), request.body);
  });
  for (const [method, suffix] of [['GET', '/:releaseId/management'], ['PATCH', '/:releaseId'], ['POST', '/:releaseId/delete']] as const) app.route({ method, url: root + suffix, bodyLimit: 64 * 1024, handler: async request => {
    await options.requireUser(request);
    if (!enabled || !manage) throw new PortalError(503, 'RELEASE_MANAGE_DISABLED', '当前环境未开放版本编辑和删除。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_RELEASES', '演示环境不模拟真实版本管理。');
    releaseInput(request.query, []);
    if (method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw releaseInvalid();
    const p = request.params as Record<string, string>, id = releaseId(p.releaseId);
    const context = await ReleaseContext.open(adapter, releaseId(p.id), repo => options.access(request, repo), options.audit);
    return method === 'GET' ? context.managementSnapshot(id) : context.manage(id, request.body, method === 'POST');
  } });
}
