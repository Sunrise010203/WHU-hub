import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { PortalError } from './domain';

const maxEntries = 16000;
const maxFileBytes = 65536;
const maxSnapshotBytes = 8 * 1024 * 1024;
const maxLines = 120000;
const maxMatches = 4096;
const maxSnapshots = 12;
const maxRetainedBytes = 32 * 1024 * 1024;
const snapshotAgeMs = 7 * 24 * 60 * 60 * 1000;
const sha = /^[a-f0-9]{40}$/;

export interface SnapshotIdentity {
  repositoryId: number;
  ownerId: number;
  commitSha: string;
  treeSha: string;
}

interface FileText {
  path: string;
  blobSha: string;
  lines: string[];
}

export interface SnapshotMaterial {
  text: FileText[];
  bytes: number;
  files: number;
  symlinks: number;
  submodules: number;
}

export type SnapshotRow = { id: number; files: number; text_files: number; bytes: number; symlinks: number; submodules: number };
export type MatchRow = { path: string; blob_sha: string; line: number; text: string };
const unavailable = () => new PortalError(502, 'INVALID_CODE_SEARCH_RESPONSE', '代码服务未返回完整有效的固定提交文件。');
export const codeIndexLimit = () => new PortalError(413, 'CODE_SEARCH_LIMIT', '完整代码检索超过容量限制，请缩小检索范围。');

function validSnapshotPath(path: unknown): path is string {
  return typeof path === 'string' && !!path && Buffer.byteLength(path) <= 2048 && Buffer.from(path).toString('utf8') === path &&
    !/[\\\x00-\x1f\x7f-\x9f]/.test(path) && path.split('/').every(part => !!part && part !== '.' && part !== '..');
}

