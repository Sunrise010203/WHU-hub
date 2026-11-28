import { DatabaseSync } from 'node:sqlite';

// Shared origin/version validation; additive stores must not reinterpret old saved-view rows.
export function projectViewsDatabase(file: string, origin: string) {
  const db = new DatabaseSync(file);
  let transaction = false;
  try {
    db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;');
    db.exec('BEGIN IMMEDIATE'); transaction = true;
    db.exec(`CREATE TABLE IF NOT EXISTS project_view_origin (id INTEGER PRIMARY KEY CHECK(id=1), origin TEXT NOT NULL, version INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS project_saved_views (id TEXT PRIMARY KEY, scope TEXT NOT NULL, project INTEGER NOT NULL, owner TEXT NOT NULL, visibility TEXT NOT NULL, archived INTEGER NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS project_views_scope ON project_saved_views(scope,project,visibility,owner,archived);`);
    const stored = db.prepare('SELECT origin,version FROM project_view_origin WHERE id=1').get();
    if (stored && (stored.origin !== origin || stored.version !== 1)) throw Error('Project views database belongs to another Gitea origin or unsupported schema');
    db.prepare('INSERT OR IGNORE INTO project_view_origin VALUES(1,?,1)').run(origin);
    db.exec('COMMIT');
  } catch (error) { try { if (transaction) db.exec('ROLLBACK'); } finally { db.close(); } throw error; }
  return db;
}
