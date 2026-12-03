import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { HighlightRepository, HomeHighlights } from '../shared/home-highlights';
import type { Identity } from './domain';
import { PortalError } from './domain';
import type { GiteaAdapter } from './gitea';
import type { PublicationDiscovery } from './publication-review-store';

type Candidate = HighlightRepository & { approvedAt: string | null; stars: number; downloads: number };
const limit = 5, batchSize = 8, deadlineMs = 15_000;
const timedOut = () => new PortalError(503, 'HOME_HIGHLIGHTS_TIMEOUT', '校内推荐与排行暂未读取完成，请重试。');
const base = ({ id, owner, name, commit }: Candidate): HighlightRepository => ({ id, owner, name, commit });
function top(candidates: Candidate[], score: (candidate: Candidate) => number) {
  return candidates.map(candidate => ({ candidate, score: score(candidate) })).filter(item => Number.isFinite(item.score))
    .sort((a, b) => b.score - a.score || a.candidate.id - b.candidate.id)
    .slice(0, limit).map(item => item.candidate);
}
function rank(candidates: Candidate[]): HomeHighlights {
  return {
    recommended: top(candidates, c => c.approvedAt === null ? NaN : Date.parse(c.approvedAt)).map(c => ({ ...base(c), approvedAt: c.approvedAt! })),
    mostStarred: top(candidates, c => c.stars || NaN).map(c => ({ ...base(c), stars: c.stars })),
    mostDownloaded: top(candidates, c => c.downloads || NaN).map(c => ({ ...base(c), downloads: c.downloads })),
  };
}
type Current = (request: FastifyRequest) => Promise<Identity>;
export function homeHighlightsRoutes(app: FastifyInstance, adapter: GiteaAdapter, current: Current, discovery: PublicationDiscovery) {
  app.get('/api/portal/v1/discovery/home-highlights', async (request, reply) => {
    reply.header('Cache-Control', 'no-store, private').header('Vary', 'Cookie');
    const identity = await current(request);
    const { id: userId, login } = identity.user;
    const candidates = new Map<number, Candidate>();
    const deadline = Date.now() + deadlineMs;
    let expired = false;
    const timely = () => { if (expired || Date.now() >= deadline) throw timedOut(); };
    async function refresh(ids: number[]) {
      for (let start = 0; start < ids.length; start += batchSize) {
        timely();
        await Promise.all(ids.slice(start, start + batchSize).map(async id => {
          candidates.delete(id);
          try {
            if (!discovery.discoveryPublication(id)) return;
            const repo = await adapter.repo(identity, id);
            const published = discovery.discoveryPublication(id);
            if (!published || repo.id !== id || repo.visibility !== 'campus' || !repo.permissions.read) return;
            if (![repo.stars, published.downloads].every(n => Number.isSafeInteger(n) && n >= 0)) {
              throw new PortalError(502, 'INVALID_HOME_HIGHLIGHTS', '仓库统计数据无效，请重试。');
            }
            candidates.set(id, { id, owner: repo.owner, name: repo.name, commit: published.commit,
              approvedAt: published.approvedAt, stars: repo.stars, downloads: published.downloads });
          } catch (error) {
            if (!(error instanceof PortalError && error.status === 404)) throw error;
          }
        }));
      }
    }
    async function read() {
      await refresh(discovery.discoveryCandidates());
      const idsFor = (result: HomeHighlights) => [...new Set(
        [...result.recommended, ...result.mostStarred, ...result.mostDownloaded].map(row => row.id),
      )];
      for (;;) {
        timely();
        const ids = idsFor(rank([...candidates.values()]));
        await refresh(ids);
        const verified = await current(request);
        if (verified.user.id !== userId || verified.user.login !== login) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
        const checked = new Set(ids);
        for (const id of checked) {
          const item = candidates.get(id), published = discovery.discoveryPublication(id);
          if (!published) candidates.delete(id);
          else if (!item || item.commit !== published.commit || item.approvedAt !== published.approvedAt) checked.delete(id);
        }
        const result = rank([...candidates.values()]);
        // If a finalist disappeared, check its replacement before exposing any metadata.
        if (idsFor(result).every(id => checked.has(id))) return result;
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([read(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => { expired = true; reject(timedOut()); }, deadlineMs);
      })]);
    } finally { clearTimeout(timer); }
  });
}
