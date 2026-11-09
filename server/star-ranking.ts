import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository, StarRanking, StarRankingEntry } from '../shared/contracts';
import { DemoAdapter, DEMO_USERS } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';

const MAX_PROJECTS = 500, PAGE_SIZE = 50;
const invalid = () => new PortalError(502, 'INVALID_RANKING_RESPONSE', '项目统计数据无效，请稍后重试。');
async function mapBounded<T, R>(items: T[], read: (item: T) => Promise<R>): Promise<R[]> {
  const result: R[] = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, items.length) }, async () => { while (next < items.length) { const index = next++; result[index] = await read(items[index]); } }));
  return result;
}
export async function readStarRanking(adapter: DemoAdapter | GiteaAdapter, identity: Identity, options: { page: number; limit: number; query: string }): Promise<StarRanking> {
  const deadline = Date.now() + 25_000;
  const timely = () => { if (Date.now() > deadline) throw new PortalError(503, 'RANKING_TIMEOUT', '项目统计耗时较长，请稍后重试。'); };
  let candidates: Repository[] = [], limited = false;
  if (adapter instanceof DemoAdapter) {
    const page = await adapter.list(identity, { scope: 'campus', query: '', page: 1, limit: MAX_PROJECTS, sort: 'alpha' });
    candidates = page.items; limited = page.total > MAX_PROJECTS;
  } else {
    const ids = new Set<number>();
    for (let page = 1; page <= MAX_PROJECTS / PAGE_SIZE; page++) {
      timely();
      const query = new URLSearchParams({ q: '', private: 'false', is_private: 'false', sort: 'id', order: 'asc', limit: String(PAGE_SIZE), page: String(page) });
      const { data, headers } = await adapter.request<{ data: Array<{ id: number }> }>(`/api/v1/repos/search?${query}`, identity);
      if (!data || !Array.isArray(data.data) || data.data.length > PAGE_SIZE || data.data.some(item => !item || !Number.isSafeInteger(item.id) || item.id <= 0)) throw invalid();
      let repeated = false;
      const fresh = data.data.filter(item => { if (ids.has(item.id)) { repeated = true; return false; } ids.add(item.id); return true; });
      const repos = await mapBounded(fresh, async item => {
        timely(); try { const repo = await adapter.repo(identity, item.id); if (repo.visibility !== 'campus' || !repo.permissions.read) { limited = true; return null; } return repo; }
        catch (error) { if (error instanceof PortalError && error.status === 404) { limited = true; return null; } throw error; }
      });
      candidates.push(...repos.filter((repo): repo is Repository => repo !== null));
      if (repeated) { limited = true; break; }
      const count = headers.get('x-total-count');
      if (data.data.length < PAGE_SIZE || count !== null && /^\d+$/.test(count) && Number.isSafeInteger(Number(count)) && page * PAGE_SIZE >= Number(count)) break;
      if (page === MAX_PROJECTS / PAGE_SIZE) limited = true;
    }
  }
  // Owner profiles are read only for currently public projects; never list private owners.
  const profiles = new Map<string, { id: number; login: string; name: string } | null>();
  await mapBounded([...new Set(candidates.map(repo => repo.owner))], async login => {
    timely();
    if (adapter instanceof DemoAdapter) { const user = DEMO_USERS[login]; profiles.set(login, user ? { id: user.id, login, name: user.name } : null); return; }
    try {
      const { data } = await adapter.request<{ id: number; login: string; type: string; full_name?: string }>(`/api/v1/users/${encodeURIComponent(login)}`, identity);
      if (!data || !Number.isSafeInteger(data.id) || data.id <= 0 || data.login !== login || !['User', 'Organization', 'Bot'].includes(data.type) || data.full_name !== undefined && (typeof data.full_name !== 'string' || data.full_name.length > 200)) throw invalid();
      profiles.set(login, data.type === 'User' ? { id: data.id, login, name: data.full_name || login } : null);
    } catch (error) { if (error instanceof PortalError && error.status === 404) { limited = true; profiles.set(login, null); } else throw error; }
  });
  // Read again after the entire scan, so an earlier project made private is excluded.
  const checked = await mapBounded(candidates, async candidate => {
    timely();
    try {
      const repo = await adapter.repo(identity, candidate.id);
      if (repo.id !== candidate.id || repo.owner !== candidate.owner || repo.name !== candidate.name || repo.visibility !== 'campus' || !repo.permissions.read) { limited = true; return null; }
      return repo;
    } catch (error) { if (error instanceof PortalError && error.status === 404) { limited = true; return null; } throw error; }
  });
  const people = new Map<string, StarRankingEntry>(); let rankedProjects = 0;
  for (const repo of checked) {
    if (!repo) continue;
    const owner = profiles.get(repo.owner);
    if (!owner || repo.ownerType === 'organization') continue;
    if (repo.ownerId !== undefined && repo.ownerId !== owner.id) throw invalid();
    if (!Number.isSafeInteger(repo.stars) || repo.stars < 0) throw invalid();
    const entry = people.get(owner.login) || { rank: 0, login: owner.login, name: owner.name, totalStars: 0, projectCount: 0, projects: [] };
    entry.totalStars += repo.stars; if (!Number.isSafeInteger(entry.totalStars)) throw invalid();
    entry.projectCount++; entry.projects.push({ id: repo.id, name: repo.name, stars: repo.stars }); rankedProjects++;
    people.set(owner.login, entry);
  }
  const entries = [...people.values()].sort((a, b) => b.totalStars - a.totalStars || a.login.toLowerCase().localeCompare(b.login.toLowerCase(), 'en'));
  entries.forEach((entry, index) => { entry.rank = index && entries[index - 1].totalStars === entry.totalStars ? entries[index - 1].rank : index + 1; entry.projects.sort((a, b) => b.stars - a.stars || a.id - b.id); });
  const me = people.get(identity.user.login), needle = options.query.toLocaleLowerCase();
  const matched = entries.filter(entry => `${entry.login} ${entry.name}`.toLocaleLowerCase().includes(needle));
  timely();
  return { items: matched.slice((options.page - 1) * options.limit, options.page * options.limit), total: matched.length, page: options.page, pageSize: options.limit, scannedProjects: checked.filter(Boolean).length, rankedProjects, limited, asOf: new Date().toISOString(), viewer: me ? { rank: me.rank, login: me.login, name: me.name, totalStars: me.totalStars, projectCount: me.projectCount } : null };
}
export function starRankingRoutes(app: FastifyInstance, adapter: DemoAdapter | GiteaAdapter, requireUser: (request: FastifyRequest) => Promise<Identity>) {
  app.get('/api/portal/v1/discovery/leaderboard', async request => {
    const identity = await requireUser(request), query = request.query as Record<string, unknown>;
    const bad = () => new PortalError(400, 'INVALID_RANKING_QUERY', '排行榜分页或搜索参数无效。');
    const number = (raw: unknown, fallback: number, max: number) => { if (raw === undefined) return fallback; if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) > max) throw bad(); return Number(raw); };
    if (Object.keys(query).some(key => !['page', 'limit', 'query'].includes(key)) || query.query !== undefined && (typeof query.query !== 'string' || query.query.length > 100)) throw bad();
    const result = await readStarRanking(adapter, identity, { page: number(query.page, 1, 10000), limit: number(query.limit, 20, 50), query: (query.query as string || '').trim() });
    const fresh = await requireUser(request); if (fresh.user.id !== identity.user.id || fresh.user.login !== identity.user.login) throw new PortalError(409, 'RANKING_CHANGED', '身份已变化，请刷新排行榜。');
    return result;
  });
}
