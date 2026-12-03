import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';
import { PublicationReviewStore } from './publication-review-store';
import { preparePublicationPush } from './publication-git';
import type { Repository } from '../shared/contracts';

const origin = 'http://localhost:4891';
const initial = 'a'.repeat(40);
const updated = 'b'.repeat(40);
const repo = () => ({
  id: 7, owner: { id: 1, login: 'owner', type: 'User' }, name: 'example', private: true, archived: false,
  default_branch: 'main', empty: false, fork: false,
});
async function fixture(file = ':memory:', policyPath?: string, extraEnv: NodeJS.ProcessEnv = {}) {
  const project = repo();
  const candidateRepo = { ...repo(), id: 8, name: 'candidate' };
  const people = [
    { id: 1, login: 'owner', is_admin: false, active: true, prohibit_login: false, source_id: 0 },
    { id: 2, login: 'reader', is_admin: false, active: true, prohibit_login: false, source_id: 0 },
    { id: 3, login: 'reviewer', is_admin: false, active: true, prohibit_login: false, source_id: 0 },
    { id: 4, login: 'admin', is_admin: true, active: true, prohibit_login: false, source_id: 0 },
  ];
  if (extraEnv.WEB_PUBLICATION_MULTISTAGE_ENABLED === 'true') people.push(
    { id: 5, login: 'league', is_admin: false, active: true, prohibit_login: false, source_id: 0 },
    { id: 6, login: 'party', is_admin: false, active: true, prohibit_login: false, source_id: 0 },
    { id: 7, login: 'campus', is_admin: false, active: true, prohibit_login: false, source_id: 0 },
  );
  let sha = initial, lostPublish = false, policyAvailable = true;
  const app = await createApp({
    staticRoot: false, pagesListen: false,
    env: {
      MODE: 'gitea', NODE_ENV: 'test', PORT: '4891', PORTAL_ORIGIN: origin, GITEA_URL: 'http://localhost:4890',
      GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', WEB_PUBLICATION_REVIEW_ENABLED: 'true',
      WEB_PLATFORM_ADMIN_ENABLED: 'true', PUBLICATION_NATIVE_GUARD_VERIFIED: 'true', PUBLICATION_REVIEW_DB_PATH: file,
      CAMPUS_REVIEWER_LOGINS: 'owner,reviewer', PUBLICATION_GITEA_ADMIN_TOKEN: 'fixture-service',
      PUBLICATION_NATIVE_POLICY_PATH: policyPath,
      ...extraEnv,
    },
    fetch: async (input, init) => {
      const url = new URL(String(input)), path = url.pathname, method = init?.method ?? 'GET';
      const token = new Headers(init?.headers).get('authorization')?.replace(/^Bearer /, '');
      const who = people.find(user => user.login === token);
      const service = token === 'fixture-service';
      const json = (value: unknown) => Response.json(value);
      if (path === '/api/healthz') return json({ status: 'pass' });
      if (path === '/api/v1/version' && service) {
        const headers = policyAvailable && policyPath
          ? { 'X-WHU-Publication-Policy': 'v1:' + createHash('sha256').update(readFileSync(policyPath)).digest('hex'),
            ...(extraEnv.WEB_PUBLICATION_MULTISTAGE_ENABLED === 'true' && { 'X-WHU-Publication-Revisions': 'owner-code-v1' }) } : undefined;
        return Response.json({ version: 'fixture' }, { headers });
      }
      if (path === '/login/oauth/access_token') return json({ access_token: (init!.body as URLSearchParams).get('code'), expires_in: 3600, token_type: 'Bearer', scope: OAUTH_SCOPE_STRING });
      if (path === '/api/v1/user') return who ? json(who) : new Response(null, { status: 404 });
      if (path === '/api/v1/admin/users' && service) return json(people);
      if (path === '/api/v1/admin/users/reader' && service && method === 'PATCH') {
        people[1].prohibit_login = JSON.parse(String(init!.body)).prohibit_login;
        return json(people[1]);
      }
      if (path === '/api/v1/user/repos' && method === 'POST') {
        assert.equal(JSON.parse(String(init!.body)).private, true);
        return json({ id: project.id });
      }
      if (path === '/api/v1/repositories/7') {
        if (project.private && who?.id !== 1 && !service) return new Response(null, { status: 404 });
        return json({ ...project, permissions: { pull: true, push: who?.id === 1, admin: who?.id === 1 } });
      }
      if (path === '/api/v1/repositories/8') {
        if (who?.id !== 1 && !service) return new Response(null, { status: 404 });
        return json({ ...candidateRepo, permissions: { pull: true, push: who?.id === 1, admin: who?.id === 1 } });
      }
      if (path === '/api/v1/repos/search') return json({ data: [project] });
      const hosted = path.startsWith('/api/v1/repos/owner/candidate') ? candidateRepo : project;
      const prefix = '/api/v1/repos/owner/' + hosted.name;
      if (!path.startsWith(prefix)) return new Response(null, { status: 404 });
      const part = path.slice(prefix.length), version = hosted.id === 7 ? sha : updated;
      if (part === '' && method === 'PATCH' && service) {
        Object.assign(project, JSON.parse(String(init!.body)));
        if (!project.private && lostPublish) { lostPublish = false; return new Response(null, { status: 502 }); }
        return json(project);
      }
      if (part === '/topics') return json({ topics: [] });
      if (part === '/collaborators' || part === '/tags') return json([]);
      if (part === '/branches') return json([{ name: 'main', commit: { id: version } }]);
      if (part === '/branches/main') return json({ commit: { id: version } });
      if (part === '/publication-candidate' && service) return json({ commit: version });
      if (part.startsWith('/git/commits/')) return json({ sha: part.split('/').at(-1) });
      if (part === '/contents') return json([{ name: 'README.md', path: 'README.md', type: 'file', size: 5, sha: initial }]);
      return new Response(null, { status: 404 });
    },
  });
  async function signIn(login: string) {
    const start = await app.inject('/auth/login');
    const target = new URL(String(start.headers.location));
    const callback = await app.inject({ url: `/auth/callback?code=${login}&state=${target.searchParams.get('state')}`, headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } });
    assert.equal(callback.statusCode, 302, callback.body);
    const cookie = String(callback.headers['set-cookie']).split(';')[0];
    const result = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
    assert.equal(result.statusCode, 200, result.body);
    return { cookie, origin, 'x-csrf-token': result.json().csrfToken as string };
  }
  return { app, signIn, setHead: (head: string) => { sha = head; }, losePublishReply: () => { lostPublish = true; }, losePolicyProof: () => { policyAvailable = false; } };
}

