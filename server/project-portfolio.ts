import { createHash } from 'node:crypto';
import type { ProjectPortfolio } from '../shared/project-portfolio';
import type { ProjectRoadmap } from '../shared/project-roadmap';
import type { RepositoryProject } from '../shared/projects';
import type { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataBodyId, metadataInput, type MetadataAccess } from './issue-metadata';
import { projectCustomViewQuery, type ProjectCustomView } from './project-custom-view';
import { projectRoadmap, projectRoadmapOptions } from './project-roadmap';
import { parseRepositoryProject, projectsActor, readProjectsJson } from './projects-read';

export const portfolioInvalid = () => new PortalError(400, 'INVALID_PROJECT_PORTFOLIO', '请明确选择最多五个不同项目、稳定字段及公共日期窗口。');
const changed = () => new PortalError(409, 'PROJECT_PORTFOLIO_CHANGED', '所选项目的完整路线图已变化，请重新读取。');
const limit = () => new PortalError(413, 'PROJECT_PORTFOLIO_LIMIT', '完整多项目路线图超过容量，不会截断或跳过项目。');
const session = () => new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。');
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

export function projectPortfolioInput(raw: unknown, env: NodeJS.ProcessEnv) {
  const body = metadataInput(raw, ['windowStart', 'windowEnd', 'scale', 'targets']);
  if (!Array.isArray(body.targets) || !body.targets.length || body.targets.length > 5) throw portfolioInvalid();
  const seen = new Set<string>();
  const targets = body.targets.map(row => {
    const t = metadataInput(row, ['repositoryId', 'projectId', 'source', 'query']), repositoryId = metadataBodyId(t.repositoryId), projectId = metadataBodyId(t.projectId), key = repositoryId + ':' + projectId;
    if (seen.has(key)) throw portfolioInvalid(); seen.add(key);
    const source = metadataInput(t.source, ['startFieldId', 'endFieldId', 'iterationFieldId']);
    const query = t.query === undefined ? {} : metadataInput(t.query, Object.keys(t.query && typeof t.query === 'object' ? t.query : {}));
    if (Object.values(query).some(v => typeof v !== 'string') || ['windowStart', 'windowEnd', 'scale', 'startFieldId', 'endFieldId', 'iterationFieldId'].some(k => Object.hasOwn(query, k))) throw portfolioInvalid();
    const { options, native } = projectRoadmapOptions({ ...query, ...source, windowStart: body.windowStart, windowEnd: body.windowEnd, ...(body.scale === undefined ? {} : { scale: body.scale }) });
    const filters = projectCustomViewQuery(native, env.WEB_PROJECTS_COMBINED_FILTERS_ENABLED === 'true', true, env.WEB_PROJECTS_MULTI_SELECT_ENABLED === 'true', env.WEB_PROJECTS_ITERATIONS_ENABLED === 'true' || env.WEB_PROJECTS_RECURRING_ENABLED === 'true');
    return { repositoryId, projectId, options, filters };
  });
  return targets;
}

export async function projectPortfolio(adapter: GiteaAdapter, targets: ReturnType<typeof projectPortfolioInput>, customView: ProjectCustomView, current: () => Promise<Identity>, access: MetadataAccess, completion?: { observe?(full: ProjectPortfolio['groups'], filtered: ProjectPortfolio['groups']): Promise<void>; authorize(): Promise<void>; assertCurrent(): void }): Promise<ProjectPortfolio> {
  const identity = await current(), bound = projectsActor(identity);
  const checkActor = async () => { if (projectsActor(identity) !== bound || projectsActor(await current()) !== bound || projectsActor(identity) !== bound) throw session(); };
  const authority: MetadataAccess = async id => {
    await checkActor(); const latest = await access(id);
    if (projectsActor(identity) !== bound || projectsActor(latest.identity) !== bound) throw session();
    for (const [flag, name] of [[latest.repo.projectsEnabled, 'PROJECT'], [latest.repo.issuesEnabled, 'ISSUE'], [latest.repo.pullsEnabled, 'PULL']] as const) {
      if (flag === false) throw new PortalError(422, name + '_UNIT_DISABLED', '统一路线图需要Projects、Issue及PR单元都开启。');
      if (flag !== true) throw new PortalError(502, 'INVALID_PROJECTS_RESPONSE', '代码服务未返回明确的项目单元状态。');
    }
    if (typeof latest.repo.archived !== 'boolean') throw new PortalError(502, 'INVALID_PROJECTS_RESPONSE', '代码服务未返回明确的归档状态。');
    return { identity, repo: latest.repo };
  };
  // Authorize every target and its native Project before reading any card directory.
  const entries: Array<{ target: typeof targets[number]; c: MetadataContext; project: RepositoryProject; repository: ProjectPortfolio['groups'][number]['repository'] }> = [];
  for (const target of targets) {
    const c = await MetadataContext.open(adapter, target.repositoryId, authority, () => {}, false), { repo } = await c.refresh();
    const project = parseRepositoryProject(await readProjectsJson(c, '/projects/' + target.projectId), c, target.projectId); await c.refresh();
    entries.push({ target, c, project, repository: { id: repo.id, owner: repo.owner, name: repo.name } });
  }
  const envelope = (groups: ProjectPortfolio['groups']): ProjectPortfolio => ({ windowStart: targets[0].options.windowStart, windowEnd: targets[0].options.windowEnd, scale: targets[0].options.scale, groups, coverage: { projects: groups.length, totalCards: groups.reduce((n, g) => n + g.roadmap.view.coverage.totalCards, 0), matchedCards: groups.reduce((n, g) => n + g.roadmap.view.coverage.matchedCards, 0) }, complete: true, nonAtomic: true });
  const budget = (groups: ProjectPortfolio['groups']) => { const value = envelope(groups); if (value.coverage.totalCards > 100 || Buffer.byteLength(JSON.stringify(value)) > 256 * 1024) throw limit(); };
  const observe = async () => {
    const groups: ProjectPortfolio['groups'] = [], fullGroups: ProjectPortfolio['groups'] = [], proofs: Array<() => void> = [];
    for (const { target, c, project, repository } of entries) {
      let full: ProjectRoadmap | undefined, proof: (() => void) | undefined;
      const view = await customView(c, target.projectId, target.filters, complete => {
        // projectView selects in place after this callback; keep a separate full snapshot.
        full = structuredClone(projectRoadmap(complete, target.options));
        if (hash(full.view.project) !== hash(project)) throw changed();
        fullGroups.push({ repository, projectId: target.projectId, roadmap: full }); budget(fullGroups);
      }, assertCurrent => { if (proof) throw changed(); proof = assertCurrent; });
      if (!full || !proof) throw changed();
      proofs.push(proof); groups.push({ repository, projectId: target.projectId, roadmap: projectRoadmap(view, target.options) });
    }
    budget(groups); await completion?.observe?.(fullGroups, groups); return { groups, full: hash(fullGroups), proofs };
  };
  const before = await observe(), after = await observe();
  if (before.full !== after.full || hash(before.groups) !== hash(after.groups)) throw changed();
  // All native/permission awaits precede the synchronous, all-target SQL proof pass.
  for (const { c, target, project } of entries) {
    await c.refresh(); const latest = parseRepositoryProject(await readProjectsJson(c, '/projects/' + target.projectId), c, target.projectId); await c.refresh();
    if (hash(latest) !== hash(project)) throw changed();
  }
  await completion?.authorize(); await checkActor();
  for (const proof of after.proofs) proof();
  completion?.assertCurrent();
  return envelope(after.groups);
}
