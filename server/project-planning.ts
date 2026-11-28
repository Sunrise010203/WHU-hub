import type { ProjectPlanning, ProjectPlanningNode, ProjectPlanningEdge } from '../shared/project-planning';
import type { ProjectPortfolio } from '../shared/project-portfolio';
import type { ProjectCard } from '../shared/projects';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { MetadataContext, metadataBad, metadataNumber, type MetadataAccess } from './issue-metadata';
import { projectAssignedPeriod } from './project-custom-fields';
import type { ProjectCustomView } from './project-custom-view';
import { projectPortfolio, projectPortfolioInput } from './project-portfolio';
import { parseProjectCard, parseRepositoryProject, projectsActor, readProjectsJson } from './projects-read';
import { projectPlanningAnalysis } from './project-planning-analysis';

const changed = () => new PortalError(409, 'PROJECT_PLANNING_CHANGED', '完整项目依赖或规划已变化，请重新读取。');
const limit = () => new PortalError(413, 'PROJECT_PLANNING_LIMIT', '完整规划图超过容量，不会截断节点、依赖或隐藏未命中任务。');
const sameCard = (a: ProjectCard, b: ProjectCard) => (['id', 'number', 'title', 'state', 'kind', 'updatedAt'] as const).every(k => a[k] === b[k]);
const keyOf = (repo: number, id: number) => repo + ':' + id;
type Groups = ProjectPortfolio['groups'];

