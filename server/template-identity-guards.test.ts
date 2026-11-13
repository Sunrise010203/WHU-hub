import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { MetadataContext } from './issue-metadata';
import { issueTemplates } from './issue-templates';
import { issueForms } from './issue-forms';
import { markdownIssueTemplates } from './markdown-issue-apply';

async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const f = await issueEditingFixture(t, {});
  f.repo.default_branch = 'main';
  const fixed: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, refreshed = structuredClone(fixed);
  const state = { reads: 0, proofs: 0, mutateAt: 0, mutate: () => {}, tokens: [] as string[] };
  const rows = [{ file_name: '.gitea/ISSUE_TEMPLATE/bug.md', name: 'Bug', about: '', title: '', labels: null, ref: 'refs/heads/main', body: null, content: 'PRIVATE-MARKDOWN' }, { file_name: '.gitea/ISSUE_TEMPLATE/form.yaml', name: 'Form', about: '', title: '', labels: null, ref: 'refs/heads/main', content: '', body: [{ type: 'input', id: 'summary', visible: ['form', 'content'], attributes: { label: 'PRIVATE-FORM' }, validations: null }] }];
  f.state.hook = p => {
    if (!p.endsWith('/issue_templates')) return;
    if (++state.reads === state.mutateAt) state.mutate();
    return Response.json(rows);
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, async (url, init) => {
    if (new URL(String(url)).pathname.endsWith('/issue_templates')) state.tokens.push(new Headers(init?.headers).get('authorization')!);
    return f.fetcher(url, init);
  });
  let opening = true;
  const c = await MetadataContext.open(adapter, 10, async id => {
    const identity = opening ? fixed : structuredClone(refreshed); opening = false;
    return { identity, repo: await adapter.repo(identity, id) };
  }, () => { throw Error('No write expected'); }, false);
  const read = (proof = false) => issueTemplates(c, proof ? () => { state.proofs++; } : undefined);
  return { ...f, fixed, refreshed, state, c, read };
}
const rejected = (status = 401) => (e: any) => e.status === status && !/PRIVATE/.test(e.message);

for (const kind of ['token', 'grant']) test('legacy template initial fixed/refreshed ' + kind + ' mismatch stops before native dispatch', async t => {
  const f = await fixture(t);
  if (kind === 'token') f.refreshed.accessToken = 'replacement'; else f.refreshed.oauthScopes = [...OAUTH_SCOPES, 'read:notification'];
  await assert.rejects(f.read(), rejected()); assert.equal(f.state.reads, 0); assert.equal(f.writes().length, 0);
});

for (const proof of [false, true]) for (const at of [1, 2]) test(`${proof ? 'full proof' : 'legacy summary'} fixed token change after observation${at} is rejected with detached stable refresh`, async t => {
  const f = await fixture(t); f.state.mutateAt = at; f.state.mutate = () => { f.fixed.accessToken = 'replacement'; };
  await assert.rejects(f.read(proof), rejected()); assert.equal(f.state.reads, at); assert.equal(f.state.proofs, 0); assert.ok(f.state.tokens.every(token => token === 'Bearer original')); assert.equal(f.writes().length, 0);
});

for (const kind of ['actor', 'grant', 'unsupported']) test('fixed identity ' + kind + ' change is not hidden by unchanged refreshed identity', async t => {
  const f = await fixture(t); f.state.mutateAt = 2; f.state.mutate = () => {
    if (kind === 'actor') f.fixed.user.id = 9; else f.fixed.oauthScopes = kind === 'grant' ? [...OAUTH_SCOPES, 'read:notification'] : ['read:user'];
  };
  await assert.rejects(f.read(true), rejected(kind === 'unsupported' ? 403 : 401)); assert.equal(f.state.proofs, 0); assert.equal(f.writes().length, 0);
});

for (const [name, read] of [['forms', issueForms], ['Markdown', markdownIssueTemplates]] as const) test(name + ' consumer cannot return private structures after fixed grant changes', async t => {
  const f = await fixture(t); f.state.mutateAt = 2; f.state.mutate = () => { f.fixed.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; };
  await assert.rejects(read(f.c), rejected()); assert.equal(f.state.reads, 2); assert.equal(f.writes().length, 0);
});

test('stable detached fresh identity objects and reordered exact scopes preserve summary proof and consumer revisions', async t => {
  const f = await fixture(t); f.refreshed.oauthScopes = [...f.refreshed.oauthScopes!].reverse();
  const old = await f.read(); assert.equal(old.templates.length, 2); assert.deepEqual(Object.keys(old).sort(), ['complete', 'nonAtomic', 'templates']);
  const a = await markdownIssueTemplates(f.c), forms = await issueForms(f.c); f.fixed.oauthScopes = [...f.fixed.oauthScopes!].reverse();
  const b = await markdownIssueTemplates(f.c); assert.equal(a.revision, b.revision); assert.equal(forms.revision, a.revision); assert.equal(forms.forms[0].fields[0].id, 'summary'); assert.equal(f.writes().length, 0);
});
