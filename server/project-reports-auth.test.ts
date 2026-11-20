import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { projectReportRoutes } from './project-reports';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { PortalError, type Identity } from './domain';
import type { Repository } from '../shared/contracts';

async function fixture(t: { after(f: () => Promise<void>): void }) {
  const directory = mkdtempSync(path.join(tmpdir(), 'whu-project-report-auth-')), file = path.join(directory, 'reports.sqlite');
  const app = Fastify(), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' });
  let identity: Identity = { user: { id: 2, login: 'reporter', name: 'Reporter' }, accessToken: 'unit-token', oauthScopes: [...OAUTH_SCOPES] };
  const repo: Repository = { id: 10, ownerId: 1, owner: 'owner', name: 'target', createdAt: '2026-11-16T00:00:00Z', description: '', visibility: 'private', archived: false, language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: false, admin: false } };
  const state = { reads: 0, currents: 0, onRead: undefined as undefined | (() => void), onCurrent: undefined as undefined | (() => void), onAudit: undefined as undefined | (() => void) }, audits: unknown[][] = [];
  projectReportRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_PROJECT_REPORTS_ENABLED: 'true', PROJECT_REPORT_DB_PATH: file, PROJECT_REPORT_MODERATOR_IDS: '3' }, staticRoot: false,
    current: async () => { state.currents++; state.onCurrent?.(); return identity; }, access: async () => { state.reads++; state.onRead?.(); return { identity, repo: structuredClone(repo) }; },
    audit: (...args) => { audits.push(args); state.onAudit?.(); } });
  app.setErrorHandler((e: any, _r, reply) => reply.code(e instanceof PortalError ? e.status : 500).send({ error: { code: e instanceof PortalError ? e.code : 'INTERNAL' } }));
  t.after(async () => { await app.close(); assert.ok(path.resolve(directory).startsWith(path.resolve(tmpdir()) + path.sep)); rmSync(directory, { recursive: true, force: true }); });
  const call = (method: 'GET' | 'POST', suffix = '', payload?: any) => app.inject({ method, url: '/api/portal/v1/repos/10/reports' + suffix, ...(payload === undefined ? {} : { payload }) });
  const create = () => call('POST', '', { reason: 'abuse', detail: 'PRIVATE-DETAIL' });
  return { app, repo, state, identity, audits, file, call, create, replace: () => { identity = structuredClone(identity); } };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
const changes: Array<[string, (f: Fixture) => void]> = [
  ['token', f => { f.identity.accessToken = 'changed'; }], ['grant', f => { f.identity.oauthScopes = ['all']; }],
  ['actor', f => { f.identity.user.id = 3; }], ['login', f => { f.identity.user.login = 'changed'; }], ['identity object', f => f.replace()],
  ['repository creation', f => { f.repo.createdAt = '2026-11-16T00:00:01Z'; }], ['repository read', f => { f.repo.permissions.read = false; }],
];
for (const [name, change] of changes) test('project report precommit ' + name + ' change never writes', async t => {
  const f = await fixture(t); f.state.onRead = () => { if (f.state.reads === 2) change(f); };
  const response = await f.create(); assert.ok([401, 403, 404, 409].includes(response.statusCode), response.body); assert.doesNotMatch(response.body, /PRIVATE|reporterId|unit-token/);
  const db = new DatabaseSync(f.file); try { assert.equal(db.prepare('SELECT count(*) n FROM project_reports').get()!.n, 0); assert.equal(db.prepare('SELECT count(*) n FROM project_report_events').get()!.n, 0); } finally { db.close(); }
  assert.equal(f.audits.length, 0);
});
for (const [name, change] of [...changes, ['audit failure', () => { throw Error('PRIVATE-AUDIT'); }] as [string, (f: Fixture) => void]]) test('project report postcommit ' + name + ' is unknown, exactly one record retained', async t => {
  const f = await fixture(t); f.state.onAudit = () => change(f);
  const response = await f.create(); assert.equal(response.statusCode, 503, response.body); assert.equal(response.json().error.code, 'PROJECT_REPORT_WRITE_UNCERTAIN'); assert.doesNotMatch(response.body, /PRIVATE|reporterId|unit-token/);
  const db = new DatabaseSync(f.file); try { assert.equal(db.prepare('SELECT count(*) n FROM project_reports').get()!.n, 1); assert.equal(db.prepare('SELECT count(*) n FROM project_report_events').get()!.n, 1); } finally { db.close(); }
  assert.doesNotMatch(JSON.stringify(f.audits), /PRIVATE|unit-token|"detail"|"note"|"reason"/);
});

test('project reporter read discards data after native identity mismatch', async t => {
  const f = await fixture(t); assert.equal((await f.create()).statusCode, 200); f.state.currents = 0;
  f.state.onCurrent = () => { if (f.state.currents === 2) f.identity.accessToken = 'changed'; };
  const response = await f.call('GET'); assert.equal(response.statusCode, 401); assert.doesNotMatch(response.body, /PRIVATE|items|total/);
});

test('project report target rejects normalized impossible timestamps before storing any identity', async t => {
  const f = await fixture(t);
  for (const date of ['2026-02-30T00:00:00Z', '2026-11-16', '0000-11-16T00:00:00Z', '2026-11-16T24:00:00Z', '2026-11-16T00:00:00+24:00']) {
    f.repo.createdAt = date; const response = await f.create(); assert.equal(response.statusCode, 502, date); assert.equal(response.json().error.code, 'INVALID_PROJECT_REPORT_TARGET');
  }
  assert.equal(f.audits.length, 0);
});

test('project report SQL event failure rolls back both rows and emits no audit', async t => {
  const f = await fixture(t), db = new DatabaseSync(f.file);
  db.exec("CREATE TRIGGER reject_report_event BEFORE INSERT ON project_report_events BEGIN SELECT RAISE(ABORT,'PRIVATE-SQL'); END;");
  try { const r = await f.create(); assert.equal(r.statusCode, 500); assert.doesNotMatch(r.body, /PRIVATE/); assert.equal(db.prepare('SELECT count(*) n FROM project_reports').get()!.n, 0); assert.equal(f.audits.length, 0); } finally { db.close(); }
});

test('project report limits retain all existing rows without partial writes', async t => {
  const f = await fixture(t); const first = (await f.create()).json().report;
  const db = new DatabaseSync(f.file);
  try {
    db.exec('BEGIN');
    const seed = db.prepare("INSERT INTO project_reports SELECT ?,repo+?,incarnation,owner,name,reporter,reason,detail,status,version,created,updated FROM project_reports WHERE id=?");
    for (let i = 1; i < 100; i++) seed.run('fixture-' + i, i, first.id);
    db.exec('COMMIT'); f.repo.id = 10; f.repo.createdAt = '2026-11-17T00:00:00Z';
    const response = await f.create(); assert.equal(response.statusCode, 413); assert.equal(db.prepare('SELECT count(*) n FROM project_reports').get()!.n, 100);
    f.identity.user.id = 3;
    db.prepare('UPDATE project_reports SET version=20 WHERE id=?').run(first.id);
    const result = await f.app.inject({ method: 'POST', url: '/api/portal/v1/moderation/project-reports/' + first.id + '/state', payload: { version: 20, status: 'resolved', note: 'PRIVATE-NOTE' } });
    assert.equal(result.statusCode, 413); assert.equal(db.prepare('SELECT status FROM project_reports WHERE id=?').get(first.id)!.status, 'pending');
  } finally { db.close(); }
});
