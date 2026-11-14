import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { MetadataContext } from './issue-metadata';
import { issueTemplateConfig } from './issue-template-config';

async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const f = await issueEditingFixture(t, {});
  f.repo.default_branch = 'main';
  const fixed: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, refreshed = structuredClone(fixed);
  const state = { reads: 0, proofs: 0, mutateAt: 0, mutate: () => {}, tokens: [] as string[] };
  f.state.hook = p => {
    if (!p.includes('/issue_config')) return;
    if (++state.reads === state.mutateAt) state.mutate();
    return Response.json(p.endsWith('/validate') ? { valid: true, message: '' } : { blank_issues_enabled: false, contact_links: [{ name: 'PRIVATE-CONTACT', url: 'https://example.invalid/', about: '' }] });
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, async (url, init) => {
    if (new URL(String(url)).pathname.includes('/issue_config')) state.tokens.push(new Headers(init?.headers).get('authorization')!);
    return f.fetcher(url, init);
  });
  let opening = true;
  const c = await MetadataContext.open(adapter, 10, async id => {
    const identity = opening ? fixed : structuredClone(refreshed); opening = false;
    return { identity, repo: await adapter.repo(identity, id) };
  }, () => { throw Error('No write expected'); }, false);
  const read = () => issueTemplateConfig(c);
  return { ...f, fixed, refreshed, state, c, read };
}
const rejected = (status = 401) => (e: any) => e.status === status && !/PRIVATE/.test(e.message);
for (const kind of ['token', 'grant']) test('config initial fixed/refreshed ' + kind + ' mismatch rejects before native dispatch', async t => {
  const f = await fixture(t); if (kind === 'token') f.refreshed.accessToken = 'replacement'; else f.refreshed.oauthScopes = [...OAUTH_SCOPES, 'read:notification'];
  await assert.rejects(f.read(), rejected()); assert.equal(f.state.reads, 0);
});
for (const at of [1, 2, 3, 4, 5, 6]) test('config fixed token mutation after observation' + at + ' cannot hide behind detached stable refreshed identity', async t => {
  const f = await fixture(t); f.state.mutateAt = at; f.state.mutate = () => { f.fixed.accessToken = 'replacement'; };
  await assert.rejects(f.read(), rejected()); assert.equal(f.state.reads, at); assert.ok(f.state.tokens.every(v => v === 'Bearer original')); assert.equal(f.writes().length, 0);
});
for (const kind of ['actor', 'grant', 'unsupported', 'refreshed-token']) test('config final ' + kind + ' identity mutation discards all output', async t => {
  const f = await fixture(t); f.state.mutateAt = 6; f.state.mutate = () => {
    if (kind === 'actor') f.fixed.user.id = 9; else if (kind === 'refreshed-token') f.refreshed.accessToken = 'replacement'; else f.fixed.oauthScopes = kind === 'grant' ? [...OAUTH_SCOPES, 'read:notification'] : ['read:user'];
  }; await assert.rejects(f.read(), rejected(kind === 'unsupported' ? 403 : 401)); assert.equal(f.state.reads, 6);
});
test('config scope order and detached refreshed identity preserve revision without writes', async t => {
  const f = await fixture(t), a = await f.read(); f.refreshed.oauthScopes = [...f.refreshed.oauthScopes!].reverse(); f.fixed.oauthScopes = [...f.fixed.oauthScopes!].reverse(); assert.equal((await f.read()).revision, a.revision); assert.equal(f.writes().length, 0);
});
