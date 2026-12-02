import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PullRequest, Repository, Review } from '../shared/contracts';
import { pullDecisions } from '../shared/pull-decisions';
import { documentReviewBranch, MAX_OFFICE_EDIT_BYTES, type DocumentReviewRevisionContext } from '../shared/version-lifecycle';
import type { Collaboration } from './collaboration';
import { missing, PortalError, validCommit, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { appendGitChanges, gitAppendAvailable, type GitAppendConfig } from './git-append';
import { validateBinaryChange, webSnapshot, type WebChangeAudit } from './web-changes';

const endpoint = '/api/portal/v1/repos/:id/pulls/:number/document-revision';
const maxBody = Math.ceil(MAX_OFFICE_EDIT_BYTES / 3) * 4 + 8 * 1024;
const changed = () => new PortalError(409, 'DOCUMENT_REVIEW_CHANGED', '送审版本、目标分支或审核结论已变化。请保留本次修订并核对原审核。');
const unavailable = () => new PortalError(422, 'DOCUMENT_REVIEW_UNAVAILABLE', '这条审核当前无法在线追加 Office 修订。');

export function documentReviewRoutes(app: FastifyInstance, adapter: GiteaAdapter, collaboration: Collaboration, options: {
  config: GitAppendConfig;
  requireUser(request: FastifyRequest): Promise<Identity>;
  repoId(request: FastifyRequest): number;
  writeAccess(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  audit: WebChangeAudit;
}) {
  async function context(request: FastifyRequest, head: string, expectedBase?: string) {
    const repoId = options.repoId(request);
    const number = Number((request.params as { number: string }).number);
    if (!Number.isSafeInteger(number) || number < 1) throw new PortalError(400, 'INVALID_REVIEW', '审核编号无效。');
    const access = () => options.writeAccess(request, repoId);
    const { identity, repo } = await access();
    const actor = { id: identity.user.id, login: identity.user.login };
    if (!repo.permissions.write || repo.archived || repo.empty || repo.pullsEnabled === false) throw missing();
    async function readReview() {
      const now = await access();
      if (now.identity !== identity || identity.user.id !== actor.id || identity.user.login !== actor.login ||
          now.repo.ownerId !== repo.ownerId || now.repo.owner !== repo.owner || now.repo.name !== repo.name ||
          now.repo.defaultBranch !== repo.defaultBranch || !now.repo.permissions.write || now.repo.archived ||
          now.repo.empty || now.repo.pullsEnabled === false) throw missing();
      const pull = await collaboration.detail(identity, now.repo, 'pulls', number) as PullRequest;
      if (pull.number !== number || pull.baseRepoId !== repoId || pull.headRepoId !== repoId ||
          pull.author.id !== actor.id || pull.author.login !== actor.login ||
          pull.base !== now.repo.defaultBranch || pull.head.toLowerCase() === pull.base.toLowerCase() ||
          !documentReviewBranch(pull.head)) throw missing();
      if (pull.merged || pull.state !== 'open') throw changed();
      return pull;
    }
    const pull = await readReview();
    async function check() {
      const current = await readReview();
      if (current.head !== pull.head || current.headSha !== head ||
          current.baseSha !== pull.baseSha || expectedBase !== undefined && current.baseSha !== expectedBase) throw changed();
      const history: Review[] = [];
      for (let page = 1; page <= 10; page++) {
        const result = await collaboration.reviews(identity, repo, number, page);
        history.push(...result.items);
        if (!result.hasMore) {
          const decision = pullDecisions(history, head).rejected;
          if (!decision || decision.author.id === actor.id) throw changed();
          const latest = await readReview();
          if (latest.head !== pull.head || latest.headSha !== head || latest.baseSha !== pull.baseSha) throw changed();
          return;
        }
      }
      throw unavailable();
    }
    await check();
    const [base, candidate] = await Promise.all([
      webSnapshot(adapter, identity, repo, pull.baseSha, true),
      webSnapshot(adapter, identity, repo, head, true),
    ]);
    const paths = [...candidate.entries.values()].filter(entry => {
      const original = base.entries.get(entry.path);
      return /\.(docx|pptx)$/i.test(entry.path) && entry.type === 'blob' && entry.mode === '100644' &&
        original?.mode === '100644' && original.sha !== entry.sha &&
        typeof entry.size === 'number' && Number.isSafeInteger(entry.size) && entry.size > 0 && entry.size <= MAX_OFFICE_EDIT_BYTES;
    }).map(entry => entry.path).sort();
    if (!paths.length || paths.length > 8) throw unavailable();
    return { access, readReview, check, pull, identity, repo, number, paths };
  }

  app.get(endpoint, async (request): Promise<DocumentReviewRevisionContext> => {
    await options.requireUser(request);
    const query = request.query as Record<string, unknown>;
    if (Object.keys(query).some(key => key !== 'head')) throw new PortalError(400, 'INVALID_REVIEW', '请指定送审提交。');
    const headSha = validCommit(query.head);
    const { number, pull, paths, identity, repo, check } = await context(request, headSha);
    if (!await gitAppendAvailable(adapter, identity, repo, options.config))
      throw new PortalError(422, 'DOCUMENT_REVIEW_GIT_UNAVAILABLE', '当前代码服务未开放安全的 Git 追加。');
    await check();
    return { number, head: pull.head, headSha, baseSha: pull.baseSha, paths };
  });

  app.post(endpoint, { bodyLimit: maxBody, onRequest: async request => { await options.requireUser(request); } }, async (request, reply) => {
    const value = request.body as Record<string, unknown> | null;
    if (Object.keys(request.query as object).length || !value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).some(key => !['path', 'headSha', 'baseSha', 'contentBase64', 'confirm'].includes(key)))
      throw new PortalError(400, 'INVALID_REVIEW', '重新送审参数无效。');
    const headSha = validCommit(value.headSha), baseSha = validCommit(value.baseSha);
    const { access, pull, paths, check, readReview } = await context(request, headSha, baseSha);
    const input = validateBinaryChange({
      baseBranch: pull.base, baseSha, newBranch: pull.head, message: '修订文档并重新送审', confirm: value.confirm,
      files: [{ path: value.path, operation: 'update', contentBase64: value.contentBase64 }],
    });
    const file = input.files[0];
    if (file.operation !== 'update' || !paths.includes(file.path)) throw unavailable();
    const bytes = Buffer.from(file.contentBase64, 'base64');
    if (bytes.length > MAX_OFFICE_EDIT_BYTES || bytes.subarray(0, 4).toString('hex') !== '504b0304')
      throw new PortalError(422, 'INVALID_OFFICE_SOURCE', '请提交 8 MiB 内的 Word 或 PPT 文件。');
    const result = await appendGitChanges(adapter, { branch: pull.head, expectedSha: headSha,
      baseBranch: pull.base, baseSha, message: input.message, binary: true, files: input.files },
    access, check, options.config, options.audit);
    try {
      const latest = await readReview();
      if (latest.head !== pull.head || latest.headSha !== result.commitSha || latest.baseSha !== baseSha)
        throw changed();
    } catch {
      throw new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '修订可能已保存，请核对原审核与分支。');
    }
    return reply.code(201).send(result);
  });
}
