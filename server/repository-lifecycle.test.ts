import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { PortalError, type Identity } from './domain';
import { RepositoryLifecycle, lifecycleConfig } from './repository-lifecycle';
import { RepositoryLifecycleStore } from './repository-lifecycle-store';

function fixture() {
  let actor = 1;
  const users = [{ id: 1, login: 'alice', name: 'Alice', type: 'User' }, { id: 2, login: 'bob', name: 'Bob', type: 'User' }];
  const org = { id: 9, name: 'lab', username: 'lab', full_name: 'Lab' }; let orgOwner = true;
  const repos = new Map<number, any>([[3, { id: 3, owner: users[0], name: 'lesson', private: false, archived: false, template: false, permissions: { pull: true, admin: true }, description: '' }]]);
  const writes: Array<{ path: string; method: string; data: any }> = [], audit: unknown[][] = [];
  let hook: ((stage: string, path?: string) => void) | undefined;
  const adapter = new GiteaAdapter({ giteaUrl: 'https://native.example', clientId: '', clientSecret: '', portalOrigin: 'https://portal.example' }, async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; hook?.('read', p);
    const reply = (data: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    const repo = [...repos.values()].find(r => p.startsWith(`/api/v1/repos/${r.owner.login}/${r.name}`)) ?? repos.get(Number(p.match(/^\/api\/v1\/repositories\/(\d+)$/)?.[1]));
    if (method === 'GET') {
      if (p === '/api/v1/orgs/lab') return reply(org);
      if (p.endsWith('/orgs/lab/permissions')) return reply({ is_owner: orgOwner });
      if (p.startsWith('/api/v1/users/')) return reply(users.find(u => u.login === p.split('/').at(-1)) ?? {}, 200);
      return repo ? reply(repo) : reply({}, 404);
    }
    const data = init?.body ? JSON.parse(String(init.body)) : undefined; writes.push({ path: p, method, data }); hook?.('write', p);
    let result: any;
    if (p === '/api/v1/repos/migrate' || p.endsWith('/generate')) {
      result = { id: repos.size + 10, owner: users[actor - 1], name: data.repo_name ?? data.name, private: true, archived: false, template: false, permissions: { pull: true, admin: true }, description: data.description }; repos.set(result.id, result);
    } else if (method === 'PATCH' && repo) { Object.assign(repo, data); result = repo; }
    else if (p.endsWith('/transfer') && repo) { if (data.new_owner === 'lab') { repo.owner = { id: org.id, login: org.name }; delete repo.repo_transfer; } else repo.repo_transfer = { recipient: users.find(u => u.login === data.new_owner) }; result = repo; }
    else if (p.endsWith('/transfer/accept') && repo) { repo.owner = repo.repo_transfer.recipient; delete repo.repo_transfer; result = repo; }
    else if (p.endsWith('/transfer/reject') && repo) { delete repo.repo_transfer; result = repo; }
    else if (method === 'DELETE' && repo) repos.delete(repo.id);
    else return reply({}, 404);
    hook?.('reply', p); return method === 'DELETE' ? reply(null, 204) : reply(result);
  });
  const store = new RepositoryLifecycleStore(':memory:');
  const current = async (): Promise<Identity> => ({ user: { ...users[actor - 1] }, accessToken: 'never-persist-test-oauth', oauthScopes: OAUTH_SCOPES });
  const config = { enabled: true, importEnabled: true, importOrigins: ['https://github.com'], organizationTransferEnabled: true };
  const service = new RepositoryLifecycle(adapter, store, config, (...args) => { audit.push(args); hook?.('audit', String(args[0])); });
  const confirm = (extra = {}) => ({ operationId: randomUUID(), owner: 'alice', name: 'lesson', confirm: true, ...extra });
  return { service, store, repos, writes, audit, current, config, confirm, adapter, users, org, setOrgOwner: (value: boolean) => { orgOwner = value; }, setActor: (value: number) => { actor = value; }, hook: (value?: typeof hook) => { hook = value; } };
}
const fails = (code: string) => (error: unknown) => error instanceof PortalError && error.code === code;

