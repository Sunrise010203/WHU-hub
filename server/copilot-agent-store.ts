import { createCipheriv, createDecipheriv, randomBytes, type CipherGCM } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { CopilotSessionDetail, CopilotSessionSummary } from '../shared/copilot-agent';
import { PortalError } from './domain';

export interface StoredCopilotSession extends CopilotSessionDetail {
  userId: number;
  baseFiles: Record<string, string>;
  edits: Record<string, string | null>;
  issueContext?: { number: number; title: string; body: string };
}

export function publicSession(session: StoredCopilotSession): CopilotSessionDetail {
  const { userId: _u, baseFiles: _b, edits: _e, issueContext: _i, ...detail } = session;
  return detail;
}

export function summarizeSession(session: StoredCopilotSession): CopilotSessionSummary {
  return {
    id: session.id,
    repoId: session.repoId,
    base: session.base,
    instruction: session.instruction,
    ...(session.issueNumber !== undefined ? { issueNumber: session.issueNumber } : {}),
    state: session.state,
    fileCount: session.fileCount,
    ...(session.pullNumber !== undefined ? { pullNumber: session.pullNumber } : {}),
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

export class CopilotAgentStore {
  private db: DatabaseSync;

  constructor(path: string, private key: Buffer) {
    if (key.length !== 32) throw new Error('Copilot Agent encryption key must contain 32 bytes');
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS copilot_sessions(id TEXT PRIMARY KEY, repo INTEGER NOT NULL, user INTEGER NOT NULL, updated_at TEXT NOT NULL, data TEXT NOT NULL)');
    try {
      for (const raw of this.db.prepare('SELECT data FROM copilot_sessions').iterate()) {
        const task = this.decode((raw as { data: string }).data);
        if (task.state === 'queued' || task.state === 'running' || task.state === 'verifying') {
          task.state = 'failed';
          task.error = '服务重启中断任务，可发送追问继续处理。';
          task.updatedAt = new Date().toISOString();
          this.save(task);
        } else if (task.state === 'publishing') {
          task.state = 'publish-uncertain';
          task.error = '发布过程中服务重启；请在 Gitea 核对任务分支与 PR，不要盲目重试。';
          task.updatedAt = new Date().toISOString();
          this.save(task);
        }
      }
    } catch {
      this.db.close();
      throw new Error('Copilot Agent database cannot be decrypted; restore the original encryption key');
    }
  }

  private encode(session: StoredCopilotSession) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    return Buffer.concat([iv, this.encrypt(cipher, session)]).toString('base64');
  }

  private encrypt(cipher: CipherGCM, session: StoredCopilotSession) {
    const body = Buffer.concat([cipher.update(JSON.stringify(session), 'utf8'), cipher.final()]);
    return Buffer.concat([cipher.getAuthTag(), body]);
  }

  private decode(value: string): StoredCopilotSession {
    const bytes = Buffer.from(value, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
  }

  save(session: StoredCopilotSession) {
    this.db.prepare(
      'INSERT INTO copilot_sessions(id,repo,user,updated_at,data) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at, data=excluded.data',
    ).run(session.id, session.repoId, session.userId, session.updatedAt, this.encode(session));
  }

  get(id: string, repo: number, user: number): StoredCopilotSession {
    const row = this.db.prepare('SELECT data FROM copilot_sessions WHERE id=? AND repo=? AND user=?').get(id, repo, user) as { data: string } | undefined;
    if (!row) throw new PortalError(404, 'COPILOT_SESSION_NOT_FOUND', 'Coding Agent 会话不存在或无权查看。');
    return this.decode(row.data);
  }

  list(repo: number, user: number, limit = 30): CopilotSessionSummary[] {
    const rows = this.db.prepare('SELECT data FROM copilot_sessions WHERE repo=? AND user=? ORDER BY updated_at DESC LIMIT ?').all(repo, user, limit) as Array<{ data: string }>;
    return rows.map(row => summarizeSession(this.decode(row.data)));
  }

  prune(maxRows = 1000) {
    const count = (this.db.prepare('SELECT count(*) AS n FROM copilot_sessions').get() as { n: number }).n;
    if (count < maxRows) return;
    const remove = count - maxRows + 1;
    this.db.prepare('DELETE FROM copilot_sessions WHERE id IN (SELECT id FROM copilot_sessions ORDER BY updated_at ASC LIMIT ?)').run(remove);
  }

  close() {
    this.db.close();
  }
}