const api = '/api/portal/v1';
const reviewPath = api + '/repos/7/publish-reviews';
type Actor = Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>['signIn']>>;
function call(app: Awaited<ReturnType<typeof fixture>>['app'], headers: Actor, url: string, payload?: object) {
  return payload ? app.inject({ method: 'POST', headers, url, payload }) : app.inject({ headers, url });
}

test('staged decisions, snapshot access and release require the assigned actor and the exact approved revision', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'whu-publication-stages-'));
  const policy = join(directory, 'native.json');
  const { app, signIn, setHead } = await fixture(join(directory, 'review.sqlite'), policy, {
    WEB_PUBLICATION_MULTISTAGE_ENABLED: 'true',
    PUBLICATION_YOUTH_LEAGUE_REVIEWER_IDS: '5',
    PUBLICATION_PARTY_COMMITTEE_REVIEWER_IDS: '6',
    PUBLICATION_SMART_CAMPUS_REVIEWER_IDS: '7',
  });
  t.after(async () => { await app.close(); rmSync(directory, { recursive: true, force: true }); });
  const [owner, league, party, campus, admin, reader] = await Promise.all(['owner', 'league', 'party', 'campus', 'admin', 'reader'].map(signIn));
  const queue = api + '/publication-reviews';
  const submit = async (commit: string) => {
    const response = await call(app, owner, reviewPath, { commit });
    assert.equal(response.statusCode, 200, response.body);
    return reviewPath + '/' + response.json().id;
  };
  const act = (role: Actor, path: string, stage: string, commit: string, decision = 'approved', comment?: string) =>
    call(app, role, path + '/decision', { stage, commit, decision, ...(comment !== undefined && { comment }) });
  const first = await submit(initial);
  assert.equal((await call(app, league, queue)).json().items[0].workflow.stage, 'youth_league');
  assert.deepEqual((await call(app, party, queue)).json().items, []);
  assert.equal((await call(app, party, first + '/snapshot')).statusCode, 403);
  assert.equal((await act(admin, first, 'youth_league', initial)).statusCode, 403);
  assert.equal((await act(party, first, 'youth_league', initial)).statusCode, 403);
  assert.equal((await act(league, first, 'youth_league', updated)).statusCode, 409);
  assert.equal((await act(league, first, 'youth_league', initial, 'rejected', ' ')).statusCode, 400);
  assert.equal((await act(league, first, 'youth_league', initial, 'rejected', '补充说明')).json().status, 'rejected');
  assert.equal((await call(app, reader, api + '/repos/7')).statusCode, 404);
  assert.equal(JSON.parse(readFileSync(policy, 'utf8')).repositories['7'].state, 'revision');
  assert.equal((await call(app, owner, reviewPath, { commit: initial })).statusCode, 409);
  setHead(updated);
  const retry = await submit(updated);
  const repeated = await Promise.all([act(league, retry, 'youth_league', updated), act(league, retry, 'youth_league', updated)]);
  assert.deepEqual(repeated.map(r => r.statusCode).sort(), [200, 409]);
  assert.equal((await call(app, league, retry + '/snapshot')).statusCode, 403);
  assert.equal((await call(app, party, retry + '/snapshot')).json().commitSha, updated);
  assert.equal((await call(app, campus, retry + '/publish', { commit: updated })).statusCode, 409);
  assert.equal((await act(party, retry, 'party_committee', updated)).json().workflow.stage, 'smart_campus');
  assert.equal((await act(campus, retry, 'smart_campus', updated)).json().status, 'approved');
  assert.equal((await call(app, party, retry + '/publish', { commit: updated })).statusCode, 403);
  assert.equal((await call(app, reader, api + '/repos/7')).statusCode, 404);
  assert.equal((await call(app, campus, retry + '/publish', { commit: updated })).json().status, 'published');
  assert.equal((await call(app, reader, api + '/repos/7')).json().visibility, 'campus');
  const history = (await call(app, owner, reviewPath)).json();
  assert.deepEqual(history.events.filter((event: { decision?: string }) => event.decision)
    .map((event: { stage: string; decision: string }) => [event.stage, event.decision]), [
    ['youth_league', 'rejected'], ['youth_league', 'approved'], ['party_committee', 'approved'], ['smart_campus', 'approved'],
  ]);
  assert.equal((await call(app, party, queue + '/repositories/7')).statusCode, 200);
  assert.equal((await call(app, reader, queue + '/repositories/7')).statusCode, 403);
});

