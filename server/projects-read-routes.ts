import { projectCustomViewQuery, type ProjectCustomView } from './project-custom-view';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess } from './issue-metadata';
import { projectBoard, projectCatalog } from './projects-read';
import { filteredProjectBoard, projectBoardFilterQuery } from './project-board-filter';
import { projectView, projectViewQuery } from './project-view';

export function projectsReadRoutes(app:FastifyInstance,adapter:GiteaAdapter|DemoAdapter,options:{customView?:ProjectCustomView;env:NodeJS.ProcessEnv;current(r:FastifyRequest):Promise<Identity>;access(r:FastifyRequest,id:number):ReturnType<MetadataAccess>}){
  const enabled=metadataFlag(options.env,'WEB_PROJECTS_READ_ENABLED');
  const filtersEnabled=metadataFlag(options.env,'WEB_PROJECTS_FILTER_ENABLED');
  const metadataEnabled=metadataFlag(options.env,'WEB_PROJECTS_METADATA_FILTERS_ENABLED');
  const viewEnabled=metadataFlag(options.env,'WEB_PROJECTS_VIEW_ENABLED');
  const logicEnabled=metadataFlag(options.env,'WEB_PROJECTS_VIEW_LOGIC_ENABLED');
  const membershipEnabled=metadataFlag(options.env,'WEB_PROJECTS_MEMBERSHIP_ENABLED');
  if(membershipEnabled&&!viewEnabled)throw Error('WEB_PROJECTS_MEMBERSHIP_ENABLED requires WEB_PROJECTS_VIEW_ENABLED=true');
  if(logicEnabled&&!viewEnabled)throw Error('WEB_PROJECTS_VIEW_LOGIC_ENABLED requires WEB_PROJECTS_VIEW_ENABLED=true');
  if(viewEnabled&&!enabled)throw Error('WEB_PROJECTS_VIEW_ENABLED requires WEB_PROJECTS_READ_ENABLED=true');
  if(metadataEnabled&&(!filtersEnabled||!enabled))throw Error('WEB_PROJECTS_METADATA_FILTERS_ENABLED requires WEB_PROJECTS_FILTER_ENABLED=true and WEB_PROJECTS_READ_ENABLED=true');
  if(filtersEnabled&&!enabled)throw Error('WEB_PROJECTS_FILTER_ENABLED requires WEB_PROJECTS_READ_ENABLED=true');
  app.get('/api/portal/v1/repos/:id/projects/:projectId/view',async r=>{
    await options.current(r);if(!viewEnabled)throw new PortalError(503,'PROJECTS_VIEW_DISABLED','当前环境未开放Projects元数据视图。');if(!(adapter instanceof GiteaAdapter))throw new PortalError(422,'UNSUPPORTED_PROJECT','演示环境不模拟原生Projects。');const filters=options.customView?projectCustomViewQuery(r.query,options.env.WEB_PROJECTS_COMBINED_FILTERS_ENABLED==='true',membershipEnabled,options.env.WEB_PROJECTS_MULTI_SELECT_ENABLED==='true',(options.env.WEB_PROJECTS_ITERATIONS_ENABLED==='true' || options.env.WEB_PROJECTS_RECURRING_ENABLED === 'true')):projectViewQuery(r.query,logicEnabled,membershipEnabled);if(r.body!==undefined||Number(r.headers['content-length']||0)>0||r.headers['transfer-encoding']!==undefined)throw metadataInvalid();const params=r.params as {id:string;projectId:string},repoId=metadataId(params.id),projectId=metadataId(params.projectId),c=await MetadataContext.open(adapter,repoId,id=>options.access(r,id),()=>{},false);return options.customView?options.customView(c,projectId,filters):projectView(c,projectId,filters);
  });
  app.get('/api/portal/v1/repos/:id/projects/:projectId/filter',async r=>{
    await options.current(r);if(!filtersEnabled)throw new PortalError(503,'PROJECTS_FILTER_DISABLED','当前环境未开放Projects看板筛选。');if(!(adapter instanceof GiteaAdapter))throw new PortalError(422,'UNSUPPORTED_PROJECT','演示环境不模拟原生Projects。');const filters=projectBoardFilterQuery(r.query,metadataEnabled);if(r.body!==undefined||Number(r.headers['content-length']||0)>0||r.headers['transfer-encoding']!==undefined)throw metadataInvalid();const params=r.params as {id:string;projectId:string},repoId=metadataId(params.id),projectId=metadataId(params.projectId),c=await MetadataContext.open(adapter,repoId,id=>options.access(r,id),()=>{},false);return filteredProjectBoard(c,projectId,filters);
  });
  for(const board of [false,true])app.get('/api/portal/v1/repos/:id/projects'+(board?'/:projectId':''),async r=>{
    await options.current(r);if(!enabled)throw new PortalError(503,'PROJECTS_READ_DISABLED','当前环境未开放Projects读取。');if(!(adapter instanceof GiteaAdapter))throw new PortalError(422,'UNSUPPORTED_PROJECT','演示环境不模拟原生Projects。');metadataInput(r.query,[]);if(r.body!==undefined||Number(r.headers['content-length']||0)>0||r.headers['transfer-encoding']!==undefined)throw metadataInvalid();const params=r.params as {id:string;projectId?:string},repoId=metadataId(params.id),projectId=board?metadataId(params.projectId):undefined,c=await MetadataContext.open(adapter,repoId,id=>options.access(r,id),()=>{},false);return projectId===undefined?projectCatalog(c):projectBoard(c,projectId);
  });
}
