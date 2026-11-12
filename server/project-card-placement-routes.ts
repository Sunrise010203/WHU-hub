import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { placeProjectCard, projectCardPlacementManagement } from './project-card-placement';

export function projectCardPlacementRoutes(app:FastifyInstance,adapter:GiteaAdapter|DemoAdapter,options:{env:NodeJS.ProcessEnv;current(r:FastifyRequest):Promise<Identity>;access(r:FastifyRequest,id:number):ReturnType<MetadataAccess>;audit:MetadataAudit}){
  const enabled=metadataFlag(options.env,'WEB_PROJECT_CARD_PLACEMENT_ENABLED');if(enabled&&options.env.WEB_PROJECTS_READ_ENABLED!=='true')throw Error('WEB_PROJECT_CARD_PLACEMENT_ENABLED requires WEB_PROJECTS_READ_ENABLED=true');
  for(const [method,suffix]of [['GET','/projects/:projectId/cards/:number/manage'],['POST','/projects/:projectId/cards/:number/placement']]as const)app.route({method,url:'/api/portal/v1/repos/:id'+suffix,bodyLimit:16*1024,handler:async r=>{await options.current(r);if(!enabled)throw new PortalError(503,'PROJECT_CARD_PLACEMENT_DISABLED','当前环境未开放Project卡片绑定或移动。');if(!(adapter instanceof GiteaAdapter))throw new PortalError(422,'UNSUPPORTED_PROJECT','演示环境不模拟原生Project卡片写入。');metadataInput(r.query,[]);if(method==='GET'&&(r.body!==undefined||Number(r.headers['content-length']||0)>0||r.headers['transfer-encoding']!==undefined))throw metadataInvalid();const p=r.params as {id:string;projectId:string;number:string},id=metadataId(p.id),projectId=metadataId(p.projectId),number=metadataId(p.number),c=await MetadataContext.open(adapter,id,id=>options.access(r,id),options.audit,true);return method==='GET'?projectCardPlacementManagement(c,projectId,number):placeProjectCard(c,projectId,number,r.body);}});
}