test('enabling multistage review preserves legacy history and restarts only unpublished applications', () => {
  const store = new PublicationReviewStore(':memory:');
  const author = { id: 1, login: 'owner' }, reviewer = { id: 3, login: 'reviewer' };
  const candidate = { repository: 'owner/example', applicant: author, branch: 'main', commit: initial };
  try {
    const published = store.submit({ ...candidate, repoId: 7 });
    store.transition(store.transition(published, 'approved', reviewer), 'published', reviewer);
    const open = store.submit({ ...candidate, repository: 'owner/other', repoId: 8 });
    store.transition(open, 'approved', reviewer);
    store.migrateOpenReviews();
    store.migrateOpenReviews();
    assert.deepEqual(store.latest(8)?.workflow, { stage: 'youth_league' });
    assert.deepEqual(store.history(8).events.map(event => [event.status, event.stage]), [
      ['pending', undefined], ['approved', undefined], ['pending', 'youth_league'],
    ]);
    assert.equal(store.latest(7)?.status, 'published');
    assert.equal(store.originalAuthor(7), author.id);
    const interrupted = store.submit({ ...candidate, repository: 'owner/interrupted', repoId: 9 });
    store.transition(store.transition(interrupted, 'approved', reviewer), 'publishing', reviewer);
    assert.throws(() => store.migrateOpenReviews(), /interrupted legacy/);
    assert.equal(store.latest(9)?.status, 'publishing');
  } finally {
    store.close();
  }
});

