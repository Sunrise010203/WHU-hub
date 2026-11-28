import test from 'node:test';
import assert from 'node:assert/strict';
import { repositoryLabelCatalog } from './repository-label-catalog';
import { MetadataContext } from './issue-metadata';
import { PortalError } from './domain';
const row = (id: number, shared = false) => ({ label: { id, name: 'label' + id, color: 'aabbcc', description: '', exclusive: false, is_archived: false }, repository_id: shared ? 0 : 10, organization_id: shared ? 1 : 0 });
function fixture(change?: (value: any, headers: Headers, page: number) => void, count = 21) {
  const calls: string[] = []; let refreshes = 0;
  const c = { id: 10, root: '/api/v1/repos/org/repo', identity: { accessToken: 'exact-user-token' }, refresh: async (write: boolean) => { assert.equal(write, true); refreshes++; return { repo: { ownerId: 1 } }; }, adapter: { request: async (path: string, identity: any, init: any, format: string) => {
    assert.equal(identity, c.identity); assert.deepEqual(init, {}); assert.equal(format, 'bytes'); calls.push(path); const page = Number(new URL(path, 'http://fixture').searchParams.get('page'));
    const value = { repository_id: 10, owner_id: 1, owner_type: 'Organization', labels: Array.from({ length: count }, (_, n) => row(n + 1, n % 2 === 1)).slice((page - 1) * 20, page * 20) }, headers = new Headers({ 'x-gitea-label-catalog': 'repo-owner-v1', 'x-total-count': String(count) });
    change?.(value, headers, page); return { status: 200, headers, data: Buffer.from(JSON.stringify(value)) };
  } } };
  return { c: c as unknown as MetadataContext, calls, refreshes: () => refreshes };
}
const failure = (status: number) => (e: unknown) => e instanceof PortalError && e.status === status;
test('catalog reads stable ID pages through actual EOF with complete repository and org provenance', async () => {
  const f = fixture(), result = await repositoryLabelCatalog(f.c, 100); assert.equal(result.labels.length, 21); assert.equal(result.sources.length, 21); assert.equal(result.ownerType, 'Organization'); assert.equal(f.calls.length, 3); assert.equal(f.refreshes(), 4); assert.ok(f.calls.every(p => p.startsWith(f.c.root + '/labels/catalog?')));
});
test('catalog personal and bot owners cannot import organization labels', async () => {
  for (const type of ['User', 'Bot']) { const f = fixture(v => { v.owner_type = type; }); await assert.rejects(repositoryLabelCatalog(f.c, 100), failure(502)); }
});
test('catalog rejects foreign repository organization owner and impossible dual-source identities', async () => {
  for (const change of [(v: any) => v.repository_id = 99, (v: any) => v.owner_id = 99, (v: any) => v.owner_type = 'organization', (v: any) => v.labels[0].repository_id = 99, (v: any) => v.labels[0].organization_id = 1, (v: any) => { v.labels[0].repository_id = 0; v.labels[0].organization_id = 99; }]) await assert.rejects(repositoryLabelCatalog(fixture(change, 1).c, 100), failure(502));
});
test('catalog requires explicit contract proof and never interprets missing proof as empty', async () => {
  for (const proof of ['', 'repo-owner-v2']) await assert.rejects(repositoryLabelCatalog(fixture((_v, h) => h.set('x-gitea-label-catalog', proof), 0).c, 100), failure(422));
});
test('catalog validates safe total bounds and refuses truncation', async () => {
  for (const count of ['', '-1', '1.5', '9007199254740992']) await assert.rejects(repositoryLabelCatalog(fixture((_v, h) => h.set('x-total-count', count), 0).c, 100), failure(502));
  await assert.rejects(repositoryLabelCatalog(fixture(undefined, 101).c, 100), failure(413));
  const f = fixture(undefined, 100); assert.equal((await repositoryLabelCatalog(f.c, 100)).labels.length, 100); assert.equal(f.calls.length, 6);
});
test('catalog discards inconsistent totals owner types and early empty pages', async () => {
  await assert.rejects(repositoryLabelCatalog(fixture((_v, h, p) => { if (p === 2) h.set('x-total-count', '22'); }).c, 100), failure(409));
  await assert.rejects(repositoryLabelCatalog(fixture((v, _h, p) => { if (p === 2) v.owner_type = 'User'; }).c, 100), failure(502));
  await assert.rejects(repositoryLabelCatalog(fixture((v, _h, p) => { if (p === 2) v.labels = []; }).c, 100), failure(502));
});
test('catalog rejects duplicate IDs reordered pages and malformed label flags or text', async () => {
  for (const change of [(v: any) => v.labels.reverse(), (v: any) => v.labels[1] = v.labels[0], (v: any) => v.labels[0].label.exclusive = null, (v: any) => v.labels[0].label.name = 'bad\nname', (v: any) => v.labels[0].label.description = '\ud800']) await assert.rejects(repositoryLabelCatalog(fixture(change).c, 100), failure(502));
  await assert.rejects(repositoryLabelCatalog(fixture((v, _h, p) => { if (p === 2) v.labels = [row(20)]; }).c, 100), failure(502));
});
test('catalog preserves upstream denied and busy errors without retry or organization fallback', async () => {
  for (const status of [401, 404, 503]) { const f = fixture(); (f.c.adapter as any).request = async () => { throw new PortalError(status, 'FIXTURE', 'Unavailable'); }; await assert.rejects(repositoryLabelCatalog(f.c, 100), failure(status)); assert.equal(f.calls.length, 0); }
});
