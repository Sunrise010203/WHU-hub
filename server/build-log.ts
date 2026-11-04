import { gunzipSync } from 'node:zlib';
import type { BuildLog, Repository } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import { PortalError, validCommit, type Identity } from './domain';
import { fingerprint, prepareLog, redact } from './ai-collaboration';

export async function readBuildLog(adapter: GiteaAdapter, identity: Identity, repo: Repository, run: number, job: number): Promise<BuildLog> {
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/actions`;
  const { data: build } = await adapter.request<{ id: number; head_sha: string; repository?: { id: number }; status?: string; conclusion?: string }>(`${root}/runs/${run}`, identity);
  const { data: task } = await adapter.request<{ id: number; run_id: number; head_sha?: string; name: string; status?: string; conclusion?: string }>(`${root}/jobs/${job}`, identity);
  if (!Number.isSafeInteger(build.id) || build.id !== run || (build.repository && build.repository.id !== repo.id) || task.id !== job || task.run_id !== build.id) throw new PortalError(404, 'LOG_NOT_FOUND', '日志任务不属于此构建，或没有访问权限。');
  const commitSha = validCommit(build.head_sha);
  if (task.head_sha && validCommit(task.head_sha) !== commitSha) throw new PortalError(409, 'LOG_VERSION_CHANGED', '构建与任务提交不同，请刷新日志来源。');
  const { data: bytes, headers } = await adapter.request<Buffer>(`${root}/jobs/${job}/logs`, identity, {}, 'bytes');
  let text: string;
  try {
    if (headers.get('content-type')?.includes('zip') && !headers.get('content-type')?.includes('gzip')) throw new Error('Unsupported archive');
    const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes, { maxOutputLength: 128 * 1024 }) : bytes;
    if (raw.byteLength > 128 * 1024 || raw.includes(0)) throw new Error('Invalid log');
    text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch { throw new PortalError(422, 'UNSUPPORTED_LOG', '日志不是支持的 UTF-8 文本/gzip 或超过 128 KiB。请导出并检查较小的文本日志后手动提供。'); }
  const prepared = prepareLog(text);
  const log: BuildLog = { source: 'gitea', hash: '', text: prepared.text, totalLines: prepared.totalLines, redactions: prepared.redactions, run, job, name: redact(task.name || '').text.slice(0, 200), commitSha, status: task.conclusion || task.status || build.conclusion || build.status || '' };
  log.hash = fingerprint(log); // Bind the preview to provenance as well as sanitized content.
  return log;
}