test('review enforces roles and CSRF, binds the snapshot, and recovers an uncertain publish across a persistent history', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'whu-publication-'));
  const file = join(directory, 'review.sqlite');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const { app, signIn, setHead, losePublishReply } = await fixture(file);
  try {
    const owner = await signIn('owner'), reviewer = await signIn('reviewer'), reader = await signIn('reader');
    assert.deepEqual((await call(app, reviewer, api + '/me')).json().roles, { isReviewer: true, isAdmin: false });
    assert.equal((await call(app, reader, api + '/publication-reviews')).statusCode, 403);
    assert.equal((await call(app, reviewer, api + '/admin/users')).statusCode, 403);
    assert.equal((await call(app, { ...owner, 'x-csrf-token': 'wrong' }, reviewPath, { commit: initial })).statusCode, 403);
    assert.equal((await call(app, owner, api + '/repos', { name: 'example', description: '例子', visibility: 'campus' })).statusCode, 200);
    const submitted = await call(app, owner, reviewPath, { commit: initial });
    assert.equal(submitted.statusCode, 200, submitted.body);
    const changedSettings = await app.inject({ method: 'PATCH', headers: owner, url: api + '/repos/7/settings',
      payload: { name: 'example', description: '例子', visibility: 'campus', defaultBranch: 'main' } });
    assert.equal(changedSettings.json().error.code, 'PUBLICATION_LOCKED');
    assert.equal((await call(app, reader, api + '/repos/7')).statusCode, 404);
    const first = reviewPath + '/' + submitted.json().id;
    assert.equal((await call(app, reader, first + '/snapshot')).statusCode, 403);
    assert.equal((await call(app, reviewer, first + '/snapshot')).json().commitSha, initial);
    assert.equal((await call(app, owner, first + '/decision', { decision: 'approved' })).statusCode, 403);
    assert.equal((await call(app, reviewer, first + '/decision', { decision: 'rejected', comment: '  ' })).statusCode, 400);
    assert.equal((await call(app, reviewer, first + '/decision', { decision: 'rejected', comment: '补充说明' })).statusCode, 200);
    setHead(updated);
    assert.equal((await call(app, owner, reviewPath, { commit: initial })).statusCode, 409);
    const second = reviewPath + '/' + (await call(app, owner, reviewPath, { commit: updated })).json().id;
    setHead(initial);
    assert.equal((await call(app, reviewer, second + '/decision', { decision: 'approved' })).statusCode, 409);
    setHead(updated);
    assert.equal((await call(app, reviewer, second + '/decision', { decision: 'approved' })).statusCode, 200);
    losePublishReply();
    assert.equal((await call(app, reviewer, second + '/publish', {})).statusCode, 502);
    assert.equal((await call(app, reader, api + '/repos/7')).statusCode, 404);
    assert.equal((await call(app, reviewer, second + '/publish', {})).json().status, 'published');
    assert.equal((await call(app, reviewer, second + '/publish', {})).json().status, 'published');
    assert.equal((await call(app, reader, api + '/repos/7')).json().visibility, 'campus');
    assert.equal((await call(app, reader, reviewPath)).statusCode, 404);
  } finally { await app.close(); }
  const store = new PublicationReviewStore(file);
  try {
    const history = store.history(7);
    assert.deepEqual(history.reviews.map(item => item.status), ['published', 'rejected']);
    assert.deepEqual(history.events.map(item => item.status), ['pending', 'rejected', 'pending', 'approved', 'publishing', 'published']);
  } finally { store.close(); }
});

test('platform account suspension revokes old sessions and repository restoration retains prior visibility', async t => {
  const { app, signIn } = await fixture();
  t.after(() => app.close());
  const admin = await signIn('admin'), owner = await signIn('owner'), reader = await signIn('reader');
  assert.equal((await call(app, admin, api + '/admin/users')).json().items.length, 4);
  const users = api + '/admin/users/2/status';
  assert.equal((await call(app, owner, users, { login: 'reader', disabled: true, reason: '测试' })).statusCode, 403);
  assert.equal((await call(app, admin, users, { login: 'reader', disabled: true, reason: '测试' })).json().prohibited, true);
  assert.equal((await call(app, reader, api + '/repos/7')).statusCode, 401);
  assert.equal((await call(app, admin, users, { login: 'reader', disabled: false, reason: '已核对' })).json().prohibited, false);
  assert.equal((await call(app, reader, api + '/repos/7')).statusCode, 401);
  const repos = api + '/admin/repositories/7/status';
  assert.equal((await call(app, admin, repos, { suspended: true, reason: '测试' })).json().suspended, true);
  assert.equal((await call(app, owner, api + '/repos/7')).statusCode, 404);
  const restored = (await call(app, admin, repos, { suspended: false, reason: '已核对' })).json();
  assert.equal(restored.suspended, false);
  assert.equal(restored.visibility, 'private');
  assert.equal(restored.archived, false);
  assert.equal((await call(app, owner, api + '/repos/7')).statusCode, 200);
});