test('lifecycle configuration fails closed on flags, origins and import egress prerequisite', () => {
  assert.deepEqual(lifecycleConfig({}), { enabled: false, importEnabled: false, importOrigins: [], organizationTransferEnabled: false });
  for (const env of [{ WEB_REPOSITORY_LIFECYCLE_ENABLED: '1' }, { WEB_REPOSITORY_IMPORT_ENABLED: 'yes' }, { WEB_REPOSITORY_IMPORT_ENABLED: 'true' }, ...['http://github.com', 'https://127.0.0.1', 'https://[::1]', 'https://github.com/path', 'https://me:pass@github.com', 'https://*.github.com', 'https://service.internal'].map(origin => ({ WEB_REPOSITORY_IMPORT_ORIGINS: origin, NODE_ENV: 'production' }))]) assert.throws(() => lifecycleConfig(env));
});
test('personal-to-own-organization transfer retains ID, visibility and operation record without accepting individual-recipient semantics', async t => {
  const f = fixture(); t.after(() => f.store.close());
  const v = f.confirm({ organization: 'lab', organizationId: 9, expectedPrivate: false });
  const result = await f.service.transferOrganization(3, v, f.current); assert.equal(result.state, 'completed'); assert.equal(result.repositoryId, 3);
  assert.equal(f.repos.get(3).owner.id, 9); assert.equal(f.repos.get(3).private, false); assert.equal(f.writes.length, 1);
  assert.equal((await f.service.operation(v.operationId, f.current)).kind, 'transfer-organization');
});
test('organization transfer rejects membership-only, wrong organization ID, disabled flag and destination collision before writes', async t => {
  for (const mode of ['member', 'id', 'disabled', 'occupied']) {
    const f = fixture(); t.after(() => f.store.close()); if (mode === 'member') f.setOrgOwner(false); if (mode === 'disabled') f.config.organizationTransferEnabled = false;
    if (mode === 'occupied') f.repos.set(8, { ...f.repos.get(3), id: 8, owner: { id: 9, login: 'lab' } });
    await assert.rejects(f.service.transferOrganization(3, f.confirm({ organization: 'lab', organizationId: mode === 'id' ? 10 : 9, expectedPrivate: false }), f.current)); assert.equal(f.writes.length, 0);
  }
});
test('lost organization transfer response is durable/locked, cannot be resent, and reconciles by ID and target ownership only', async t => {
  const f = fixture(); t.after(() => f.store.close()); const v = f.confirm({ organization: 'lab', organizationId: 9, expectedPrivate: false });
  f.hook(stage => { if (stage === 'reply') throw Error('lost transfer reply'); });
  await assert.rejects(f.service.transferOrganization(3, v, f.current), fails('REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN')); assert.equal(f.writes.length, 1); assert.equal(f.store.get(v.operationId)?.state, 'uncertain');
  await assert.rejects(f.service.transferOrganization(3, v, f.current)); assert.equal(f.writes.length, 1);
  f.hook(); assert.equal((await f.service.reconcile(v.operationId, f.current)).state, 'completed'); assert.equal(f.writes.length, 1);
});
test('organization owner revocation after transfer leaves uncertain rather than false success; reconciliation requires restored authority', async t => {
  const f = fixture(); t.after(() => f.store.close()); const v = f.confirm({ organization: 'lab', organizationId: 9, expectedPrivate: false });
  f.hook(stage => { if (stage === 'reply') f.setOrgOwner(false); });
  await assert.rejects(f.service.transferOrganization(3, v, f.current), fails('REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN'));
  await assert.rejects(f.service.reconcile(v.operationId, f.current)); assert.equal(f.store.get(v.operationId)?.state, 'uncertain');
});

test('native template marking and generation keep private destinations and never copy execution hooks or tokens', async t => {
  const f = fixture(); t.after(() => f.store.close());
  await f.service.setTemplate(3, f.confirm({ expectedTemplate: false, template: true }), f.current);
  const value = f.confirm({ newName: 'from-template' });
  const generated = await f.service.generate(3, value, f.current);
  assert.equal(generated.state, 'completed'); assert.ok(generated.repositoryId);
  const call = f.writes[1]; assert.equal(call.path, '/api/v1/repos/alice/lesson/generate');
  assert.equal(call.data.private, true); assert.equal(call.data.git_content, true); assert.equal(call.data.git_hooks, false); assert.equal(call.data.webhooks, false);
  await f.service.generate(3, { confirm: true, name: 'lesson', newName: 'from-template', owner: 'alice', operationId: value.operationId }, f.current);
  assert.equal(f.writes.length, 2);
  assert.ok(!JSON.stringify(f.audit).includes('never-persist')); assert.ok(!f.store.get(value.operationId)!.input.includes('never-persist'));
});

