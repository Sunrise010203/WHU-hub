import { createHash } from 'node:crypto';
import type { ProjectViewCard, ProjectViewMetadata } from '../shared/project-view';
import { PortalError } from './domain';
import { MetadataContext } from './issue-metadata';
import { parseProjectCard, parseRepositoryProject, projectBoardWithMetadata, projectsActor, readProjectsJson } from './projects-read';

const bad = () => new PortalError(502, 'INVALID_PROJECT_MEMBERSHIP', '代码服务未返回完整有效的项目成员关系。');
const changed = () => new PortalError(409, 'PROJECT_MEMBERSHIP_CHANGED', '项目成员、列或讨论已变化，请重新读取。');
const limit = () => new PortalError(413, 'PROJECT_MEMBERSHIP_LIMIT', '完整项目成员或仓库讨论超过容量，不会截断。');
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

export async function projectMembership(c: MetadataContext, projectId: number, metadata: (raw: any) => ProjectViewMetadata) {
  const identity = c.identity, bound = projectsActor(identity);
  const guarded = await MetadataContext.open(c.adapter, c.id, async () => {
    if (projectsActor(identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
    const current = await c.refresh();
    if (projectsActor(identity) !== bound || projectsActor(current.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
    for (const [flag, name] of [[current.repo.projectsEnabled, 'PROJECT'], [current.repo.issuesEnabled, 'ISSUE'], [current.repo.pullsEnabled, 'PULL']] as const) {
      if (flag === false) throw new PortalError(422, name + '_UNIT_DISABLED', '完整成员读取需要Projects、Issue及PR单元都开启。');
      if (flag !== true) throw bad();
    }
    return { identity, repo: current.repo };
  }, () => {}, false);
  const entry = (raw: any) => {
    const card = parseProjectCard(raw, guarded); if (raw.pull_request === undefined) throw bad();
    const list = raw.projects === null ? [] : raw.projects; if (!Array.isArray(list)) throw bad(); if (list.length > 100) throw limit();
    const projects = list.map(p => {
      if (!p || typeof p !== 'object' || Array.isArray(p) || !Number.isSafeInteger(p.id) || p.id <= 0) throw bad();
      if (p.type !== 'repository' || p.repo_id !== c.id) throw new PortalError(422, 'UNSUPPORTED_PROJECT_MEMBERSHIP', '完整成员读取不返回跨仓或非仓库项目的部分结果。'); return p.id as number;
    }).sort((a, b) => a - b);
    if (new Set(projects).size !== projects.length) throw bad();
    return { card, projects, ...(projects.includes(projectId) ? { metadata: metadata(raw) } : {}) };
  };
  const observe = async () => {
    const rows: ReturnType<typeof entry>[] = []; let ended = false;
    for (let page = 1; page <= 51; page++) {
      await guarded.refresh(); const raw = await readProjectsJson(guarded, '/issues?type=all&state=all&limit=20&page=' + page); await guarded.refresh();
      if (!Array.isArray(raw)) throw bad(); if (raw.length > 20) throw limit(); if (!raw.length) { ended = true; break; }
      rows.push(...raw.map(entry)); if (rows.length > 1000) throw limit();
      if (new Set(rows.map(r => r.card.id)).size !== rows.length || new Set(rows.map(r => r.card.number)).size !== rows.length) throw bad();
    }
    if (!ended) throw limit(); const members = rows.filter(r => r.metadata !== undefined); if (members.length > 100) throw limit();
    for (const row of members) {
      await guarded.refresh(); const current = entry(await readProjectsJson(guarded, '/issues/' + row.card.number)); await guarded.refresh();
      if (hash(row) !== hash(current)) throw changed();
    }
    return { rows, members };
  };
  const firstProject = parseRepositoryProject(await readProjectsJson(guarded, '/projects/' + projectId), guarded, projectId); await guarded.refresh();
  const before = await observe(), board = await projectBoardWithMetadata(guarded, projectId, metadata), after = await observe();
  const lastProject = parseRepositoryProject(await readProjectsJson(guarded, '/projects/' + projectId), guarded, projectId); await guarded.refresh();
  if (hash(before.rows) !== hash(after.rows) || hash(firstProject) !== hash(board.project) || hash(lastProject) !== hash(board.project)) throw changed();
  const members = new Map(after.members.map(r => [r.card.id, r])), placed = board.columns.flatMap(col => col.cards.map(({ metadata, ...card }) => {
    const row = members.get(card.id); if (!row || hash({ ...row.card, metadata: row.metadata }) !== hash({ ...card, metadata })) throw changed();
    return { ...card, ...metadata, columnId: col.id };
  }));
  const placedIds = new Set(placed.map(c => c.id)), cards: ProjectViewCard[] = [...placed, ...after.members.filter(r => !placedIds.has(r.card.id)).map(r => ({ ...r.card, ...r.metadata!, columnId: null }))];
  await guarded.refresh(); return { project: board.project, columns: board.columns.map(({ cards: _cards, ...col }) => col), cards };
}