test('a private update is frozen separately while the previous released version remains readable', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'whu-publication-policy-'));
  const policyPath = join(directory, 'rules.json');
  const database = join(directory, 'review.sqlite');
  const { app, signIn, setHead, losePolicyProof } = await fixture(database, policyPath);
  t.after(async () => { await app.close(); rmSync(directory, { recursive: true, force: true }); });
  const rules = () => JSON.parse(readFileSync(policyPath, 'utf8')).repositories;
  const owner = await signIn('owner'), reviewer = await signIn('reviewer'), reader = await signIn('reader');
  const first = reviewPath + '/' + (await call(app, owner, reviewPath, { commit: initial })).json().id;
  assert.equal(rules()['7'].state, 'pending');
  assert.equal((await call(app, reviewer, first + '/decision', { decision: 'approved' })).statusCode, 200);
  assert.equal((await call(app, reviewer, first + '/publish', {})).statusCode, 200);
  assert.equal(rules()['7'].state, 'published');
  const second = reviewPath + '/' + (await call(app, owner, reviewPath, { sourceRepoId: 8 })).json().id;
  assert.equal(rules()['7'].state, 'published');
  assert.equal(rules()['8'].state, 'pending');
  assert.equal((await call(app, reader, api + '/repos/7/tree?ref=main')).json().commitSha, initial);
  assert.equal((await call(app, reader, api + '/repos/8')).statusCode, 404);
  assert.equal((await call(app, reviewer, second + '/snapshot')).json().commitSha, updated);
  assert.equal((await call(app, reviewer, second + '/decision', { decision: 'approved' })).statusCode, 200);
  // Recover a committed upstream push whose HTTP acknowledgement was lost.
  const journal = new PublicationReviewStore(database);
  try { journal.transition(journal.latest(7)!, 'publishing', { id: 3, login: 'reviewer' }); }
  finally { journal.close(); }
  setHead(updated);
  assert.equal((await call(app, reviewer, second + '/publish', {})).statusCode, 200);
  assert.equal((await call(app, reader, api + '/repos/7/tree?ref=main')).json().commitSha, updated);
  assert.equal(rules()['8'], undefined);
  losePolicyProof();
  assert.equal((await app.inject('/ready')).statusCode, 503);
  assert.equal((await call(app, owner, reviewPath, { sourceRepoId: 8 })).json().error.code, 'PUBLICATION_NATIVE_POLICY_UNVERIFIED');
});

test('Git publication uses reviewed ancestry and an exact target lease', async () => {
  const commands: string[][] = [];
  let fetched = updated, related = true, pushed = true;
  const run = async (args: string[]) => {
    commands.push(args);
    const code = args[0] === 'merge-base' && !related || args[0] === 'push' && !pushed ? 1 : 0;
    return { code, out: Buffer.from(args[0] === 'rev-parse' ? fetched : ''), err: Buffer.alloc(0) };
  };
  const source = { owner: 'owner', name: 'draft', defaultBranch: 'main' } as Repository;
  const target = { ...source, name: 'release' };
  const prepare = () => preparePublicationPush({ run }, 'https://git.example.edu', source, target, updated, initial);
  fetched = 'c'.repeat(40);
  await assert.rejects(prepare(), { code: 'PUBLICATION_GIT_HISTORY_CHANGED' });
  fetched = updated;
  related = false;
  await assert.rejects(prepare(), { code: 'PUBLICATION_GIT_HISTORY_CHANGED' });
  assert.equal(commands.some(args => args[0] === 'push'), false);
  related = true;
  const push = await prepare();
  await push();
  assert.deepEqual(commands.at(-1)?.slice(-3), [
    `--force-with-lease=refs/heads/main:${initial}`, 'https://git.example.edu/owner/release.git', `${updated}:refs/heads/main`,
  ]);
  pushed = false;
  await assert.rejects(push(), { code: 'PUBLICATION_GIT_OUTCOME_UNKNOWN' });
});
