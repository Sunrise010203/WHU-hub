import { createHash } from 'node:crypto';

export interface BlameRepo { id: number; ownerId: number; owner: string; name: string }
export interface BlameJob { version: 1; nonce: string; repo: BlameRepo; commitSha: string; path: string; blobSha: string; contentHash: string; size: number; lineCount: number }
export interface BlameResult { version: 1; nonce: string; jobHash: string; complete: true; lines: Array<{ line: number; commitSha: string }> }
const invalid = () => new Error('Invalid Blame protocol');
function object(v: any, keys: string[]) { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || Object.keys(v).some(k => !keys.includes(k))) throw invalid(); }
const positive = (n: unknown) => Number.isSafeInteger(n) && Number(n) > 0;
const sha = (s: unknown, length = 40): s is string => typeof s === 'string' && new RegExp(`^[a-f0-9]{${length}}$`).test(s) && !/^0+$/.test(s);
export function parseBlameRepo(v: any): BlameRepo {
  object(v, ['id', 'ownerId', 'owner', 'name']); if (!positive(v.id) || !positive(v.ownerId) || ![v.owner, v.name].every(s => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(s))) throw invalid(); return { id: v.id, ownerId: v.ownerId, owner: v.owner, name: v.name };
}
export function blamePath(v: unknown): string {
  if (typeof v !== 'string' || !v || Buffer.byteLength(v) > 2048 || Buffer.from(v).toString('utf8') !== v || /[\\\x00-\x1f\x7f-\x9f]/.test(v) || v.startsWith('/') || /^[a-zA-Z]:/.test(v) || v.split('/').some(p => !p || p === '.' || p === '..')) throw invalid(); return v;
}
export function parseBlameJob(v: any): BlameJob {
  object(v, ['version', 'nonce', 'repo', 'commitSha', 'path', 'blobSha', 'contentHash', 'size', 'lineCount']);
  if (v.version !== 1 || !sha(v.nonce, 48) || !sha(v.commitSha) || !sha(v.blobSha) || !sha(v.contentHash, 64) || !Number.isSafeInteger(v.size) || v.size < 0 || v.size > 65536 || !Number.isSafeInteger(v.lineCount) || v.lineCount < 0 || v.lineCount > 2000 || (v.size === 0) !== (v.lineCount === 0)) throw invalid();
  return { version: 1, nonce: v.nonce, repo: parseBlameRepo(v.repo), commitSha: v.commitSha, path: blamePath(v.path), blobSha: v.blobSha, contentHash: v.contentHash, size: v.size, lineCount: v.lineCount };
}
export function blameJobHash(v: BlameJob) { return createHash('sha256').update(JSON.stringify([v.version, v.nonce, [v.repo.id, v.repo.ownerId, v.repo.owner, v.repo.name], v.commitSha, v.path, v.blobSha, v.contentHash, v.size, v.lineCount])).digest('hex'); }
export function parseBlameResult(v: any, job: BlameJob): BlameResult {
  object(v, ['version', 'nonce', 'jobHash', 'complete', 'lines']); if (v.version !== 1 || v.nonce !== job.nonce || v.jobHash !== blameJobHash(job) || v.complete !== true || !Array.isArray(v.lines) || v.lines.length !== job.lineCount) throw invalid();
  const lines = v.lines.map((line: any, i: number) => { object(line, ['line', 'commitSha']); if (line.line !== i + 1 || !sha(line.commitSha)) throw invalid(); return { line: line.line, commitSha: line.commitSha }; });
  return { version: 1, nonce: job.nonce, jobHash: v.jobHash, complete: true, lines };
}
