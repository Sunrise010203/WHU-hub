import { createHash, randomBytes, createCipheriv, createDecipheriv, type CipherGCM } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { AgentChange, AgentTask } from '../shared/contracts';
import { PortalError, validPath, type ProjectSnapshot } from './domain';
import { isProjectTextPath, withinDeadline } from './project-context';
import { redact } from './ai-collaboration';

const invalid = () => new PortalError(422, 'AGENT_INVALID_PROPOSAL', '修改提案不符合路径、文本、凭据或大小限制，请缩小任务后重试。');
export const digestOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function snapshotPath(value: unknown): string {
  const path = validPath(value, false);
  if (path.length > 240 || !/^[a-zA-Z0-9_./-]+$/.test(path) || path.split('/').some(p => p.startsWith('.') || /[. ]$/.test(p) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)) || !isProjectTextPath(path) || /(?:^|\/)(?:ops|scripts)(?:\/|$)/i.test(path)) throw invalid();
  return path;
}
export function agentPath(value: unknown): string {
  const path = snapshotPath(value);
  if (/(?:^|\/)(?:Dockerfile|compose[^/]*|.*lock.*|package\.json|.*\.(?:pem|key|crt|p12|sh|cmd|bat|ps1))$/i.test(path)) throw invalid();
  return path;
}
export function safeText(value: unknown): value is string {
  return typeof value === 'string' && Buffer.byteLength(value) <= 48 * 1024 && !/[\x00\ud800-\udfff]/u.test(value) && redact(value).redactions === 0 && !/-----BEGIN .*PRIVATE KEY-----/.test(value);
}
export async function agentFiles(snapshot: ProjectSnapshot, sha: string) {
  if (snapshot.truncated || snapshot.entries.length > 1000) throw new PortalError(422, 'AGENT_SNAPSHOT_LIMIT', '仓库清单不完整，暂不支持该项目。');
  const files: Record<string, string> = Object.create(null); let bytes = 0;
  const signal = AbortSignal.timeout(20_000);
  for (const entry of snapshot.entries) {
    if (entry.type === 'dir') continue;
    if (entry.type !== 'file') throw new PortalError(422, 'AGENT_LINK_UNSUPPORTED', 'Coding Agent 暂不支持含符号链接或子模块的仓库。');
    if (!isProjectTextPath(entry.path)) continue;
    // Excluded paths never reach either the model or the sandbox.
    if (entry.path.split('/').some(p => p.startsWith('.')) || /(?:^|\/)(?:ops|scripts|node_modules|vendor|dist)(?:\/|$)/i.test(entry.path)) continue;
    snapshotPath(entry.path);
    if (entry.size > 48 * 1024 || Object.keys(files).length >= 80) throw invalid();
    const file = await withinDeadline(snapshot.readFile(entry.path), signal);
    if (file.commitSha !== sha || file.path !== entry.path || file.binary || file.truncated || !safeText(file.content)) throw invalid();
    bytes += Buffer.byteLength(file.content); if (bytes > 512 * 1024) throw invalid();
    files[entry.path] = file.content;
  }
  return files;
}
export function parseProposal(answer: string, allowed: string[], files: Record<string, string>): { summary: string; changes: AgentChange[] } {
  let value: any; try { value = JSON.parse(answer); } catch { throw invalid(); }
  if (!value || Object.keys(value).sort().join() !== 'changes,summary' || !safeText(value.summary) || !value.summary.trim() || value.summary.length > 2000 || !Array.isArray(value.changes) || !value.changes.length || value.changes.length > 8) throw invalid();
  const seen = new Set<string>(); let bytes = 0;
  const changes = value.changes.map((change: any) => {
    if (!change || Object.keys(change).sort().join() !== 'content,path') throw invalid();
    const path = agentPath(change.path), key = path.toLowerCase();
    if (!allowed.includes(path) || seen.has(key) || [...seen].some(other => key.startsWith(other + '/') || other.startsWith(key + '/')) || change.content !== null && !safeText(change.content)) throw invalid();
    seen.add(key); bytes += Buffer.byteLength(change.content || '');
    const before = files[path] ?? null;
    if (before === change.content || bytes > 192 * 1024) throw invalid();
    return { path, before, after: change.content };
  });
  return { summary: value.summary, changes };
}
export type StoredTask = AgentTask & { files: Record<string, string> };
export class AgentStore {
  private db: DatabaseSync;
  constructor(path: string, private key: Buffer) {
    if (key.length !== 32) throw new Error('Agent encryption key must contain 32 bytes');
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS agent_tasks(id TEXT PRIMARY KEY,repo INTEGER,user INTEGER,data TEXT NOT NULL)');
    // Authenticated decryption also detects a wrong deployment key at startup.
    try { for (const raw of this.db.prepare('SELECT data FROM agent_tasks').iterate()) {
      const row = raw as { data: string };
      const task = this.decode(row.data);
      if (task.state === 'verifying' || task.state === 'publishing') {
        task.state = task.state === 'publishing' ? 'publish-uncertain' : 'failed';
        task.error = '服务重启中断操作；发布结果不确定时请在 Gitea 检查任务分支，不可盲目重试。'; this.save(task);
      }
    } } catch { this.db.close(); throw new Error('Agent database cannot be decrypted; restore the original encryption key'); }
  }
  private encode(task: StoredTask) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv);
    return Buffer.concat([iv, this.encrypt(cipher, task)]).toString('base64');
  }
  private encrypt(cipher: CipherGCM, task: StoredTask) {
    const body = Buffer.concat([cipher.update(JSON.stringify(task), 'utf8'), cipher.final()]);
    return Buffer.concat([cipher.getAuthTag(), body]);
  }
  private decode(value: string): StoredTask {
    const bytes = Buffer.from(value, 'base64'), decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
  }
  save(task: StoredTask) { this.db.prepare('INSERT INTO agent_tasks(id,repo,user,data) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(task.id, task.repoId, task.userId, this.encode(task)); }
  room() { if ((this.db.prepare('SELECT count(*) AS n FROM agent_tasks').get() as { n: number }).n >= 1000) throw new PortalError(507, 'AGENT_CAPACITY', '任务存储已满，请联系管理员归档。'); }
  get(id: string, repo: number, user: number): StoredTask {
    const row = this.db.prepare('SELECT data FROM agent_tasks WHERE id=? AND repo=? AND user=?').get(id, repo, user) as { data: string } | undefined;
    if (!row) throw new PortalError(404, 'AGENT_TASK_NOT_FOUND', '任务不存在或不属于当前用户。');
    const task = this.decode(row.data);
    if (task.id !== id || task.repoId !== repo || task.userId !== user) throw new PortalError(404, 'AGENT_TASK_NOT_FOUND', '任务不存在或不属于当前用户。');
    return task;
  }
  list(repo: number, user: number) { return (this.db.prepare('SELECT data FROM agent_tasks WHERE repo=? AND user=? ORDER BY rowid DESC LIMIT 50').all(repo, user) as { data: string }[]).map(row => this.decode(row.data)).filter(task => task.repoId === repo && task.userId === user).map(({ id, instruction, state, createdAt, digest }) => ({ id, instruction, state, createdAt, digest })); }
  close() { this.db.close(); }
}
export const publicTask = ({ files: _, ...task }: StoredTask): AgentTask => task;

export interface VerifierConfig { url: string; token: string }
export async function verifyTask(task: StoredTask, config: VerifierConfig, fetcher: typeof fetch = fetch, approvedTests?: readonly string[]) {
  const files = { ...task.files };
  for (const change of task.changes) { if (change.after === null) delete files[change.path]; else files[change.path] = change.after; }
  const candidates = Object.keys(files).filter(path => /(?:^|\/)[^/]+\.test\.(?:js|mjs|cjs)$/.test(path));
  const tests = approvedTests ? [...approvedTests] : candidates;
  if (approvedTests && (tests.some(path => !candidates.includes(path) || task.changes.some(change => change.path === path)) || new Set(tests).size !== tests.length)) throw invalid();
  if (!tests.length) throw new PortalError(422, 'AGENT_NO_TESTS', '隔离验证需要至少一个 *.test.js/mjs/cjs 文件（当前仅支持 Node 内置测试）。');
  const nonce = randomBytes(24).toString('hex'), input = { version: 1, profile: 'node-test', nonce, digest: task.digest, baseSha: task.baseSha, files, tests };
  const response = await fetcher(config.url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90_000), headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  if (!response.ok) { await response.body?.cancel(); throw new Error('Verifier unavailable'); }
  const reader = response.body?.getReader(); let size = 0; const chunks: Uint8Array[] = [];
  if (reader) for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 4096) { await reader.cancel(); throw new Error('Verifier response too large'); } chunks.push(part.value); }
  const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (result.version !== 1 || result.nonce !== nonce || result.digest !== task.digest || result.baseSha !== task.baseSha || result.profile !== 'node-test' || typeof result.passed !== 'boolean') throw new Error('Verifier binding mismatch');
  // Do not expose untrusted test logs (which can contain credentials/HTML) in the portal.
  return { passed: result.passed, profile: 'node-test', checkedAt: new Date().toISOString(), message: result.passed ? '远程隔离 Node 测试通过（仅覆盖发送的安全文本快照，不替代完整 CI）。' : '远程隔离测试失败；请检查修改与测试，完整日志由隔离主机管理员保管。' };
}
