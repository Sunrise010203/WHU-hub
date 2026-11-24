import { isDeepStrictEqual } from 'node:util';
import type { ProjectRecursivePlanning } from '../shared/project-recursive-planning';
import type { ProjectPlanningNode } from '../shared/project-planning';
import type { ProjectPortfolio } from '../shared/project-portfolio';
import type { DependencyNode } from '../shared/issue-dependencies';
import type { GiteaAdapter } from './gitea';
import { missing, PortalError, type Identity } from './domain';
import { MetadataContext, metadataBad, metadataNumber, type MetadataAccess } from './issue-metadata';
import type { ProjectCustomView } from './project-custom-view';
import { projectAssignedPeriod } from './project-custom-fields';
import { projectPortfolio, projectPortfolioInput } from './project-portfolio';
import { projectsActor, parseProjectCard, parseRepositoryProject, readProjectsJson } from './projects-read';
import { parseDependencyContext } from './issue-dependencies-contract';
import { parseMembershipContext } from './project-membership-contract';
import { projectDependencyClosure } from './project-dependency-closure';
import { projectPlanningAnalysis } from './project-planning-analysis';

const changed = () => new PortalError(409, 'PROJECT_PLANNING_CHANGED', '完整递归依赖、成员、规划或当前授权已变化，请重新读取。');
const limit = () => new PortalError(413, 'PROJECT_PLANNING_LIMIT', '完整递归规划超过容量，不会返回部分图或隐藏未命中成员。');
const keyOf = (repo: number, issue: number) => `${repo}:${issue}`;
type Groups = ProjectPortfolio['groups'];

