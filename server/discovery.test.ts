import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { GiteaAdapter } from './gitea';
import { DemoAdapter } from './demo';
import { PortalError } from './domain';
import { discoveryOptions } from './discovery-options';
import { readStarRanking, starRankingRoutes } from './star-ranking';

const identity = { user: { id: 1, login: 'alice', name: 'Alice' }, accessToken: 'test-token' };
const config = { giteaUrl: 'https://gitea.example', portalOrigin: 'http://127.0.0.1:4180', clientId: 'test', clientSecret: 'test' };
const repo = (id: number, login: string, ownerId: number, stars: number, extra = {}) => ({ id, name: `project-${id}`, owner: { id: ownerId, login, type: 'User' }, private: false, stars_count: stars, default_branch: 'main', permissions: { pull: true }, ...extra });
function fixture(repos = [repo(1, 'alice', 1, 4), repo(2, 'alice', 1, 6), repo(3, 'bob', 2, 10), repo(4, 'carol', 3, 4), repo(5, 'secret-owner', 4, 999, { private: true }), repo(6, 'lab', 5, 500, { owner: { id: 5, login: 'lab', type: 'Organization' } })], options: { revoke?: number; invalidStars?: boolean } = {}) {
  const calls: string[] = [], reads = new Map<number, number>();
  const adapter = new GiteaAdapter(config, async url => {
    const u = new URL(String(url)); calls.push(u.pathname + u.search);
    if (u.pathname === '/api/v1/repos/search') { const page = Number(u.searchParams.get('page')), limit = Number(u.searchParams.get('limit')); return Response.json({ data: repos.slice((page - 1) * limit, page * limit) }, { headers: { 'x-total-count': String(repos.length) } }); }
    if (u.pathname.startsWith('/api/v1/users/')) { const login = decodeURIComponent(u.pathname.split('/').at(-1)!); const r = repos.find(r => r.owner.login === login)!; return Response.json({ id: r.owner.id, login, type: r.owner.type, full_name: login.toUpperCase() }); }
    const id = Number(u.pathname.split('/').at(-1)), value = repos.find(r => r.id === id)!; reads.set(id, (reads.get(id) || 0) + 1);
    return Response.json({ ...value, ...(options.revoke === id && reads.get(id)! > 1 ? { private: true } : {}), ...(options.invalidStars ? { stars_count: -3 } : {}) });
  });
  return { adapter, calls };
}
test('ranking totals all personal public projects, excludes private/org owners and shares tie ranks', async () => {
  const { adapter, calls } = fixture(); const result = await readStarRanking(adapter, identity, { page: 1, limit: 20, query: '' });
  assert.deepEqual(result.items.map(r => [r.login, r.totalStars, r.projectCount, r.rank]), [['alice', 10, 2, 1], ['bob', 10, 1, 1], ['carol', 4, 1, 3]]);
  assert.equal(result.rankedProjects, 4); assert.equal(result.viewer?.rank, 1); assert.ok(!JSON.stringify(result).includes('secret-owner')); assert.ok(!calls.some(c => c.includes('/users/secret-owner')));
});
test('user search and pagination retain the global rank instead of reranking one visible page', async () => {
  const { adapter } = fixture(); const filtered = await readStarRanking(adapter, identity, { page: 1, limit: 1, query: 'carol' });
  assert.equal(filtered.items[0].rank, 3); assert.equal(filtered.total, 1);
  const page = await readStarRanking(adapter, identity, { page: 2, limit: 1, query: '' }); assert.equal(page.items[0].login, 'bob'); assert.equal(page.items[0].rank, 1);
});
test('ranking scans further upstream pages before aggregating and limits oversized catalogues honestly', async () => {
  const { adapter, calls } = fixture(Array.from({ length: 51 }, (_, n) => repo(n + 1, 'alice', 1, 2)));
  const result = await readStarRanking(adapter, identity, { page: 1, limit: 20, query: '' }); assert.equal(result.items[0].totalStars, 102); assert.equal(result.items[0].projectCount, 51); assert.equal(result.limited, false); assert.ok(calls.some(c => c.includes('page=2')));
  const large = fixture(Array.from({ length: 501 }, (_, n) => repo(n + 1, 'alice', 1, 1)));
  const bounded = await readStarRanking(large.adapter, identity, { page: 1, limit: 20, query: '' }); assert.equal(bounded.limited, true); assert.equal(bounded.scannedProjects, 500); assert.equal(bounded.items[0].totalStars, 500);
});
test('a repository made private after its owner profile was read is excluded from the final payload', async () => {
  const { adapter } = fixture(undefined, { revoke: 2 }); const result = await readStarRanking(adapter, identity, { page: 1, limit: 20, query: '' });
  assert.equal(result.items.find(r => r.login === 'alice')?.totalStars, 4); assert.equal(result.limited, true); assert.ok(!result.items.flatMap(p => p.projects).some(p => p.id === 2));
});
test('malformed star counts fail instead of producing an apparently valid zero ranking', async () => {
  const { adapter } = fixture(undefined, { invalidStars: true }); await assert.rejects(readStarRanking(adapter, identity, { page: 1, limit: 20, query: '' }), (error: unknown) => error instanceof PortalError && error.status === 502);
});
test('sort/filter validation rejects duplicates, unknown sort values and another user identity', () => {
  assert.deepEqual(discoveryOptions({}), { sort: 'updated', filter: 'all' });
  assert.deepEqual(discoveryOptions({ language: 'Python', college: 'cs', topic: 'ai' }), { sort: 'updated', filter: 'all', language: 'Python', college: 'cs', topic: 'ai' });
  for (const query of [{ sort: 'weekly' }, { sort: ['stars', 'alpha'] }, { filter: 'other-user' }, { college: 'invalid-college' }, { language: ['Python', 'Java'] }, { topic: 'x'.repeat(51) }]) assert.throws(() => discoveryOptions(query), PortalError);
});
test('Gitea backfills primary language, handles empty repos and filters across upstream pages before slicing', async () => {
  const repos = [
    repo(1, 'alice', 1, 5, { language: '', topics: ['luojia-college-cs', 'algorithms'], empty: false }),
    repo(2, 'bob', 2, 12, { language: '', topics: [], empty: true }),
    repo(3, 'carol', 3, 20, { language: 'Java', topics: ['luojia-college-se', 'web'], empty: false }),
    repo(4, 'alice', 1, 9, { language: '', topics: [], empty: false }),
    repo(5, 'secret', 4, 99, { language: 'Python', topics: ['luojia-college-cs'], private: true }),
  ];
  const calls: string[] = [];
  const adapter = new GiteaAdapter(config, async url => {
    const u = new URL(String(url));
    calls.push(u.pathname + u.search);
    if (u.pathname === '/api/v1/repos/search') {
      const page = Number(u.searchParams.get('page')), limit = Number(u.searchParams.get('limit'));
      return Response.json({ data: repos.slice((page - 1) * limit, page * limit) }, { headers: { 'x-total-count': String(repos.length) } });
    }
    if (u.pathname.startsWith('/api/v1/repositories/')) {
      const id = Number(u.pathname.split('/').at(-1));
      return Response.json(repos.find(r => r.id === id)!);
    }
    if (u.pathname.endsWith('/languages')) {
      if (u.pathname.includes('/project-1/')) return Response.json({ Python: 2400, Shell: 120 });
      if (u.pathname.includes('/project-4/')) return Response.json({ Python: 1800 });
      return Response.json({});
    }
    if (u.pathname.endsWith('/topics')) {
      if (u.pathname.includes('/project-4/')) return Response.json({ topics: ['luojia-college-cs', 'algorithms'] });
      return Response.json({ topics: [] });
    }
    throw new Error('Unexpected ' + u.pathname);
  });

  const unfiltered = await adapter.list(identity, { scope: 'campus', query: '', page: 1, limit: 12 });
  const r1 = unfiltered.items.find(r => r.id === 1)!, r2 = unfiltered.items.find(r => r.id === 2)!;
  assert.equal(r1.language, 'Python');
  assert.equal(r2.language, '');
  assert.ok(!calls.some(c => c.includes('/project-2/languages')));

  const filtered = await adapter.list(identity, { scope: 'campus', query: '', page: 1, limit: 1, sort: 'stars', language: 'Python', college: 'cs', topic: 'algorithms' });
  assert.equal(filtered.total, 2);
  assert.equal(filtered.items.length, 1);
  assert.equal(filtered.items[0].id, 4);
  assert.equal(filtered.items[0].college, 'cs');
});
test('demo metadata filters combine with keyword and filter before pagination; legacy repos without college do not fail', async () => {
  const adapter = new DemoAdapter(), lin = { user: { id: 1, login: 'lin', name: 'Lin' } };
  const pyCs = await adapter.list(lin, { scope: 'campus', query: '文献', page: 1, limit: 12, language: 'Python', college: 'cs', topic: '数字人文' });
  assert.equal(pyCs.total, 1);
  assert.equal(pyCs.items[0].name, 'digital-humanities');
  const legacyVisible = await adapter.list(lin, { scope: 'campus', query: 'east-lake', page: 1, limit: 12 });
  assert.equal(legacyVisible.items[0].college, undefined);
  const legacyExcluded = await adapter.list(lin, { scope: 'campus', query: 'east-lake', page: 1, limit: 12, college: 'cs' });
  assert.equal(legacyExcluded.total, 0);
});
test('Gitea applies sorting and current-user filters upstream before pagination', async () => {
  const urls: URL[] = []; const adapter = new GiteaAdapter(config, async url => { const u = new URL(String(url)); urls.push(u); return Response.json({ data: [] }, { headers: { 'x-total-count': '0' } }); });
  await adapter.list(identity, { scope: 'mine', query: '', page: 2, limit: 12, sort: 'stars', filter: 'starred' });
  assert.equal(urls[0].searchParams.get('sort'), 'stars'); assert.equal(urls[0].searchParams.get('page'), '2'); assert.equal(urls[0].searchParams.get('starredBy'), '1'); assert.equal(urls[0].searchParams.has('uid'), false);
  await adapter.list(identity, { scope: 'campus', query: '', page: 1, limit: 12, sort: 'alpha', filter: 'owned' });
  assert.equal(urls[1].searchParams.get('order'), 'asc'); assert.equal(urls[1].searchParams.get('uid'), '1'); assert.equal(urls[1].searchParams.get('exclusive'), 'true'); assert.equal(urls[1].searchParams.get('is_private'), 'false');
});
test('demo sorts before slicing and favourite filters still hide inaccessible private projects', async () => {
  const adapter = new DemoAdapter(), lin = { user: { id: 1, login: 'lin', name: 'Lin' } };
  const sorted = await adapter.list(lin, { scope: 'mine', query: '', page: 1, limit: 1, sort: 'stars' }); assert.equal(sorted.items[0].stars, 35);
  adapter.starred.get('lin')!.add(8);
  const fav = await adapter.list(lin, { scope: 'mine', query: '', page: 1, limit: 12, filter: 'starred' }); assert.deepEqual(fav.items.map(r => r.id).sort(), [1, 4]);
  const owned = await adapter.list(lin, { scope: 'mine', query: '', page: 1, limit: 12, filter: 'owned' }); assert.equal(owned.total, 0);
});
test('ranking endpoint requires login, rejects invalid query and checks identity again after aggregation', async () => {
  for (const scenario of ['anonymous', 'bad-query', 'changed']) {
    const app = Fastify(); let count = 0; const { adapter } = fixture();
    app.setErrorHandler((error, _request, reply) => reply.code(error instanceof PortalError ? error.status : 500).send({ error: 'hidden' }));
    starRankingRoutes(app, adapter, async () => { count++; if (scenario === 'anonymous') throw new PortalError(401, 'LOGIN_REQUIRED', 'login'); return scenario === 'changed' && count > 1 ? { user: { id: 9, login: 'other', name: 'Other' } } : identity; });
    try { const response = await app.inject('/api/portal/v1/discovery/leaderboard' + (scenario === 'bad-query' ? '?owner=alice' : '')); assert.equal(response.statusCode, scenario === 'anonymous' ? 401 : scenario === 'bad-query' ? 400 : 409); } finally { await app.close(); }
  }
});
