import assert from 'node:assert/strict';
import type { Repository } from '../shared/contracts';
import type { DependencyEdit } from '../shared/issue-dependencies';
import { randomUUID } from 'node:crypto';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { missing, type Identity } from './domain';
import { dependencyHash } from './issue-dependencies';
import { IssueDependencies } from './issue-dependencies-execution';
import { IssueDependencyStore } from './issue-dependencies-store';

export function dependencyExecutionFixture(file = ':memory:') {
  const identity: Identity = { user: { id: 4, login: 'writer', name: 'Writer' }, accessToken: 'PRIVATE-TOKEN', oauthScopes: [...OAUTH_SCOPES] };
  const repo = (id: number): Repository => ({ id, ownerId: 1, ownerType: 'individual', owner: 'owner', name: id === 10 ? 'source' : 'peer', description: '', createdAt: '2026-11-21T00:00:00Z', updatedAt: '2026-11-21T00:00:00Z', visibility: 'private', language: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], archived: false, issuesEnabled: true, pullsEnabled: true, permissions: { read: true, write: id === 10, admin: false } });
  const repos = new Map([[10, repo(10)], [20, repo(20)]]), nodes = new Map([1, 2, 3, 4].map(id => [id, { id, repository_id: id === 2 ? 20 : 10, owner: 'owner', repository: id === 2 ? 'peer' : 'source', number: id, kind: id === 2 || id === 4 ? 'pull' : 'issue', title: 'PRIVATE-TITLE-' + id, state: 'open' }]));
  const edges = new Set<string>(), posts: any[] = [], audits: any[] = [], denied = new Set<number>();
  const state = { dependenciesEnabled: true, crossRepositoryEnabled: true, before: undefined as undefined | ((event: string, detail: string) => void), afterPost: undefined as undefined | (() => void), malformed: false };
  const context = (number: number, dep: number) => {
    const issue = nodes.get(number)!, dependency = nodes.get(dep)!;
    const c = { capability: 'issue-dependencies-guarded-v1', issue, dependency, dependencies: [...edges].filter(e => e.startsWith(issue.id + ':')).map(e => nodes.get(Number(e.split(':')[1]))!).sort((a, b) => a.id - b.id), blocks: [...edges].filter(e => e.endsWith(':' + issue.id)).map(e => nodes.get(Number(e.split(':')[0]))!).sort((a, b) => a.id - b.id), repository_archived: repos.get(10)!.archived, dependencies_enabled: state.dependenciesEnabled, cross_repository_enabled: state.crossRepositoryEnabled, revision: '', complete: true };
    c.revision = dependencyHash([identity.user.id, c]); return c;
  };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), number = Number(u.pathname.match(/\/issues\/(\d+)\//)?.[1]), method = init?.method || 'GET';
    assert.match(u.pathname, /^\/api\/v1\/repos\/owner\/source\/issues\/\d+\/dependencies\/reliable$/);
    if (method === 'GET') return Response.json(context(number, Number(u.searchParams.get('dependency_id'))), { headers: { 'X-Gitea-Issue-Dependencies': 'guarded-v1', 'Cache-Control': 'no-store, private' } });
    const body = JSON.parse(String(init?.body)); posts.push({ number, ...body });
    if (body.expected_revision !== context(number, body.dependency_id).revision) return new Response(null, { status: 409 });
    const key = number + ':' + body.dependency_id;
    if (body.operation === 'add') edges.add(key); else edges.delete(key);
    const result = structuredClone(context(number, body.dependency_id)); state.afterPost?.();
    return Response.json(state.malformed ? {} : result, { headers: { 'X-Gitea-Issue-Dependencies': 'guarded-v1', 'Cache-Control': 'no-store, private' } });
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:9999', portalOrigin: 'http://127.0.0.1:4180', clientId: 'fixture', clientSecret: 'fixture' }, fetcher);
  const access = async (id: number) => { if (denied.has(id)) throw missing(); return { identity, repo: structuredClone(repos.get(id)!) }; };
  const store = new IssueDependencyStore(file), service = new IssueDependencies(adapter, store, 10, access, (event, repo, actor, detail) => { audits.push({ event, repo, actor, detail }); state.before?.(event, detail); });
  const edits = [{ kind: 'issue' as const, number: 1, dependencyId: 2, operation: 'add' as const }];
  const confirmation = async (selected: DependencyEdit[] = edits) => ({ edits: selected, operationId: randomUUID(), expectedRevision: (await service.preview({ edits: selected })).revision, confirm: true, nonAtomic: true });
  return { identity, repos, nodes, edges, posts, audits, denied, state, adapter, store, service, edits, confirmation, fetcher };
}
