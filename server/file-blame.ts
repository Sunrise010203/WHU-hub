import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { FileBlameResponse } from '../shared/file-blame';
import { blameJobHash, blamePath, parseBlameJob, parseBlameRepo, parseBlameResult, type BlameJob } from '../shared/blame-worker';
import { missing, PortalError, validCommit, type Identity } from './domain';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { MetadataContext, metadataFlag, metadataId, metadataInput, type MetadataAccess } from './issue-metadata';
import { parseNativeReviewJSON } from './native-review-thread-contract';

const maxBytes = 65536;
const unavailable = () => new PortalError(503, 'FILE_BLAME_UNAVAILABLE', '逐行溯源暂时不可用，请稍后重试。');
const badSource = () => new PortalError(502, 'INVALID_FILE_BLAME_SOURCE', '代码服务未返回可验证的文件版本。');
const tooLarge = () => new PortalError(413, 'FILE_BLAME_LIMIT', '逐行溯源支持不超过 64 KiB 和 2000 行的文本文件。');
const changed = () => new PortalError(409, 'FILE_BLAME_CHANGED', '项目或文件版本已变化，请重新读取。');
const session = () => new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');

type Worker = (job: BlameJob, context: MetadataContext) => Promise<unknown>;

function workerFor(port: number, token: string): Worker {
  return async job => {
    try {
      const signal = AbortSignal.timeout(38000);
      const response = await fetch(`http://127.0.0.1:${port}/blame`, {
        method: 'POST', redirect: 'error', signal,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(job),
      });
      if (response.status !== 200 || !response.body ||
          !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
        await response.body?.cancel();
        throw unavailable();
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 262144) {
            await reader.cancel();
            throw unavailable();
          }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      return parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    } catch { throw unavailable(); }
  };
}

function giteaBlameWorker(adapter: GiteaAdapter): Worker {
  return async (job, context) => {
    const { status, data } = await adapter.request<Record<string, unknown>>(context.root + '/git/fixed-blame/' +
      job.commitSha + '?' + new URLSearchParams({ path:job.path }), context.identity);
    if (status !== 200 || !data || Array.isArray(data) || data.complete !== true ||
        data.repository_id !== job.repo.id || data.owner_id !== job.repo.ownerId ||
        data.commit_sha !== job.commitSha || data.path !== job.path || data.blob_sha !== job.blobSha ||
        data.content_hash !== job.contentHash || data.size !== job.size) throw unavailable();
    return { version:1, nonce:job.nonce, jobHash:blameJobHash(job), complete:true, lines:data.lines };
  };
}

async function fileProof(context: MetadataContext, adapter: GiteaAdapter, commit: string, path: string) {
  const commitRecord = await adapter.request<{ sha?: unknown }>(context.root + '/git/commits/' + commit, context.identity);
  if (commitRecord.data?.sha !== commit) throw badSource();
  const filePath = path.split('/').map(encodeURIComponent).join('/');
  const file = (await adapter.request<{ sha?: string; path?: string; type?: string; size?: number; encoding?: string; content?: string }>(
    context.root + '/contents/' + filePath + '?' + new URLSearchParams({ ref: commit }), context.identity)).data;
  if (!file || Array.isArray(file) || file.path !== path || file.type !== 'file') throw missing();
  const size = file.size;
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) throw badSource();
  if (size > maxBytes) throw tooLarge();
  if (file.encoding !== 'base64' || typeof file.content !== 'string' ||
      typeof file.sha !== 'string' || !/^[a-f0-9]{40}$/.test(file.sha)) throw badSource();
  const bytes = Buffer.from(file.content, 'base64');
  if (bytes.length !== size || bytes.toString('base64') !== file.content ||
      createHash('sha1').update(`blob ${size}\0`).update(bytes).digest('hex') !== file.sha) throw badSource();
  let text: string;
  try {
    if (bytes.includes(0)) throw Error();
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch { throw new PortalError(415, 'FILE_BLAME_NOT_TEXT', '此文件无法作为 UTF-8 文本逐行溯源。'); }
  const lineCount = text ? text.split('\n').length - Number(text.endsWith('\n')) : 0;
  if (lineCount > 2000) throw tooLarge();
  return { blobSha: file.sha, contentHash: createHash('sha256').update(bytes).digest('hex'), size, lineCount };
}