test('public HTTPS Git import sends one non-mirror native migration; lost response reconciles only marked destination', async t => {
  const f = fixture(); t.after(() => f.store.close());
  const v = { operationId: randomUUID(), name: 'imported', cloneUrl: 'https://github.com/example/repository.git', confirm: true };
  let lost = true; f.hook(stage => { if (stage === 'reply' && lost) { lost = false; throw Error('response lost'); } });
  await assert.rejects(f.service.import(v, f.current), fails('REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN'));
  assert.equal(f.writes.length, 1); assert.equal(f.writes[0].data.service, 'git'); assert.equal(f.writes[0].data.mirror, false); assert.equal(f.writes[0].data.private, true);
  assert.equal((await f.service.import(v, f.current)).state, 'uncertain'); assert.equal(f.writes.length, 1);
  assert.equal((await f.service.reconcile(v.operationId, f.current)).state, 'completed'); assert.equal(f.writes.length, 1);
  f.setActor(2); await assert.rejects(f.service.operation(v.operationId, f.current), fails('NOT_FOUND'));
});

test('strict confirmations and unsupported imports stop before a native write', async t => {
  const f = fixture(); t.after(() => f.store.close());
  const urls = ['file:///tmp/a', 'ssh://github.com/a/b', 'https://me:pass@github.com/a/b', 'https://github.com:444/a/b', 'https://evil.example/a/b', 'https://github.com/a/b?token=secret', 'https://github.com/a/b#x', 'https://github.com/a/%2fb', 'https://github.com/a/../b/c', 'https://github.com/a/b/extra', 'https://github.com/a/b\n', 'https://127.0.0.1/a/b', 'https://github.com.evil.example/a/b'];
  for (const cloneUrl of urls) await assert.rejects(f.service.import({ operationId: randomUUID(), name: 'new', cloneUrl, confirm: true }, f.current), fails('INVALID_REPOSITORY_LIFECYCLE'));
  const v = f.confirm({ expectedTemplate: false, template: true });
  for (const extra of [{ confirm: false }, { confirm: 'true' }, { operationId: 'not-a-uuid' }, { owner: 'a/b' }, { name: '../repo' }, { expectedTemplate: 'false' }, { template: false }, { private: false }]) await assert.rejects(f.service.setTemplate(3, { ...v, ...extra }, f.current));
  for (const key of Object.keys(v)) { const incomplete: Record<string, unknown> = { ...v }; delete incomplete[key]; await assert.rejects(f.service.setTemplate(3, incomplete, f.current)); }
  assert.equal(f.writes.length, 0);
});

test('owner permission and final identity/state checks stop stale/revoked lifecycle writes', async t => {
  for (const mutate of [(f: ReturnType<typeof fixture>) => { f.repos.get(3).name = 'renamed'; }, (f: ReturnType<typeof fixture>) => { f.repos.get(3).permissions.admin = false; }, (f: ReturnType<typeof fixture>) => { f.setActor(2); }, (f: ReturnType<typeof fixture>) => { f.repos.get(3).archived = true; }, (f: ReturnType<typeof fixture>) => { f.repos.get(3).template = true; }]) {
    const f = fixture(); t.after(() => f.store.close()); f.hook(stage => { if (stage === 'audit') mutate(f); });
    await assert.rejects(f.service.setTemplate(3, f.confirm({ expectedTemplate: false, template: true }), f.current)); assert.equal(f.writes.length, 0);
  }
});

test('native transfer requires exact target ID and explicit recipient rejection/acceptance', async t => {
  const f = fixture(); t.after(() => f.store.close());
  await assert.rejects(f.service.transfer(3, f.confirm({ newOwner: 'bob', newOwnerId: 99 }), f.current), fails('REPOSITORY_LIFECYCLE_CHANGED'));
  assert.equal(f.writes.length, 0);
  await f.service.transfer(3, f.confirm({ newOwner: 'bob', newOwnerId: 2 }), f.current);
  assert.deepEqual((await f.service.getState(3, f.current)).transfer, { recipientId: 2, recipient: 'bob' });
  await assert.rejects(f.service.decide(3, 'accept', f.confirm({ recipientId: 2 }), f.current), fails('REPOSITORY_RECIPIENT_REQUIRED'));
  f.setActor(2); await f.service.decide(3, 'reject', f.confirm({ recipientId: 2 }), f.current);
  f.setActor(1); await f.service.transfer(3, f.confirm({ newOwner: 'bob', newOwnerId: 2 }), f.current);
  f.setActor(2); await f.service.decide(3, 'accept', f.confirm({ recipientId: 2 }), f.current);
  assert.equal(f.repos.get(3).owner.id, 2);
});

