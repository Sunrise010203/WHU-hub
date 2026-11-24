import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { projectReportRoutes } from './project-reports';
import { GiteaAdapter } from './gitea';
import { databaseInventory } from '../ops/runtime-policy';

test('project reports fail closed on configuration, public paths, database collisions and wrong origin', async t => {
  const root = mkdtempSync(path.join(tmpdir(), 'whu-project-report-store-')), file = path.join(root, 'reports.sqlite');
  t.after(() => { assert.ok(path.resolve(root).startsWith(path.resolve(tmpdir()) + path.sep)); rmSync(root, { recursive: true, force: true }); });
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' });
  const base = { NODE_ENV: 'test', WEB_PROJECT_REPORTS_ENABLED: 'true', PROJECT_REPORT_DB_PATH: file, PROJECT_REPORT_MODERATOR_IDS: '3' };
  const register = (app: ReturnType<typeof Fastify>, env: NodeJS.ProcessEnv, staticRoot: string | false = false) => projectReportRoutes(app, adapter, { env, staticRoot, current: async () => { throw Error('unused'); }, access: async () => { throw Error('unused'); }, audit: () => {} });
  for (const extra of [
    { WEB_PROJECT_REPORTS_ENABLED: 'yes' }, { NODE_ENV: 'production' }, { PROJECT_REPORT_MODERATOR_IDS: '' }, { PROJECT_REPORT_MODERATOR_IDS: '3,3' }, { PROJECT_REPORT_MODERATOR_IDS: ' 3' }, { PROJECT_REPORT_MODERATOR_IDS: '0' }, { PROJECT_REPORT_MODERATOR_IDS: '9007199254740992' },
    { PROJECT_REPORT_DB_PATH: 'relative.sqlite' }, { SECURITY_DB_PATH: file }, { SECURITY_DB_PATH: file + '-wal' }, { CAMPUS_DB_PATH: file + '-shm' },
  ]) { const app = Fastify(); assert.throws(() => register(app, { ...base, ...extra })); await app.close(); }
  assert.equal(existsSync(file), false);
  const publicApp = Fastify(); assert.throws(() => register(publicApp, base, root), /static/); await publicApp.close();
  const app = Fastify(); register(app, base); await app.close();
  const before = readFileSync(file), db = new DatabaseSync(file); db.prepare('UPDATE project_report_origin SET origin=?').run('http://other.invalid'); db.close();
  const wrong = Fastify(); assert.throws(() => register(wrong, base), /origin/); await wrong.close();
  const check = new DatabaseSync(file); try { assert.equal(check.prepare('SELECT origin FROM project_report_origin').get()!.origin, 'http://other.invalid'); assert.equal(check.prepare('SELECT count(*) n FROM project_reports').get()!.n, 0); } finally { check.close(); }
  assert.ok(before.length > 0);
});

test('retained project reports are inventoried even while disabled; enabling requires persistent inventory', () => {
  const base = { SECURITY_DB_PATH: '/data/security.sqlite', CAMPUS_DB_PATH: '/data/campus.sqlite' };
  const entries = databaseInventory({ ...base, PROJECT_REPORT_DB_PATH: '/data/reports.sqlite', WEB_PROJECT_REPORTS_ENABLED: 'false' });
  assert.equal(entries.find(row => row.key === 'PROJECT_REPORT_DB_PATH')!.file, '/data/reports.sqlite');
  assert.throws(() => databaseInventory({ ...base, WEB_PROJECT_REPORTS_ENABLED: 'true' }));
  for (const file of ['/data/security.sqlite', '/data/security.sqlite-wal', '/data/security.sqlite/child', '/public/reports.sqlite']) assert.throws(() => databaseInventory({ ...base, PROJECT_REPORT_DB_PATH: file }));
});