export async function fileBlame(adapter: GiteaAdapter, id: number, commit: string, path: string,
  current: () => Promise<Identity>, access: MetadataAccess, worker: Worker): Promise<FileBlameResponse> {
  const identity = await current(), actor = identity.user.id, login = identity.user.login, token = identity.accessToken;
  const assertActor = (value: Identity) => {
    if (value !== identity || value.user.id !== actor || value.user.login !== login || !token || value.accessToken !== token) throw session();
  };
  const context = await MetadataContext.open(adapter, id, access, () => {}, false);
  const first = await context.refresh();
  assertActor(first.identity);
  const { repo } = first;
  if (repo.id !== id || !repo.permissions.read) throw missing();
  let binding: BlameJob['repo'];
  try { binding = parseBlameRepo({ id, ownerId: repo.ownerId, owner: repo.owner, name: repo.name }); }
  catch { throw badSource(); }
  const before = await fileProof(context, adapter, commit, path);
  assertActor(await current());
  assertActor((await context.refresh()).identity);
  const job = parseBlameJob({ version: 1, nonce: randomBytes(24).toString('hex'), repo: binding, commitSha: commit, path, ...before });
  let result;
  try { result = parseBlameResult(await worker(job, context), job); }
  catch {
    assertActor(await current());
    assertActor((await context.refresh()).identity);
    throw unavailable();
  }
  assertActor(await current());
  assertActor((await context.refresh()).identity);
  const after = await fileProof(context, adapter, commit, path);
  if (after.contentHash !== before.contentHash || after.blobSha !== before.blobSha) throw changed();
  const final = await context.refresh();
  assertActor(final.identity);
  assertActor(await current());
  if (final.repo.ownerId !== binding.ownerId || final.repo.owner !== binding.owner || final.repo.name !== binding.name ||
      !final.repo.permissions.read || final.repo.visibility !== repo.visibility) throw changed();
  return { commitSha: commit, path, complete: true, lines: result.lines };
}

export function fileBlameRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  current(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): ReturnType<MetadataAccess>;
}) {
  const enabled = metadataFlag(options.env, 'WEB_CODE_BLAME_ENABLED');
  const useNative = metadataFlag(options.env, 'WEB_CODE_BLAME_NATIVE_ENABLED');
  if (useNative && !enabled) throw Error('WEB_CODE_BLAME_NATIVE_ENABLED requires WEB_CODE_BLAME_ENABLED=true');
  let worker: Worker | undefined;
  if (enabled && adapter instanceof GiteaAdapter) {
    if (useNative) worker = giteaBlameWorker(adapter);
    else {
      const port = Number(options.env.BLAME_WORKER_PORT ?? '8092'), token = options.env.BLAME_WORKER_TOKEN ?? '';
      if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[A-Za-z0-9_-]{32,256}$/.test(token)) {
        throw Error('WEB_CODE_BLAME_ENABLED requires a valid local Blame worker configuration');
      }
      worker = workerFor(port, token);
    }
  }
  app.get('/api/portal/v1/repos/:id/file-blame', async request => {
    await options.current(request);
    if (!(adapter instanceof GiteaAdapter) || !worker) throw unavailable();
    const { commit, path } = metadataInput(request.query, ['commit', 'path']);
    let name: string;
    try { name = blamePath(path); }
    catch { throw new PortalError(400, 'INVALID_PATH', '文件路径无效。'); }
    const id = metadataId((request.params as { id: string }).id);
    return fileBlame(adapter, id, validCommit(commit), name, () => options.current(request), repo => options.access(request, repo), worker);
  });
}