export function codeTextLines(bytes: Buffer): string[] | undefined {
  const text = bytes.toString('utf8');
  if (!Buffer.from(text).equals(bytes) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text)) return undefined;
  if (!text) return [];
  const lines = text.split(/\r\n|\r|\n/);
  if (/(?:\r\n|\r|\n)$/.test(text)) lines.pop();
  return lines;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function size(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function decodeSnapshotMaterial(raw: unknown, expected: SnapshotIdentity): SnapshotMaterial {
  if (!record(raw) || raw.repository_id !== expected.repositoryId || raw.commit_sha !== expected.commitSha ||
      raw.tree_sha !== expected.treeSha || raw.complete !== true || !Array.isArray(raw.files) || !record(raw.blobs) ||
      !size(raw.symlinks) || !size(raw.submodules)) throw unavailable();
  if (raw.files.length + raw.symlinks + raw.submodules > maxEntries || Object.keys(raw.blobs).length > raw.files.length) throw codeIndexLimit();
  const paths = new Set<string>(), validated = new Map<string, { size: number; lines?: string[] }>();
  const text: FileText[] = [];
  let bytes = 0, lineCount = 0;
  for (const file of raw.files) {
    if (!record(file) || !validSnapshotPath(file.path) || typeof file.sha !== 'string' || !sha.test(file.sha) ||
        !size(file.size) || paths.has(file.path)) throw unavailable();
    paths.add(file.path);
    bytes += file.size;
    if (file.size > maxFileBytes || bytes > maxSnapshotBytes) throw codeIndexLimit();
    let content = validated.get(file.sha);
    if (!content) {
      const encoded = Object.hasOwn(raw.blobs, file.sha) ? raw.blobs[file.sha] : undefined;
      if (typeof encoded !== 'string' || encoded.length !== Math.ceil(file.size / 3) * 4) throw unavailable();
      const data = Buffer.from(encoded, 'base64');
      if (data.length !== file.size || data.toString('base64') !== encoded ||
          createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex') !== file.sha) throw unavailable();
      content = { size: data.length, lines: codeTextLines(data) };
      validated.set(file.sha, content);
    }
    if (content.size !== file.size) throw unavailable();
    if (!content.lines) continue;
    lineCount += content.lines.length;
    if (lineCount > maxLines) throw codeIndexLimit();
    text.push({ path: file.path, blobSha: file.sha, lines: content.lines });
  }
  if (validated.size !== Object.keys(raw.blobs).length) throw unavailable();
  return { text, bytes, files: raw.files.length, symlinks: raw.symlinks, submodules: raw.submodules };
}

export class CodeSnapshotIndex {
  private readonly db: DatabaseSync;

  constructor(file: string, origin: string, private readonly now = Date.now) {
    const db = this.db = new DatabaseSync(file, { timeout: 3000 });
    try {
      db.exec(`PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA max_page_count = 32768;
        CREATE TABLE IF NOT EXISTS code_index_binding (id INTEGER PRIMARY KEY CHECK(id = 1), origin TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS code_snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT, repository_id INTEGER NOT NULL, owner_id INTEGER NOT NULL,
          commit_sha TEXT NOT NULL, tree_sha TEXT NOT NULL, files INTEGER NOT NULL, text_files INTEGER NOT NULL,
          bytes INTEGER NOT NULL, symlinks INTEGER NOT NULL, submodules INTEGER NOT NULL, built_at INTEGER NOT NULL,
          UNIQUE(repository_id, owner_id, commit_sha, tree_sha)
        );
        CREATE TABLE IF NOT EXISTS code_snapshot_lines (
          id INTEGER PRIMARY KEY, snapshot INTEGER NOT NULL REFERENCES code_snapshots(id) ON DELETE CASCADE,
          path TEXT NOT NULL, blob_sha TEXT NOT NULL, line INTEGER NOT NULL, text TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS code_snapshot_lines_scope ON code_snapshot_lines(snapshot, path, line);
        CREATE VIRTUAL TABLE IF NOT EXISTS code_snapshot_text USING fts5(text, content='code_snapshot_lines',
          content_rowid='id', tokenize='trigram case_sensitive 1');
        CREATE TRIGGER IF NOT EXISTS code_index_line_insert AFTER INSERT ON code_snapshot_lines BEGIN
          INSERT INTO code_snapshot_text(rowid, text) VALUES (new.id, new.text);
        END;
        CREATE TRIGGER IF NOT EXISTS code_index_line_delete AFTER DELETE ON code_snapshot_lines BEGIN
          INSERT INTO code_snapshot_text(code_snapshot_text, rowid, text) VALUES ('delete', old.id, old.text);
        END;
        INSERT INTO code_snapshot_text(code_snapshot_text, rank) VALUES ('secure-delete', 1);
      `);
      db.prepare('INSERT INTO code_index_binding VALUES (1, ?) ON CONFLICT(id) DO NOTHING').run(origin);
      if (db.prepare('SELECT origin FROM code_index_binding WHERE id=1').get()?.origin !== origin) throw Error('Code index belongs to a different native origin');
      this.prune(this.now());
    } catch (error) {
      db.close();
      throw error;
    }
  }

  find(identity: SnapshotIdentity): SnapshotRow | undefined {
    return this.db.prepare(`SELECT id, files, text_files, bytes, symlinks, submodules FROM code_snapshots
      WHERE repository_id=? AND owner_id=? AND commit_sha=? AND tree_sha=? AND built_at>=?`).get(identity.repositoryId,
      identity.ownerId, identity.commitSha, identity.treeSha, this.now() - snapshotAgeMs) as SnapshotRow | undefined;
  }

  private prune(now: number) {
    this.db.prepare('DELETE FROM code_snapshots WHERE built_at < ?').run(now - snapshotAgeMs);
  }

  replace(identity: SnapshotIdentity, material: SnapshotMaterial): SnapshotRow {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const now = this.now();
      this.prune(now);
      let snapshot = this.find(identity);
      if (!snapshot) {
        this.db.prepare('DELETE FROM code_snapshots WHERE id IN (SELECT id FROM code_snapshots ORDER BY id DESC LIMIT -1 OFFSET ?)').run(maxSnapshots - 1);
        this.db.prepare(`DELETE FROM code_snapshots WHERE id IN (
          SELECT id FROM (SELECT id, sum(bytes) OVER (ORDER BY id DESC) AS retained FROM code_snapshots) WHERE retained>?
        )`).run(maxRetainedBytes - material.bytes);
        const row = this.db.prepare(`INSERT INTO code_snapshots (repository_id, owner_id, commit_sha, tree_sha, files, text_files, bytes, symlinks, submodules, built_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(identity.repositoryId, identity.ownerId, identity.commitSha, identity.treeSha,
          material.files, material.text.length, material.bytes, material.symlinks, material.submodules, now);
        const line = this.db.prepare('INSERT INTO code_snapshot_lines(snapshot, path, blob_sha, line, text) VALUES (?, ?, ?, ?, ?)');
        for (const file of material.text) for (const [index, value] of file.lines.entries()) {
          line.run(row.lastInsertRowid, file.path, file.blobSha, index + 1, value);
        }
        snapshot = this.find(identity)!;
      }
      this.db.exec('COMMIT');
      return snapshot;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      if ((error as { errcode?: number } | null)?.errcode === 13) throw codeIndexLimit(); // SQLITE_FULL
      throw error;
    }
  }

  search(snapshot: SnapshotRow, keyword: string): MatchRow[] {
    const table = 'code_snapshot_lines';
    const sql = `SELECT lines.path, lines.blob_sha, lines.line, lines.text FROM ${table} lines`;
    const filter = 'lines.snapshot=? AND instr(lines.text,?)>0 ORDER BY lines.path, lines.line LIMIT ?';
    const hits = Array.from(keyword).length < 3
      ? this.db.prepare(`${sql} WHERE ${filter}`).iterate(snapshot.id, keyword, maxMatches + 1)
      : this.db.prepare(`${sql} JOIN code_snapshot_text ON code_snapshot_text.rowid=lines.id
          WHERE code_snapshot_text MATCH ? AND ${filter}`).iterate('"' + keyword.replaceAll('"', '""') + '"', snapshot.id, keyword, maxMatches + 1);
    const rows: MatchRow[] = [];
    let resultBytes = 0;
    for (const hit of hits) {
      resultBytes += Buffer.byteLength(JSON.stringify(hit));
      if (rows.length === maxMatches || resultBytes > 262144) throw codeIndexLimit();
      rows.push(hit as MatchRow);
    }
    return rows;
  }

  lookup(identity: SnapshotIdentity, keyword: string) {
    this.db.exec('BEGIN');
    try {
      const snapshot = this.find(identity);
      const result = snapshot ? { snapshot, matches: this.search(snapshot, keyword) } : undefined;
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }

  close() { this.db.close(); }
}