export async function projectPlanning(adapter: GiteaAdapter, targets: ReturnType<typeof projectPortfolioInput>, customView: ProjectCustomView, current: () => Promise<Identity>, access: MetadataAccess): Promise<ProjectPlanning> {
  const identity = await current(), bound = projectsActor(identity), contexts = new Map<number, MetadataContext>();
  const authority: MetadataAccess = async id => {
    const check = () => { if (projectsActor(identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。'); };
    check(); if (projectsActor(await current()) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。'); check();
    const value = await access(id); check(); if (projectsActor(value.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
    for (const [flag, name] of [[value.repo.projectsEnabled, 'PROJECT'], [value.repo.issuesEnabled, 'ISSUE'], [value.repo.pullsEnabled, 'PULL']] as const) {
      if (flag === false) throw new PortalError(422, name + '_UNIT_DISABLED', '完整依赖规划需要Projects、Issue及PR单元开启。'); if (flag !== true) throw metadataBad();
    }
    if (typeof value.repo.archived !== 'boolean') throw metadataBad(); return { identity, repo: value.repo };
  };
  const scan = async (full: Groups, filtered: Groups) => {
    for (const group of full) if (!contexts.has(group.repository.id)) contexts.set(group.repository.id, await MetadataContext.open(adapter, group.repository.id, authority, () => {}, false));
    const nodes = new Map<string, ProjectPlanningNode>(), expected = new Map<string, ProjectCard>();
    for (let i = 0; i < full.length; i++) {
      const group = full[i], source = targets[i].options.source, matched = new Set(filtered[i].roadmap.view.cards.map(c => c.id));
      for (const card of group.roadmap.view.cards) {
        const key = keyOf(group.repository.id, card.id), previous = expected.get(key);
        if (previous && !sameCard(previous, card)) throw changed(); expected.set(key, card);
        const node = nodes.get(key) ?? { key, repositoryId: group.repository.id, issueId: card.id, number: card.number, title: card.title, state: card.state, kind: card.kind, occurrences: [] };
        const values = card.customValues!;
        const period = 'iterationFieldId' in source ? projectAssignedPeriod(group.roadmap.view.customFields!.fields.find(f => f.id === source.iterationFieldId)!, values[source.iterationFieldId]) : undefined;
        const a = 'startFieldId' in source ? values[source.startFieldId] : period?.startDate, b = 'endFieldId' in source ? values[source.endFieldId] : period?.endDate;
        node.occurrences.push({ projectId: group.projectId, matched: matched.has(card.id), schedule: typeof a === 'string' && typeof b === 'string' ? { startDate: a, endDate: b } : null }); nodes.set(key, node);
      }
    }
    const selected = [...nodes.values()].sort((a, b) => a.key < b.key ? -1 : 1), details = new Map<string, ProjectCard>(), edges = new Map<string, ProjectPlanningEdge>(), dependencies = new Map<string, Set<string>>(), blocks = new Map<string, Set<string>>();
    const detail = async (repo: number, card: ProjectCard, fresh = false) => {
      const key = keyOf(repo, card.id), cached = !fresh && details.get(key); if (cached) { if (!sameCard(cached, card)) throw changed(); return; }
      const c = contexts.get(repo)!; await c.refresh(); const raw = await readProjectsJson(c, '/issues/' + card.number); await c.refresh();
      const latest = parseProjectCard(raw, c); if (latest.id !== card.id || latest.number !== card.number || raw.pull_request === undefined) throw metadataBad(); if (!sameCard(card, latest)) throw changed();
      const assignments = raw.projects === null ? [] : raw.projects; if (!Array.isArray(assignments)) throw metadataBad(); if (assignments.length > 100) throw limit();
      const ids = assignments.map(p => { if (!p || typeof p !== 'object' || p.type !== 'repository' || p.repo_id !== repo) throw metadataBad(); return metadataNumber(p.id); });
      if (new Set(ids).size !== ids.length) throw metadataBad();
      const chosen = full.filter(g => g.repository.id === repo).map(g => g.projectId), observed = ids.filter(id => chosen.includes(id)).sort((a, b) => a - b), wanted = (nodes.get(key)?.occurrences ?? []).map(o => o.projectId).sort((a, b) => a - b);
      if (JSON.stringify(observed) !== JSON.stringify(wanted)) throw changed(); details.set(key, latest);
      if (!nodes.has(key)) nodes.set(key, { key, repositoryId: repo, issueId: latest.id, number: latest.number, title: latest.title, state: latest.state, kind: latest.kind, occurrences: [] });
      if (nodes.size > 200) throw limit();
    };
    for (const node of selected) {
      await detail(node.repositoryId, expected.get(node.key)!);
      for (const kind of ['dependencies', 'blocks'] as const) {
        const c = contexts.get(node.repositoryId)!, seen = new Set<string>(), numbers = new Set<string>(); let ended = false;
        for (let page = 1; page <= 6; page++) {
          await c.refresh(); const raw = await readProjectsJson(c, `/issues/${node.number}/${kind}?limit=20&page=${page}`); await c.refresh();
          if (!Array.isArray(raw)) throw metadataBad(); if (raw.length > 20 || seen.size + raw.length > 100) throw limit(); if (!raw.length) { ended = true; break; }
          for (const row of raw) {
            if (!row || typeof row !== 'object' || !row.repository || typeof row.repository !== 'object') throw metadataBad();
            const repo = metadataNumber(row.repository.id), target = contexts.get(repo);
            if (!target) throw new PortalError(422, 'PROJECT_PLANNING_SCOPE_REQUIRED', '存在所选授权仓库范围之外的依赖，请显式选择完整范围后重读。');
            await target.refresh(); const card = parseProjectCard(row, target), key = keyOf(repo, card.id), numberKey = keyOf(repo, card.number);
            if (seen.has(key) || numbers.has(numberKey)) throw metadataBad(); seen.add(key); numbers.add(numberKey); await detail(repo, card);
            const e = kind === 'dependencies' ? { from: key, to: node.key } : { from: node.key, to: key }; edges.set(JSON.stringify([e.from, e.to]), e); if (edges.size > 1000) throw limit();
          }
        }
        if (!ended) throw limit(); (kind === 'dependencies' ? dependencies : blocks).set(node.key, seen);
      }
    }
    for (const e of edges.values()) if (expected.has(e.from) && expected.has(e.to) && (!dependencies.get(e.to)!.has(e.from) || !blocks.get(e.from)!.has(e.to))) throw changed();
    // Later relation reads may change earlier membership without changing card metadata.
    for (const [key, card] of [...details]) await detail(nodes.get(key)!.repositoryId, card, true);
    const orderedNodes = [...nodes.values()].sort((a, b) => a.key < b.key ? -1 : 1), orderedEdges = [...edges.values()].sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : 1);
    const graph: ProjectPlanning['graph'] = { scope: 'selected-project-members-and-direct-relations', nodes: orderedNodes, edges: orderedEdges, boundaryNodes: orderedNodes.filter(n => !n.occurrences.length).length };
    return { graph, analysis: projectPlanningAnalysis(orderedNodes, orderedEdges) };
  };
  let latest: Awaited<ReturnType<typeof scan>> | undefined, full: Groups | undefined, filtered: Groups | undefined;
  const budget = (portfolio: ProjectPortfolio, value: NonNullable<typeof latest>) => { if (Buffer.byteLength(JSON.stringify({ portfolio, ...value, complete: true, nonAtomic: true })) > 256 * 1024) throw limit(); };
  const portfolio = await projectPortfolio(adapter, targets, customView, current, authority, {
    observe: async (all, selected) => {
      const value = await scan(all, selected); if (latest && JSON.stringify(latest) !== JSON.stringify(value)) throw changed();
      const options = targets[0].options;
      budget({ windowStart: options.windowStart, windowEnd: options.windowEnd, scale: options.scale, groups: all, coverage: { projects: all.length, totalCards: all.reduce((n, g) => n + g.roadmap.view.coverage.totalCards, 0), matchedCards: all.reduce((n, g) => n + g.roadmap.view.cards.length, 0) }, complete: true, nonAtomic: true }, value);
      latest = value; full = all; filtered = selected;
    },
    authorize: async () => {
      const value = await scan(full!, filtered!); if (JSON.stringify(value) !== JSON.stringify(latest)) throw changed();
      for (const group of full!) { const c = contexts.get(group.repository.id)!; await c.refresh(); const project = parseRepositoryProject(await readProjectsJson(c, '/projects/' + group.projectId), c, group.projectId); await c.refresh(); if (JSON.stringify(project) !== JSON.stringify(group.roadmap.view.project)) throw changed(); }
    },
    assertCurrent: () => {},
  });
  budget(portfolio, latest!); return { portfolio, ...latest!, complete: true, nonAtomic: true };
}
