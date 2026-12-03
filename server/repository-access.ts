import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { RepositoryAccess } from '../shared/contracts';
import { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { missing, PortalError, validCommit, validPath, type Identity } from './domain';
import { countedZip, repositoryZipRoutes } from './repository-zip';
import type { PublicationDiscovery } from './publication-review-store';

const invalid = () => new PortalError(502, 'INVALID_REPOSITORY_ACCESS', '代码服务返回的项目地址或版本无效，请刷新后重试。');
export function repositoryAccessRoutes(app: FastifyInstance, adapter: DemoAdapter | GiteaAdapter, requireUser: (request: FastifyRequest) => Promise<Identity>, discovery?: PublicationDiscovery) {
  async function access(request: FastifyRequest) {
    const identity = await requireUser(request), id = (request.params as { id: string }).id;
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw missing();
    const repo = await adapter.repo(identity, Number(id)), query = request.query as Record<string, string>;
    const commit = validCommit(query.commit);
    return { identity, repo, commit, query };
  }
  app.get('/api/portal/v1/repos/:id/access', async (request): Promise<RepositoryAccess> => {
    const { identity, repo, commit } = await access(request);
    if (!(adapter instanceof GiteaAdapter)) return { available: false, commitSha: commit, reason: '样例项目没有真实 Git 地址或整库压缩包。' };
    const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
    const { data: version } = await adapter.request<{ sha: string }>(`${root}/git/commits/${commit}`, identity);
    if (version.sha !== commit) throw invalid();
    const { data } = await adapter.request<{ id: number; clone_url: string; ssh_url?: string }>(root, identity);
    const native = `${adapter.config.giteaUrl}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
    let clone: URL; try { clone = new URL(data.clone_url); } catch { throw invalid(); }
    if (data.id !== repo.id || clone.href !== `${native}.git` || clone.username || clone.password || clone.search || clone.hash) throw invalid();
    let sshUrl: string | undefined;
    if (typeof data.ssh_url === 'string' && !/[\s\x00-\x1f]/.test(data.ssh_url)) {
      try {
        const ssh = data.ssh_url.startsWith('ssh://') ? new URL(data.ssh_url) : new URL(`ssh://${data.ssh_url.replace(':', '/')}`);
        if (ssh.protocol === 'ssh:' && ssh.hostname === new URL(native).hostname && !ssh.password && !ssh.search && !ssh.hash && ssh.pathname === `/${repo.owner}/${repo.name}.git`) sshUrl = data.ssh_url;
      } catch { /* Unsupported SSH formats are omitted rather than invented. */ }
    }
    await requireUser(request); const fresh = await adapter.repo(identity, repo.id);
    const archiveUrl = discovery && countedZip(discovery, fresh, commit)
      ? `/api/portal/v1/repos/${repo.id}/zip?commit=${commit}` : `${native}/archive/${commit}.zip`;
    return { available: true, commitSha: commit, httpUrl: clone.href, ...(sshUrl ? { sshUrl } : {}), archiveUrl, nativeLoginRequired: fresh.visibility === 'private' };
  });
  if (adapter instanceof GiteaAdapter && discovery) repositoryZipRoutes(app, adapter, access, discovery);
  app.get('/api/portal/v1/repos/:id/image', async (request, reply) => {
    const { identity, repo, commit, query } = await access(request), path = validPath(query.path, false);
    const extension = path.split('.').at(-1)?.toLowerCase();
    if (!['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(extension || '')) throw new PortalError(422, 'IMAGE_UNSUPPORTED', '仅预览 PNG、JPEG、GIF 或 WebP 项目图片。');
    let bytes: Buffer;
    if (adapter instanceof DemoAdapter) bytes = await adapter.download(identity, repo.id, commit, path);
    else {
      const { data } = await adapter.request<{ type: string; size: number; encoding: string; content: string }>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${commit}`, identity);
      if (data.type !== 'file' || data.encoding !== 'base64' || typeof data.content !== 'string') throw invalid();
      if (!Number.isSafeInteger(data.size) || data.size < 0 || data.size > 1024 * 1024) throw new PortalError(413, 'IMAGE_TOO_LARGE', '项目图片超过 1 MiB 预览上限。');
      bytes = Buffer.from(data.content, 'base64'); if (bytes.length !== data.size) throw invalid();
    }
    if (bytes.length > 1024 * 1024) throw new PortalError(413, 'IMAGE_TOO_LARGE', '项目图片超过 1 MiB 预览上限。');
    const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const gif = ['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString('ascii'));
    const webp = bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
    const mime = png && extension === 'png' ? 'image/png' : jpeg && ['jpg','jpeg'].includes(extension!) ? 'image/jpeg' : gif && extension === 'gif' ? 'image/gif' : webp && extension === 'webp' ? 'image/webp' : '';
    if (!mime) throw new PortalError(422, 'IMAGE_UNSUPPORTED', '图片格式与内容不一致。');
    await requireUser(request); await adapter.repo(identity, repo.id);
    return reply.header('Cache-Control', 'no-store, private').header('X-Content-Type-Options', 'nosniff').type(mime).send(bytes);
  });
}
