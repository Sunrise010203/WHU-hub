import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { BuildLog, CollaborationAnswer, CollaborationSource, PullRequest, Repository } from '../shared/contracts';
import { type AiConfig, requestAi } from './ai';
import { collaborationInstructions, fingerprint, prepareDiff, prepareLog, redact, validateTask } from './ai-collaboration';
import type { createAiBudget } from './ai-budget';
import { readBuildLog } from './build-log';
import type { Collaboration } from './collaboration';
import { requireSameRepoPull } from './collaboration';
import type { DemoAdapter } from './demo';
import { PortalError, validCommit, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import { buildProjectContext, withinDeadline } from './project-context';

export function aiCollaborationRoutes(app: FastifyInstance, adapter: DemoAdapter | GiteaAdapter, service: Collaboration, options: {
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  config: AiConfig | null; budget: ReturnType<typeof createAiBudget>; fetcher?: typeof fetch;
}) {
  const root = '/api/portal/v1/repos/:id/ai';
  const idFor = (request: FastifyRequest) => {
    const id = (request.params as { id: string }).id;
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new PortalError(400, 'INVALID_ID', '项目编号无效。');
    return Number(id);
  };
  const stale = () => new PortalError(409, 'AI_CONTEXT_CHANGED', '讨论、PR 或日志已变化，请刷新来源后重新分析。');
  async function logFor(identity: Identity, repo: Repository, run: number, job: number) {
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'ACTIONS_UNAVAILABLE', '演示模式没有真实 CI 日志。请手动提供日志；Gitea 需启用 Actions 并已有可读构建记录。');
    return readBuildLog(adapter, identity, repo, run, job);
  }
  app.get(`${root}/build-log`, async request => {
    const id = idFor(request), { identity, repo } = await options.access(request, id);
    const query = request.query as Record<string, string>;
    if (Object.keys(query).some(key => !['run', 'job'].includes(key)) || ![query.run, query.job].every(value => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)))) throw new PortalError(400, 'INVALID_LOG', '请输入有效的构建和任务编号。');
    const log = await logFor(identity, repo, Number(query.run), Number(query.job));
    await options.access(request, id); return log;
  });
  app.post(`${root}/log-preview`, { bodyLimit: 200 * 1024 }, async request => {
    await options.access(request, idFor(request));
    const value = request.body as Record<string, unknown>;
    if (!value || typeof value.log !== 'string' || Object.keys(value).some(key => key !== 'log')) throw new PortalError(400, 'INVALID_LOG', '请提供文本日志。');
    const { text, hash, totalLines, redactions } = prepareLog(value.log);
    return { source: 'manual', text, hash, totalLines, redactions } satisfies BuildLog;
  });
  app.post('/api/portal/v1/repos/:id/ai-collaboration', { bodyLimit: 200 * 1024 }, async request => {
    const id = idFor(request), { identity, repo } = await options.access(request, id);
    const input = validateTask(request.body);
    if (!options.config) throw new PortalError(503, 'AI_NOT_CONFIGURED', 'AI 助手尚未配置，请联系管理员设置模型服务。');
    const release = options.budget.acquire(identity.user.id);
    try {
      const warnings = ['AI 仅提供建议，未执行测试，也不会发布评论、批准、合并或修改代码。', '敏感信息脱敏为尽力检测，不能保证识别所有秘密。'];
      const sources: CollaborationSource[] = [];
      const context: Record<string, unknown> = { task: input.task, question: redact(input.question || '').text };
      const result: Omit<CollaborationAnswer, 'answer' | 'contextHash' | 'generatedAt'> = { task: input.task, sources, warnings };
      let checkVersion = async () => {};
      const signal = AbortSignal.timeout(30_000);
      const limited = (text: string, max: number) => {
        const clean = redact(text).text;
        if (Buffer.byteLength(clean) <= max) return clean;
        warnings.push('部分讨论正文因大小预算被截断。');
        let end = Math.min(clean.length, max); while (Buffer.byteLength(clean.slice(0, end)) > max) end = Math.floor(end * .9);
        return clean.slice(0, end);
      };
      if (input.task === 'issue-analysis' || input.task === 'pr-summary' || input.task === 'pr-review') {
        const kind = input.task === 'issue-analysis' ? 'issues' : 'pulls';
        const read = async () => ({ item: await service.detail(identity, repo, kind, input.number), comments: await service.comments(identity, repo, input.number, 1) });
        const initial = await withinDeadline(read(), signal), item = initial.item;
        if (input.task === 'issue-analysis') {
          if (item.updatedAt !== input.updatedAt) throw stale();
          result.issue = { number: item.number, updatedAt: item.updatedAt };
        } else {
          const pull = item as PullRequest;
          requireSameRepoPull(pull, id);
          if (pull.headSha !== input.head || pull.baseSha !== input.base) throw stale();
          result.pull = { number: pull.number, headSha: pull.headSha, baseSha: pull.baseSha };
          result.commitSha = validCommit(pull.headSha);
          const diff = prepareDiff((await withinDeadline(service.diff(identity, repo, input.number, input.head, input.base), signal)).text);
          context.diff = diff.chunks; warnings.push(...diff.warnings);
          sources.push(...diff.sources.map(source => ({ ...source, number: input.number, commitSha: pull.headSha })));
        }
        const version = fingerprint(initial);
        checkVersion = async () => { if (fingerprint(await withinDeadline(read(), signal)) !== version) throw stale(); };
        context.discussion = { number: item.number, title: limited(item.title, 1000), body: limited(item.body, 8 * 1024), state: item.state };
        sources.push({ kind: 'issue', number: item.number });
        let commentBytes = 0;
        context.comments = initial.comments.items.slice(0, 20).flatMap(comment => {
          const body = limited(comment.body, 2048), bytes = Buffer.byteLength(body);
          if (commentBytes + bytes > 8 * 1024) { warnings.push('评论正文超过 8 KiB，仅发送部分评论。'); return []; }
          commentBytes += bytes; sources.push({ kind: 'comment', number: comment.id }); return [{ id: comment.id, body }];
        });
        if (initial.comments.hasMore) warnings.push('仅读取前 20 条评论，未覆盖全部讨论。');
        if (!repo.empty) {
          const commit = result.commitSha || validCommit((await withinDeadline(adapter.tree(identity, id, repo.defaultBranch, ''), signal)).commitSha);
          result.commitSha = commit;
          const project = await buildProjectContext(await withinDeadline(adapter.snapshot(identity, id, commit), signal), commit, '', `${item.title}\n${item.body.slice(0, 4000)}\n${input.question || ''}`, signal);
          let bytes = 0;
          context.project = { commit, paths: project.paths, snippets: project.snippets.flatMap(source => {
            if (bytes + Buffer.byteLength(source.content) > 16 * 1024) { warnings.push('相关代码超过 16 KiB，仅发送部分检索片段。'); return []; }
            bytes += Buffer.byteLength(source.content);
            sources.push({ kind: 'code', path: source.path, startLine: source.startLine, endLine: source.endLine, commitSha: commit });
            return [{ ...source, content: redact(source.content).text.split('\n').map((line, i) => `${source.startLine + i}: ${line}`).join('\n') }];
          }), report: project.report };
          warnings.push(...project.report.reasons);
          if (!project.snippets.length) warnings.push('没有可用的安全代码片段，仅能分析讨论和差异。');
        } else warnings.push('空仓库没有代码上下文，仅能分析讨论。');
      } else if (input.task === 'build-diagnosis') {
        let log: BuildLog;
        if (input.source === 'gitea') {
          log = await withinDeadline(logFor(identity, repo, input.run, input.job), signal);
          if (log.hash !== input.logHash) throw stale();
          const version = fingerprint(log);
          checkVersion = async () => { if (fingerprint(await withinDeadline(logFor(identity, repo, input.run, input.job), signal)) !== version) throw stale(); };
          result.commitSha = log.commitSha;
        } else {
          const prepared = prepareLog(input.log);
          log = { source: 'manual', text: prepared.text, hash: prepared.hash, totalLines: prepared.totalLines, redactions: prepared.redactions };
          warnings.push('手动提供日志：未核验 CI 来源、构建状态及其与仓库提交的关联。');
        }
        const prepared = prepareLog(log.text), { text: _, ...metadata } = log;
        result.log = metadata; context.log = { ...metadata, lines: prepared.lines };
        if (prepared.limited) warnings.push('日志只发送错误附近、开头和末尾的有限片段（最多 400 行 / 32 KiB），保留原始行号。');
        for (const line of prepared.lines) sources.push({ kind: 'log', startLine: line.number, endLine: line.number, commitSha: log.commitSha });
      }
      result.warnings = [...new Set(warnings)]; context.warnings = result.warnings; context.sources = sources;
      if (Buffer.byteLength(JSON.stringify(context)) > 96 * 1024) throw new PortalError(413, 'AI_CONTEXT_TOO_LARGE', '分析上下文超过预算，请缩小讨论或日志后重试。');
      await checkVersion(); await options.access(request, id);
      const answer = await requestAi(options.config, collaborationInstructions, context, options.fetcher, 2000);
      await checkVersion(); await options.access(request, id);
      return { ...result, answer, contextHash: fingerprint(context), generatedAt: new Date().toISOString() } satisfies CollaborationAnswer;
    } finally { release(); }
  });
}
