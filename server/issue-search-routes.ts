import { commentSearchQuery, searchComments } from './comment-search';
import { codeSearchQuery, searchCode } from './code-search';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { closeSync, mkdirSync, openSync, statSync } from 'node:fs';
import path from 'node:path';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { metadataFlag, type MetadataAccess } from './issue-metadata';
import { issueSearchQuery, searchInvalid, searchIssues, searchPulls } from './issue-search';
import { privateDatabasePath } from './project-scheduling-config-path';
import { CodeIndexWorker } from './code-snapshot-index-worker';

export async function issueSearchRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; staticRoots: string[]; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess> }) {
  const codeEnabled = metadataFlag(options.env, 'WEB_CODE_SEARCH_ENABLED');
  const nativeCandidates = metadataFlag(options.env, 'WEB_FIXED_CODE_CANDIDATES_ENABLED');
  if (nativeCandidates && !codeEnabled) throw Error('WEB_FIXED_CODE_CANDIDATES_ENABLED requires WEB_CODE_SEARCH_ENABLED=true');
  const useIndex = metadataFlag(options.env, 'WEB_CODE_SEARCH_INDEX_ENABLED');
  if (useIndex && !nativeCandidates) throw Error('WEB_CODE_SEARCH_INDEX_ENABLED requires WEB_FIXED_CODE_CANDIDATES_ENABLED=true');
  let index: CodeIndexWorker | undefined;
  if (useIndex && adapter instanceof GiteaAdapter) {
    // An independent index worker may open or close a regular sidecar during a search.
    const resolve = () => privateDatabasePath(options.env, options.staticRoots, 'CODE_SEARCH_INDEX_DB_PATH', ['-journal', '-wal', '-shm'], true);
    const file = resolve();
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    try { closeSync(openSync(file, 'wx', 0o600)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    const initial = statSync(file, { bigint: true });
    const verifyFile = () => {
      const current = statSync(file, { bigint: true });
      if (resolve() !== file || !current.isFile() || current.nlink !== 1n || current.dev !== initial.dev || current.ino !== initial.ino ||
          (process.platform !== 'win32' && (current.mode & 0o077n) !== 0n)) {
        throw new PortalError(503, 'CODE_INDEX_STORAGE_CHANGED', '代码索引的私有存储路径或文件身份有变化。');
      }
    };
    verifyFile();
    index = new CodeIndexWorker(file, adapter.config.giteaUrl, verifyFile);
    try { await index.ready; }
    catch (error) { await index.close(); throw error; }
    app.addHook('onClose', async () => index?.close());
  }
  app.get('/api/portal/v1/search/code', async r => {
    await options.current(r);
    if (!codeEnabled) throw new PortalError(503, 'CODE_SEARCH_DISABLED', '当前环境未开放固定提交代码检索。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_CODE_SEARCH', '演示环境不模拟真实跨仓代码检索。');
    const query = codeSearchQuery(r.query);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw searchInvalid();
    return searchCode(adapter, query, () => options.current(r), id => options.access(r, id), nativeCandidates, index);
  });
  const commentsEnabled = metadataFlag(options.env, 'WEB_COMMENT_SEARCH_ENABLED');
  app.get('/api/portal/v1/search/comments', async r => {
    await options.current(r);
    if (!commentsEnabled) throw new PortalError(503, 'COMMENT_SEARCH_DISABLED', '当前环境未开放评论检索。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_COMMENT_SEARCH', '演示环境不模拟真实跨仓评论检索。');
    const query = commentSearchQuery(r.query);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw searchInvalid();
    return searchComments(adapter, query, () => options.current(r), id => options.access(r, id));
  });
  const enabled = metadataFlag(options.env, 'WEB_ISSUE_SEARCH_ENABLED'), pullsEnabled = metadataFlag(options.env, 'WEB_PULL_SEARCH_ENABLED');
  const filtersEnabled = metadataFlag(options.env, 'WEB_DISCUSSION_SEARCH_FILTERS_ENABLED');
  if (filtersEnabled && !enabled && !pullsEnabled) throw Error('WEB_DISCUSSION_SEARCH_FILTERS_ENABLED requires WEB_ISSUE_SEARCH_ENABLED=true or WEB_PULL_SEARCH_ENABLED=true');
  for (const pulls of [false, true]) app.get('/api/portal/v1/search/' + (pulls ? 'pulls' : 'issues'), async r => {
    await options.current(r);
    if (!(pulls ? pullsEnabled : enabled)) throw new PortalError(503, pulls ? 'PULL_SEARCH_DISABLED' : 'ISSUE_SEARCH_DISABLED', '当前环境未开放此跨仓搜索。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, pulls ? 'UNSUPPORTED_PULL_SEARCH' : 'UNSUPPORTED_ISSUE_SEARCH', '演示环境不模拟真实跨仓讨论搜索。');
    const query = issueSearchQuery(r.query, filtersEnabled);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw searchInvalid();
    return (pulls ? searchPulls : searchIssues)(adapter, query, () => options.current(r), id => options.access(r, id));
  });
}