test('recoverable deletion retains native ID, blocks portal reads, lists only owner and restores private under explicit available name', async t => {
  const f = fixture(); t.after(() => f.store.close()); f.adapter.setRepositoryUnavailable(id => f.store.blocked(id));
  const v = f.confirm({ expectedArchived: false });
  await f.service.recycle(3, v, f.current);
  assert.equal(f.repos.get(3).archived, true); assert.equal(f.repos.get(3).private, true); assert.equal(f.store.blocked(3), true);
  assert.deepEqual(f.writes[0].data, { name: `portal-deleted-3-${v.operationId.slice(0, 8)}`, private: true, archived: true });
  await assert.rejects(f.adapter.repo(await f.current(), 3), fails('NOT_FOUND'));
  await assert.rejects(f.service.getState(3, f.current), fails('NOT_FOUND'));
  f.setActor(2); assert.equal((await f.service.bin(f.current, 1)).items.length, 0);
  await assert.rejects(f.service.recover(3, 'restore', f.confirm({ version: v.operationId, restoreName: 'restored' }), f.current), fails('NOT_FOUND'));
  f.setActor(1); const entry = (await f.service.bin(f.current, 1)).items[0]; assert.equal(entry.repositoryId, 3); assert.equal('ownerId' in entry, false);
  await assert.rejects(f.service.recover(3, 'restore', f.confirm({ version: randomUUID(), restoreName: 'lesson' }), f.current), fails('REPOSITORY_LIFECYCLE_CHANGED'));
  await f.service.recover(3, 'restore', f.confirm({ version: v.operationId, restoreName: 'restored' }), f.current);
  assert.equal(f.store.blocked(3), false); assert.equal(f.repos.get(3).id, 3); assert.equal(f.repos.get(3).name, 'restored'); assert.equal(f.repos.get(3).private, true); assert.equal(f.repos.get(3).archived, false);
});

test('transfer rejects Organization, Bot and absent native user type before dispatch even with matching target ID/login', async t => {
  for (const type of ['Organization', 'Bot', '', undefined]) {
    const f = fixture(); t.after(() => f.store.close()); (f.users[1] as any).type = type;
    await assert.rejects(f.service.transfer(3, f.confirm({ newOwner: 'bob', newOwnerId: 2 }), f.current), fails('UNSUPPORTED_REPOSITORY_TRANSFER'));
    assert.equal(f.writes.length, 0);
  }
});

test('response loss retains recycle/restore journal and supports explicit read-only reconciliation without retries', async t => {
  const f = fixture(); t.after(() => f.store.close()); let lost = true;
  f.hook(stage => { if (stage === 'reply' && lost) { lost = false; throw Error('lost'); } });
  const deletion = f.confirm({ expectedArchived: false });
  await assert.rejects(f.service.recycle(3, deletion, f.current), fails('REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN')); assert.equal(f.writes.length, 1);
  assert.equal((await f.service.reconcile(deletion.operationId, f.current)).state, 'completed'); assert.equal(f.writes.length, 1);
  const restore = f.confirm({ version: deletion.operationId, restoreName: 'lesson' }); lost = true;
  await assert.rejects(f.service.recover(3, 'restore', restore, f.current), fails('REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN'));
  assert.equal(f.store.blocked(3), true); assert.equal(f.writes.length, 2);
  await f.service.reconcile(restore.operationId, f.current); assert.equal(f.store.blocked(3), false); assert.equal(f.writes.length, 2);
});

test('permanent purge has additional confirmation, verifies204 and absence; response-loss is never called recoverable or automatically retried', async t => {
  for (const lose of [false, true]) {
    const f = fixture(); t.after(() => f.store.close());
    const deletion = f.confirm({ expectedArchived: false }); await f.service.recycle(3, deletion, f.current);
    const purge = f.confirm({ version: deletion.operationId, permanentlyDelete: true });
    await assert.rejects(f.service.recover(3, 'purge', { ...purge, permanentlyDelete: false }, f.current)); assert.equal(f.writes.length, 1);
    if (lose) f.hook(stage => { if (stage === 'reply') throw Error('lost DELETE reply'); });
    if (lose) { await assert.rejects(f.service.recover(3, 'purge', purge, f.current), fails('REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN')); await assert.rejects(f.service.reconcile(purge.operationId, f.current), fails('REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN')); }
    else assert.equal((await f.service.recover(3, 'purge', purge, f.current)).state, 'completed');
    assert.equal(f.repos.has(3), false); assert.equal(f.writes.length, 2);
  }
});

test('audit failure before dispatch fails the journal and causes zero native mutation', async t => {
  const f = fixture(); t.after(() => f.store.close()); f.hook(stage => { if (stage === 'audit') throw Error('audit unavailable'); });
  const v = f.confirm({ expectedArchived: false }); await assert.rejects(f.service.recycle(3, v, f.current));
  assert.equal(f.writes.length, 0); assert.equal(f.store.blocked(3), false); assert.equal(f.store.get(v.operationId)?.state, 'failed');
});
