import { Readable } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { GiteaAdapter } from './gitea';
import type { PublicationDiscovery } from './publication-review-store';
import { missing, PortalError, type Identity } from './domain';

const incomplete = () => new PortalError(502, 'ZIP_INCOMPLETE', '代码服务未返回完整的仓库 ZIP，请稍后重试。');
const localHeader = 0x04034b50, endHeader = 0x06054b50, maxTail = 22 + 65535;
const hasEnd = (tail: Buffer) => {
  // The end record is 22 bytes plus an optional ZIP comment.
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === endHeader && i + 22 + tail.readUInt16LE(i + 20) === tail.length) return true;
  }
  return false;
};
export function countedZip(discovery: PublicationDiscovery, repo: Repository, commit: string) {
  return repo.visibility === 'campus' && repo.permissions.read && discovery.hasPublishedSnapshot(repo.id, commit);
}
type Access = (request: FastifyRequest) => Promise<{ identity: Identity; repo: Repository; commit: string; query: Record<string, string> }>;

export function repositoryZipRoutes(app: FastifyInstance, adapter: GiteaAdapter, access: Access, discovery: PublicationDiscovery) {
  app.get('/api/portal/v1/repos/:id/zip', { exposeHeadRoute: false }, async (request, reply) => {
    const { identity, repo, commit, query } = await access(request);
    if (!countedZip(discovery, repo, commit)) throw missing();
    if (Object.keys(query).some(key => key !== 'commit')) throw new PortalError(400, 'INVALID_ZIP_QUERY', '请仅指定完整提交编号。');
    if (request.headers.range !== undefined) throw new PortalError(416, 'ZIP_RANGE_UNSUPPORTED', '请重新下载完整 ZIP。');
    const controller = new AbortController();
    reply.raw.once('close', () => { if (!reply.raw.writableFinished) controller.abort(); });
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]);
    const upstream = await adapter.openRepositoryZip(identity, repo, commit, signal);
    const mime = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const encoding = upstream.headers.get('content-encoding')?.toLowerCase();
    const size = upstream.headers.get('content-length');
    if (!upstream.body || !['application/zip', 'application/octet-stream'].includes(mime ?? '') ||
        (encoding && encoding !== 'identity') || (size !== null && (!/^\d+$/.test(size) || !Number.isSafeInteger(Number(size)) || Number(size) < 22))) {
      await upstream.body?.cancel().catch(() => {});
      throw incomplete();
    }
    const reader = upstream.body.getReader();
    const cancel = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener('abort', cancel, { once: true });
    const read = async () => {
      try {
        signal.throwIfAborted();
        const next = await reader.read();
        signal.throwIfAborted();
        return next.done ? undefined : Buffer.from(next.value);
      } catch { throw incomplete(); }
    };
    const first: Buffer[] = [];
    try {
      let filled = 0;
      while (filled < 4) {
        const part = await read();
        if (!part) throw incomplete();
        if (part.length) { first.push(part); filled += part.length; }
      }
      const header = Buffer.concat(first.map(part => part.subarray(0, 4)), 4).readUInt32LE(0);
      if (header !== localHeader && header !== endHeader) throw incomplete();
      const fresh = await access(request);
      if (fresh.identity !== identity || fresh.repo.id !== repo.id || fresh.repo.owner !== repo.owner ||
          fresh.repo.ownerId !== repo.ownerId || fresh.repo.name !== repo.name || !countedZip(discovery, fresh.repo, commit)) throw missing();
    } catch (error) {
      cancel();
      signal.removeEventListener('abort', cancel);
      throw error;
    }
    let complete = false, bytes = 0, tail: Buffer = Buffer.alloc(0);
    function track(part: Buffer) {
      bytes += part.length;
      if (size !== null && bytes > Number(size)) throw incomplete();
      tail = part.length >= maxTail ? part.subarray(-maxTail) : Buffer.concat([tail.subarray(Math.max(0, tail.length + part.length - maxTail)), part]);
      return part;
    }
    const stream = Readable.from((async function* () {
      try {
        for (const part of first) yield track(part);
        for (let part; (part = await read()) !== undefined;) yield track(part);
        if ((size !== null && bytes !== Number(size)) || !hasEnd(tail)) throw incomplete();
        complete = true;
      } finally {
        if (!complete) cancel();
        signal.removeEventListener('abort', cancel);
      }
    })(), { objectMode: false });
    reply.raw.once('finish', () => {
      if (!complete || signal.aborted || !reply.raw.writableFinished || reply.raw.statusCode !== 200) return;
      try { discovery.recordZipDownload(repo.id); }
      catch { request.log.error({ repositoryId: repo.id }, 'Completed repository ZIP was not counted'); }
    });
    const name = encodeURIComponent(`${repo.name}-${commit.slice(0, 12)}.zip`).replace(/['()*!]/g, char => '%' + char.charCodeAt(0).toString(16));
    return reply.header('Cache-Control', 'no-store, private').header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', `attachment; filename="repository.zip"; filename*=UTF-8''${name}`)
      .type('application/zip').send(stream);
  });
}