export async function projectRecursivePlanning(adapter: GiteaAdapter, targets: ReturnType<typeof projectPortfolioInput>, customView: ProjectCustomView, current: () => Promise<Identity>, access: MetadataAccess, observe?: (portfolio: ProjectPortfolio, value: Pick<ProjectRecursivePlanning, 'graph' | 'analysis'>) => void, completion?: { authorize(): Promise<void>; assertCurrent(): void }): Promise<ProjectRecursivePlanning> {
  const identity = await current(), actor = projectsActor(identity), origin = adapter.config.giteaUrl, repositories = [...new Set(targets.map(t => t.repositoryId))];
  const bindings = new Map<number, string>(), contexts = new Map<number, MetadataContext>();
  const checkActor = () => { if (projectsActor(identity) !== actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。'); if (adapter.config.giteaUrl !== origin) throw changed(); };
  const authority: MetadataAccess = async id => {
    checkActor(); if (projectsActor(await current()) !== actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。'); checkActor();
    const value = await access(id); checkActor(); if (projectsActor(value.identity) !== actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
    if (!value.repo.permissions.read) throw missing();
    for (const [flag, name] of [[value.repo.projectsEnabled, 'PROJECT'], [value.repo.issuesEnabled, 'ISSUE'], [value.repo.pullsEnabled, 'PULL']] as const) {
      if (flag === false) throw new PortalError(422, name + '_UNIT_DISABLED', '完整递归规划需要Projects、Issue及PR单元开启。'); if (flag !== true) throw metadataBad();
    }
    const r = value.repo; if (typeof r.archived !== 'boolean') throw metadataBad();
    const binding = JSON.stringify([r.id, r.ownerId, r.ownerType, r.owner, r.name, r.createdAt, r.visibility, r.archived, r.projectsEnabled, r.issuesEnabled, r.pullsEnabled, r.permissions]);
    if (bindings.has(id) && bindings.get(id) !== binding) throw changed(); bindings.set(id, binding); return value;
  };
  const readContext = async (node: DependencyNode) => {
    const c = contexts.get(node.repository_id)!; await c.refresh();
    const response = await adapter.request(c.root + `/issues/${node.number}/dependencies/reliable?dependency_id=${node.id}`, c.identity, {}, 'bytes'), { repo } = await c.refresh();
    const value = parseDependencyContext(response, { repositoryId: c.id, owner: repo.owner, repository: repo.name, number: node.number, kind: node.kind, dependencyId: node.id });
    if (value.repository_archived !== repo.archived) throw changed(); return value;
  };
  const memberships = async (full: Groups) => {
    const result = [];
    for (const group of full) {
      const c = contexts.get(group.repository.id)!; await c.refresh(); const response = await adapter.request(c.root + `/projects/${group.projectId}/membership/reliable?target_id=0`, c.identity, {}, 'bytes'), { repo } = await c.refresh();
      const value = parseMembershipContext(response, { repositoryId: c.id, owner: repo.owner, repository: repo.name, projectId: group.projectId, targetId: 0 }), project = group.roadmap.view.project;
      if (!value.exists || value.repository_archived !== repo.archived || value.project!.title !== project.title || value.project!.description !== project.description || value.project!.is_closed !== (project.state === 'closed')) throw changed();
      const cards = group.roadmap.view.cards, expected = cards.map(c => c.id).sort((a, b) => a - b);
      if (!isDeepStrictEqual(value.members.map(m => m.issue_id).sort((a, b) => a - b), expected)) throw changed();
      for (const n of value.issues) { const card = cards.find(c => c.id === n.issue.id)!; if (card.number !== n.issue.number || card.kind !== n.issue.kind || card.title !== n.issue.title || card.state !== n.issue.state) throw changed(); }
      result.push(value);
    }
    return result;
  };
  const scan = async (full: Groups, filtered: Groups) => {
    for (const repo of repositories) if (!contexts.has(repo)) contexts.set(repo, await MetadataContext.open(adapter, repo, authority, () => {}, false));
    const planned = new Map<number, ProjectPlanningNode>(), roots = new Map<number, DependencyNode>();
    for (const [i, group] of full.entries()) for (const card of group.roadmap.view.cards) {
      const n: DependencyNode = { id: card.id, repository_id: group.repository.id, owner: group.repository.owner, repository: group.repository.name, number: card.number, kind: card.kind, title: card.title, state: card.state };
      if (roots.has(n.id) && !isDeepStrictEqual(roots.get(n.id), n)) throw changed(); roots.set(n.id, n);
      const p = planned.get(n.id) || { key: keyOf(n.repository_id, n.id), repositoryId: n.repository_id, issueId: n.id, number: n.number, title: n.title, state: n.state, kind: n.kind, occurrences: [] };
      const source = targets[i].options.source, values = card.customValues!, period = 'iterationFieldId' in source ? projectAssignedPeriod(group.roadmap.view.customFields!.fields.find(f => f.id === source.iterationFieldId)!, values[source.iterationFieldId]) : undefined;
      const start = 'startFieldId' in source ? values[source.startFieldId] : period?.startDate, end = 'endFieldId' in source ? values[source.endFieldId] : period?.endDate;
      p.occurrences.push({ projectId: group.projectId, matched: filtered[i].roadmap.view.cards.some(c => c.id === card.id), schedule: typeof start === 'string' && typeof end === 'string' ? { startDate: start, endDate: end } : null }); planned.set(n.id, p);
    }
    const membership = await memberships(full), details = new Map<number, unknown>();
    const detail = async (node: DependencyNode) => {
      const c = contexts.get(node.repository_id)!; await c.refresh(); const raw = await readProjectsJson(c, '/issues/' + node.number); await c.refresh(); const card = parseProjectCard(raw, c);
      if (raw.pull_request === undefined || card.id !== node.id || card.number !== node.number || card.kind !== node.kind || card.title !== node.title || card.state !== node.state) throw changed();
      const assignments = raw.projects === null ? [] : raw.projects; if (!Array.isArray(assignments)) throw metadataBad(); if (assignments.length > 100) throw limit();
      const ids = assignments.map(p => { if (!p || p.type !== 'repository' || p.repo_id !== c.id) throw metadataBad(); return metadataNumber(p.id); }); if (new Set(ids).size !== ids.length) throw metadataBad();
      const chosen = full.filter(g => g.repository.id === c.id).map(g => g.projectId), actual = ids.filter(id => chosen.includes(id)).sort((a, b) => a - b), expected = (planned.get(node.id)?.occurrences || []).map(o => o.projectId).sort((a, b) => a - b);
      if (!isDeepStrictEqual(actual, expected)) throw changed(); const value = { card, memberships: ids.sort((a, b) => a - b) }; if (details.has(node.id) && !isDeepStrictEqual(details.get(node.id), value)) throw changed(); details.set(node.id, value);
    };
    const closure = await projectDependencyClosure([...roots.values()], repositories, async n => { const value = await readContext(n); await detail(n); return value; });
    const verify = async () => {
      for (const before of closure.contexts) { if (!isDeepStrictEqual(await readContext(before.issue), before)) throw changed(); await detail(before.issue); }
      if (!isDeepStrictEqual(await memberships(full), membership)) throw changed();
      for (const c of contexts.values()) await c.refresh();
    };
    await verify();
    const nodes = closure.nodes.map(n => planned.get(n.id) || { key: keyOf(n.repository_id, n.id), repositoryId: n.repository_id, issueId: n.id, number: n.number, title: n.title, state: n.state, kind: n.kind, occurrences: [] }).sort((a, b) => a.key < b.key ? -1 : 1), byId = new Map(nodes.map(n => [n.issueId, n.key]));
    const edges = closure.edges.map(e => ({ from: byId.get(e.from)!, to: byId.get(e.to)! })).sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : 1);
    const graph: ProjectRecursivePlanning['graph'] = { scope: 'selected-project-members-and-recursive-relations', nodes, edges, boundaryNodes: nodes.filter(n => !n.occurrences.length).length };
    return { value: { graph, analysis: projectPlanningAnalysis(nodes, edges) }, proof: { contexts: closure.contexts, membership, details: [...details].sort((a, b) => a[0] - b[0]) }, verify };
  };
  let latest: Awaited<ReturnType<typeof scan>> | undefined, full: Groups | undefined, filtered: Groups | undefined;
  const budget = (portfolio: ProjectPortfolio, value: NonNullable<typeof latest>['value']) => { if (Buffer.byteLength(JSON.stringify({ portfolio, ...value, complete: true, nonAtomic: true })) > 256 * 1024) throw limit(); observe?.(portfolio, value); };
  const portfolio = await projectPortfolio(adapter, targets, customView, current, authority, {
    observe: async (all, selected) => {
      const next = await scan(all, selected); if (latest && (!isDeepStrictEqual(latest.value, next.value) || !isDeepStrictEqual(latest.proof, next.proof))) throw changed();
      budget({ windowStart: targets[0].options.windowStart, windowEnd: targets[0].options.windowEnd, scale: targets[0].options.scale, groups: all, coverage: { projects: all.length, totalCards: all.reduce((n, g) => n + g.roadmap.view.cards.length, 0), matchedCards: all.reduce((n, g) => n + g.roadmap.view.cards.length, 0) }, complete: true, nonAtomic: true }, next.value);
      latest = next; full = all; filtered = selected;
    },
    authorize: async () => {
      const next = await scan(full!, filtered!); if (!isDeepStrictEqual(latest!.value, next.value) || !isDeepStrictEqual(latest!.proof, next.proof)) throw changed();
      for (const group of full!) { const c = contexts.get(group.repository.id)!; await c.refresh(); const project = parseRepositoryProject(await readProjectsJson(c, '/projects/' + group.projectId), c, group.projectId); await c.refresh(); if (!isDeepStrictEqual(project, group.roadmap.view.project)) throw changed(); }
      await next.verify();
      await completion?.authorize();
    },
    assertCurrent: () => { checkActor(); completion?.assertCurrent(); },
  });
  budget(portfolio, latest!.value); return { portfolio, ...latest!.value, complete: true, nonAtomic: true };
}
