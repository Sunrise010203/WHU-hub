import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import type { MembershipEdit } from '../shared/project-membership';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { missing, type Identity } from './domain';
import { membershipHash } from './project-membership-reliable';
import { membershipContextFixture, membershipRowFixture } from './project-membership-native.test-fixture';
import { ProjectMembershipStore } from './project-membership-store';
import { ProjectMembership } from './project-membership-execution';

export function membershipExecutionFixture(file = ':memory:') {
  const identity: Identity = { user: { id: 4, login: 'writer', name: 'Writer' }, accessToken: 'PRIVATE-TOKEN', oauthScopes: [...OAUTH_SCOPES] };
  const repo: Repository = { id: 1, ownerId: 2, ownerType: 'organization', owner: 'owner', name: 'source', description: '', createdAt: '2026-11-22T00:00:00Z', updatedAt: '2026-11-22T00:00:00Z', visibility: 'private', language: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], archived: false, projectsEnabled: true, issuesEnabled: true, pullsEnabled: true, permissions: { read: true, write: false, admin: false } };
  const model = membershipContextFixture(), nodes = new Map(Array.from({ length: 61 }, (_, i) => { const id = i + 10, c = membershipContextFixture(id); return [id, c.issues.find(n => n.issue.id === id)!]; }));
  model.other_memberships = [{ ...membershipRowFixture(101, 10, null), project_id: 9 }];
  const posts: any[] = [], gets: number[] = [], audits: string[] = [];
  const state = { denied: false, nextRow: 4, malformed: false, drop: false, rejectAt: 0, afterPost: undefined as undefined | (() => void), before: undefined as undefined | ((event: string, detail: string) => void) };
  const context = (target: number) => {
    const c = structuredClone(model); c.target_id = target; c.repository_archived = repo.archived!;
    const ids = new Set([...c.members.map(m => m.issue_id), ...(target > 0 ? [target] : [])]); c.issues = [...ids].sort((a, b) => a - b).map(id => structuredClone(nodes.get(id)!)); c.other_memberships = c.other_memberships.filter(m => ids.has(m.issue_id));
    c.revision = ''; c.revision = membershipHash([identity.user.id, c]); return c;
  };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)); assert.equal(u.pathname, '/api/v1/repos/owner/source/projects/2/membership/reliable');
    const headers = { 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private' };
    if ((init?.method || 'GET') === 'GET') { const target = Number(u.searchParams.get('target_id')); gets.push(target); return Response.json(context(target), { headers }); }
    const body = JSON.parse(String(init?.body)); posts.push(body); const target = body.target_id || 0;
    if (posts.length === state.rejectAt || body.expected_revision !== context(target).revision) return new Response(null, { status: 409 });
    const member = model.members.find(m => m.issue_id === target), column = body.position?.column_id, unassigned = body.position?.unassigned;
    const rank = (column: number) => { const ranks = model.members.filter(m => m.column_id === column).map(m => BigInt(m.sorting)); return ranks.length ? ranks.reduce((a, b) => a > b ? a : b) + 1n : 0n; };
    if (body.operation === 'attach') model.members.push(membershipRowFixture(state.nextRow++, target, unassigned ? null : column, unassigned ? '0' : rank(column).toString()));
    if (body.operation === 'place') { assert.ok(member); const sorting = unassigned ? '0' : rank(column).toString(); Object.assign(member, membershipRowFixture(member.id, target, unassigned ? null : column, sorting)); }
    if (body.operation === 'detach') model.members = model.members.filter(m => m.issue_id !== target);
    if (body.operation === 'reorder') for (const [i, id] of body.issue_ids.entries()) model.members.find(m => m.issue_id === id)!.sorting = String(i);
    if (body.operation === 'delete-column') {
      const old = model.columns.find(c => c.id === body.column_id)!, moved = model.members.filter(m => m.column_id === body.column_id).sort((a, b) => BigInt(a.sorting) < BigInt(b.sorting) ? -1 : BigInt(a.sorting) > BigInt(b.sorting) ? 1 : a.id - b.id), next = unassigned ? 0n : rank(column);
      for (const [i, m] of moved.entries()) Object.assign(m, membershipRowFixture(m.id, m.issue_id, unassigned ? null : column, unassigned ? '0' : (next + BigInt(i)).toString()));
      model.columns = model.columns.filter(c => c.id !== body.column_id); if (!unassigned) for (const c of model.columns) { if (old.default) c.default = c.id === column; if (c.id === column) c.updated_unix++; }
    }
    if (body.operation === 'delete-project') { model.exists = false; model.project = null; model.columns = []; model.members = []; }
    if (['attach', 'detach'].includes(body.operation) || body.operation === 'place' && !unassigned) nodes.get(target)!.updated_unix++;
    const result = context(target); state.afterPost?.(); if (state.drop) throw Error('Synthetic lost response');
    return Response.json(state.malformed ? {} : result, { headers });
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:9999', portalOrigin: 'http://127.0.0.1:4180', clientId: 'fixture', clientSecret: 'fixture' }, fetcher);
  const access = async (id: number) => { assert.equal(id, 1); if (state.denied) throw missing(); return { identity, repo: structuredClone(repo) }; };
  const store = new ProjectMembershipStore(file), service = new ProjectMembership(adapter, store, 1, 2, access, (event, _repo, _actor, detail) => { audits.push(event); state.before?.(event, detail); });
  const edits: MembershipEdit[] = [{ operation: 'attach', targetId: 13, position: { unassigned: true, columnId: 0 } }];
  const confirmation = async (selected = edits) => ({ operationId: randomUUID(), edits: selected, expectedRevision: (await service.preview({ edits: selected })).revision, confirm: true, nonAtomic: true });
  return { identity, repo, model, nodes, posts, gets, audits, state, adapter, access, store, service, edits, confirmation, fetcher, context };
}
