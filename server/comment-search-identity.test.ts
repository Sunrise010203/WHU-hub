import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { searchComments } from './comment-search';

async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const f = await issueEditingFixture(t, {}), fixed: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, refreshed = structuredClone(fixed), initial = structuredClone(fixed);
  const state = { reads: 0, mutateAt: 0, mutate: () => {}, tokens: [] as string[] };
  const row = { id: 1, user: { id: 2, login: 'member' }, body: 'PRIVATE needle', created_at: '2026-11-14T00:00:00Z', updated_at: '2026-11-14T00:00:00Z', issue_url: 'http://127.0.0.1:3980/owner/target/issues/1', pull_request_url: '' };
  f.state.hook = (p,_m,q) => {
    if (!p.includes('/issues/')) return; if (++state.reads === state.mutateAt) state.mutate();
    if (p.endsWith('/issues/comments')) return Response.json(new URLSearchParams(q).get('page') === '1' ? [row] : []);
    if (p.endsWith('/comments/1')) return Response.json(row);
    if (p.endsWith('/issues/1')) return Response.json({ id: 20, number: 1, title: 'PRIVATE title', state: 'open', pull_request: null, repository: { id: 10, owner: 'owner', name: 'target' } });
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, async (url,init) => { if (new URL(String(url)).pathname.includes('/issues/')) state.tokens.push(new Headers(init?.headers).get('authorization')!); return f.fetcher(url,init); });
  let opening = true, first = true;
  const read = () => searchComments(adapter, { q: 'needle', repositories: [10], kind: 'all', state: 'all' }, async () => { if (first) { first=false;return initial; } return structuredClone(refreshed); }, async id => { const identity=opening?fixed:structuredClone(refreshed);opening=false;return {identity,repo:await adapter.repo(identity,id)}; });
  return { ...f, fixed, refreshed, initial, search: state, read };
}
const rejected = (status = 401) => (e: any) => e.status === status && !/PRIVATE/.test(e.message);
for (const kind of ['token','grant']) test('comment search initial actual-dispatch '+kind+' mismatch stops before reading any comment', async t => {
  const f=await fixture(t);if(kind==='token')f.fixed.accessToken='replacement';else f.fixed.oauthScopes=[...OAUTH_SCOPES,'read:notification'];await assert.rejects(f.read(),rejected());assert.equal(f.search.reads,0);
});
for (const at of [1,2,4,6,8,11]) test('comment search fixed dispatch token mutation after observation'+at+' cannot hide behind detached refreshed identity', async t => {
  const f=await fixture(t);f.search.mutateAt=at;f.search.mutate=()=>{f.fixed.accessToken='replacement';};await assert.rejects(f.read(),rejected());assert.equal(f.search.reads,at);assert.ok(f.search.tokens.every(t=>t==='Bearer original'));assert.equal(f.writes().length,0);
});
for (const kind of ['initial-token','fixed-actor','fixed-grant','refreshed-token','refreshed-actor','unsupported']) test('comment search final '+kind+' mutation invalidates the whole private result', async t => {
  const f=await fixture(t);f.search.mutateAt=11;f.search.mutate=()=>{if(kind==='initial-token')f.initial.accessToken='replacement';if(kind==='fixed-actor')f.fixed.user.id=9;if(kind==='fixed-grant')f.fixed.oauthScopes=[...OAUTH_SCOPES,'read:notification'];if(kind==='refreshed-token')f.refreshed.accessToken='replacement';if(kind==='refreshed-actor')f.refreshed.user.id=9;if(kind==='unsupported')f.fixed.oauthScopes=['read:user'];};await assert.rejects(f.read(),rejected(kind==='unsupported'?403:401));assert.equal(f.search.reads,11);
});
test('comment search stable detached identities and reordered exact grant still return current matches with zero writes', async t => {
  const f=await fixture(t);f.refreshed.oauthScopes=[...f.refreshed.oauthScopes!].reverse();f.fixed.oauthScopes=[...f.fixed.oauthScopes!].reverse();const r=await f.read();assert.equal(r.comments.length,1);assert.equal(f.search.reads,11);assert.equal(f.writes().length,0);
});
