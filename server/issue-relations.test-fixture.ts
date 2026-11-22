import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import type { RelationEdit, RelationEdge } from '../shared/issue-relations';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { missing, type Identity } from './domain';
import { relationHash } from './issue-relations';
import { IssueRelations } from './issue-relations-execution';
import { IssueRelationStore } from './issue-relations-store';

export function relationExecutionFixture(file = ':memory:') {
  const identity: Identity = { user: { id: 4, login: 'writer', name: 'Writer' }, accessToken: 'PRIVATE-TOKEN', oauthScopes: [...OAUTH_SCOPES] };
  const repo = (id: number): Repository => ({ id, ownerId: 1, ownerType: 'individual', owner: 'owner', name: id === 10 ? 'source' : 'peer', description: '', createdAt: '2026-11-22T00:00:00Z', updatedAt: '2026-11-22T00:00:00Z', visibility: 'private', language: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], archived: false, issuesEnabled: true, pullsEnabled: true, permissions: { read: true, write: true, admin: false } });
  const repos = new Map([[10, repo(10)], [20, repo(20)]]), nodes = new Map([1, 2, 3, 4].map(id => [id, { id, repository_id: id === 2 ? 20 : 10, owner: 'owner', repository: id === 2 ? 'peer' : 'source', number: id, kind: id === 2 || id === 4 ? 'pull' as const : 'issue' as const, title: 'PRIVATE-TITLE-' + id, state: 'open' as 'open' | 'closed' }]));
  const edges = new Set<string>(), posts: any[] = [], audits: any[] = [], denied = new Set<number>();
  const state = { before: undefined as undefined | ((event: string, detail: string) => void), afterPost: undefined as undefined | (() => void), malformed: false, rejectPostAt: 0 };
  const key = (type: string, source: number, target: number) => `${type}:${type === 'related' ? Math.min(source, target) : source}:${type === 'related' ? Math.max(source, target) : target}`;
  const context = (number: number, targetId: number) => {
    const issue = nodes.get(number)!, target = nodes.get(targetId)!;
    const relations = [...edges].map(e => { const [type, source, target] = e.split(':'); return { type, source: nodes.get(Number(source))!, target: nodes.get(Number(target))! } as RelationEdge; }).filter(e => e.source.id === issue.id || e.target.id === issue.id).sort((a, b) => a.type === b.type ? a.source.id - b.source.id || a.target.id - b.target.id : a.type < b.type ? -1 : 1);
    const children = { open: 0, closed: 0, total: 0 };
    for (const e of relations) if (e.type === 'parent' && e.target.id === issue.id) { children.total++; children[e.source.state]++; }
    const c = { capability: 'issue-relations-guarded-v1', issue, target, relations, children, repository_archived: repos.get(issue.repository_id)!.archived, target_repository_archived: repos.get(target.repository_id)!.archived, revision: '', complete: true };
    c.revision = relationHash([identity.user.id, c]); return c;
  };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), number = Number(u.pathname.match(/\/issues\/(\d+)\//)?.[1]), method = init?.method || 'GET';
    assert.match(u.pathname, /^\/api\/v1\/repos\/owner\/source\/issues\/\d+\/relations\/reliable$/);
    if (method === 'GET') return Response.json(context(number, Number(u.searchParams.get('target_id'))), { headers: { 'X-Gitea-Issue-Relations': 'guarded-v1', 'Cache-Control': 'no-store, private' } });
    const body = JSON.parse(String(init?.body)); posts.push({ number, ...body });
    if (body.expected_revision !== context(number, body.target_id).revision || posts.length === state.rejectPostAt) return new Response(null, { status: 409 });
    const edge = key(body.type, number, body.target_id);
    if (body.operation === 'add') edges.add(edge); else edges.delete(edge);
    const result = structuredClone(context(number, body.target_id)); state.afterPost?.();
    return Response.json(state.malformed ? {} : result, { headers: { 'X-Gitea-Issue-Relations': 'guarded-v1', 'Cache-Control': 'no-store, private' } });
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:9999', portalOrigin: 'http://127.0.0.1:4180', clientId: 'fixture', clientSecret: 'fixture' }, fetcher);
  const access = async (id: number) => { if (denied.has(id)) throw missing(); return { identity, repo: structuredClone(repos.get(id)!) }; };
  const store = new IssueRelationStore(file), service = new IssueRelations(adapter, store, 10, access, (event, repo, actor, detail) => { audits.push({ event, repo, actor, detail }); state.before?.(event, detail); });
  const edits: RelationEdit[] = [{ kind: 'issue', number: 1, targetId: 2, type: 'related', operation: 'add' }];
  const confirmation = async (selected: RelationEdit[] = edits) => ({ edits: selected, operationId: randomUUID(), expectedRevision: (await service.preview({ edits: selected })).revision, confirm: true, nonAtomic: true });
  return { identity, repos, nodes, edges, posts, audits, denied, state, adapter, store, service, edits, confirmation, fetcher, key };
}
