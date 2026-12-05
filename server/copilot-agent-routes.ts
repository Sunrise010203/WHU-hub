import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute, relative, resolve } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { CopilotAgentStatus, CopilotMessage, CopilotSessionState, CopilotStep } from '../shared/copilot-agent';
import type { Repository } from '../shared/contracts';
import type { VerificationProfile } from '../ops/agent-verifier';
import type { AiConfig } from './ai';
import type { Collaboration } from './collaboration';
import { redact } from './ai-collaboration';
import type { VerifierConfig } from './coding-agent';
import { copilotSafeText, runCopilotTurn } from './copilot-agent';
import { CopilotAgentStore, publicSession, type StoredCopilotSession } from './copilot-agent-store';
import { type Identity, PortalError, validCommit, validRef } from './domain';
import { GiteaAdapter } from './gitea';
import type { DemoAdapter } from './demo';

export interface CopilotAgentConfig {
  dbPath: string;
  key: Buffer;
  verifier: VerifierConfig | null;
  profiles: VerificationProfile[];
}

const VALID_PROFILES: VerificationProfile[] = ['node-test', 'python-test', 'cpp-build'];

export function loadCopilotAgentConfig(env: NodeJS.ProcessEnv, staticRoot?: string | false): CopilotAgentConfig | null {
  if (env.WEB_COPILOT_AGENT_ENABLED !== 'true') {
    if (env.WEB_COPILOT_AGENT_ENABLED && env.WEB_COPILOT_AGENT_ENABLED !== 'false') {
      throw new Error('WEB_COPILOT_AGENT_ENABLED must be true or false');
    }
    return null;
  }
  const dbPath = env.COPILOT_AGENT_DB_PATH || '';
  const keyHex = env.COPILOT_AGENT_ENCRYPTION_KEY || '';
  if (!dbPath || !isAbsolute(dbPath) || !/^[a-f0-9]{64}$/i.test(keyHex)) {
    throw new Error('Copilot Agent requires absolute COPILOT_AGENT_DB_PATH and 64 hex COPILOT_AGENT_ENCRYPTION_KEY');
  }
  const resolved = resolve(dbPath);
  for (const dir of ['dist', 'public', ...(staticRoot ? [staticRoot] : [])]) {
    const rel = relative(resolve(dir), resolved);
    if (!rel || !rel.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) && rel !== '..' && !isAbsolute(rel)) {
      throw new Error('Copilot Agent database must not be under a static directory');
    }
  }
  for (const other of [env.SECURITY_DB_PATH, env.CAMPUS_DB_PATH, env.AGENT_DB_PATH, env.CLOUD_AGENT_DB_PATH]) {
    if (other && resolve(other) === resolved) {
      throw new Error('Copilot Agent requires a dedicated database file');
    }
  }
  let verifier: VerifierConfig | null = null;
  if (env.AGENT_VERIFIER_URL || env.AGENT_VERIFIER_TOKEN) {
    const url = new URL(env.AGENT_VERIFIER_URL || '');
    const token = env.AGENT_VERIFIER_TOKEN || '';
    if (
      url.protocol !== 'https:' || url.username || url.password || url.hash || url.search ||
      token.length < 32 || /[\x00-\x20\x7f]/.test(token) ||
      [env.GITEA_CLIENT_SECRET, env.AI_API_KEY, env.AUTOMATION_TOKEN, env.METRICS_TOKEN].includes(token)
    ) {
      throw new Error('Copilot Agent verifier requires HTTPS URL and a separate 32+ character token');
    }
    verifier = { url: url.href, token };
  }
  const rawProfiles = (env.AGENT_VERIFIER_PROFILES || 'node-test').split(',').map(s => s.trim()).filter(Boolean);
  const profiles = rawProfiles.filter((p): p is VerificationProfile => (VALID_PROFILES as string[]).includes(p));
  if (!profiles.length) profiles.push('node-test');
  return { dbPath, key: Buffer.from(keyHex, 'hex'), verifier, profiles };
}

export function copilotAgentRoutes(
  app: FastifyInstance,
  adapter: DemoAdapter | GiteaAdapter,
  collaboration: Collaboration,
  options: {
    env: NodeJS.ProcessEnv;
    staticRoot?: string | false;
    ai: AiConfig | null;
    aiFetch?: typeof fetch;
    verifierFetch?: typeof fetch;
    requireUser(request: FastifyRequest): Promise<Identity>;
    access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
    audit(repo: number, event: string, actor: string, sha: string, task: string): void;
  },
): { enabled: boolean } {
  const config = loadCopilotAgentConfig(options.env, options.staticRoot);
  if (!config) return { enabled: false };
  const store = new CopilotAgentStore(config.dbPath, config.key);
  const cancelled = new Set<string>();
  const userState = new Map<number, { activeId: string | null; windowStart: number; count: number }>();

  const acquireTurn = (userId: number, sessionId: string) => {
    const now = Date.now();
    let entry = userState.get(userId);
    if (!entry || now - entry.windowStart >= 3_600_000) {
      entry = { activeId: entry?.activeId || null, windowStart: now, count: 0 };
      userState.set(userId, entry);
    }
    if (entry.activeId) {
      throw new PortalError(429, 'COPILOT_BUSY', '你已有一个 Coding Agent 任务正在运行，请等待完成或取消后再启动新任务。');
    }
    if (entry.count >= 20) {
      throw new PortalError(429, 'COPILOT_RATE_LIMIT', '每小时最多启动 20 轮在线 Coding Agent 任务，请稍后再试。');
    }
    entry.activeId = sessionId;
    entry.count++;
    return () => {
      if (entry && entry.activeId === sessionId) entry.activeId = null;
    };
  };

  const writable = async (request: FastifyRequest, id: number) => {
    const access = await options.access(request, id);
    if (!access.repo.permissions.write || access.repo.archived) {
      throw new PortalError(403, 'WRITE_REQUIRED', 'Coding Agent 需要可写且未归档的项目权限。');
    }
    return access;
  };

  const repoIdParam = (request: FastifyRequest) => {
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
      throw new PortalError(400, 'COPILOT_INVALID_REPO', '项目编号无效。');
    }
    return Number(id);
  };

  const sessionParam = (request: FastifyRequest) => {
    const id = repoIdParam(request);
    const { session } = request.params as { session: string };
    if (!/^[a-f0-9-]{36}$/.test(session)) {
      throw new PortalError(400, 'COPILOT_INVALID_SESSION', '会话编号无效。');
    }
    return { id, sessionId: session };
  };

  const launchWorker = (
    session: StoredCopilotSession,
    snapshot: Awaited<ReturnType<typeof adapter.snapshot>>,
    instruction: string,
    release: () => void,
  ) => {
    const audit = (event: string) => options.audit(session.repoId, `copilot.${event}`, String(session.userId), session.baseSha, session.id);
    const onProgress = (step: CopilotStep, state: CopilotSessionState) => {
      if (cancelled.has(session.id)) return;
      session.steps = [...session.steps, step];
      session.state = state;
      session.updatedAt = new Date().toISOString();
      store.save(session);
    };

    void runCopilotTurn({
      ai: options.ai!,
      aiFetch: options.aiFetch,
      verifier: config.verifier,
      verifierProfiles: config.profiles,
      verifierFetch: options.verifierFetch,
      snapshot,
      baseSha: session.baseSha,
      instruction,
      history: session.messages,
      issueContext: session.issueContext,
      baseFiles: session.baseFiles,
      edits: session.edits,
      isCancelled: () => cancelled.has(session.id),
      onProgress,
    })
      .then(result => {
        if (cancelled.has(session.id)) return;
        session.summary = result.summary;
        session.changes = result.changes;
        session.fileCount = result.changes.length;
        session.digest = result.digest;
        session.verification = result.verification;
        session.state = 'ready';
        session.error = undefined;
        session.messages = [...session.messages, { role: 'assistant', text: result.summary, at: new Date().toISOString() }];
        session.updatedAt = new Date().toISOString();
        store.save(session);
        audit('ready');
      })
      .catch(err => {
        const message = err instanceof Error ? err.message : 'Coding Agent 执行失败，请重试。';
        session.state = cancelled.has(session.id) ? 'cancelled' : 'failed';
        session.error = message;
        session.steps = [
          ...session.steps,
          { id: randomUUID().slice(0, 12), kind: 'error', title: cancelled.has(session.id) ? '任务已取消' : '任务未完成', detail: message, at: new Date().toISOString() },
        ];
        session.updatedAt = new Date().toISOString();
        store.save(session);
        audit(session.state);
      })
      .finally(() => {
        cancelled.delete(session.id);
        release();
      });
  };

  app.get('/api/portal/v1/copilot-agent/status', async (request): Promise<CopilotAgentStatus> => {
    await options.requireUser(request);
    return {
      enabled: !!options.ai,
      ...(options.ai ? { modelOrigin: new URL(options.ai.baseUrl).origin } : {}),
      verifier: !!config.verifier,
      ...(config.verifier ? { verifierOrigin: new URL(config.verifier.url).origin } : {}),
      profiles: config.verifier ? config.profiles : [],
    };
  });

  app.get('/api/portal/v1/repos/:id/copilot-agent/sessions', async request => {
    const id = repoIdParam(request);
    const { identity } = await writable(request, id);
    return { items: store.list(id, identity.user.id) };
  });

  app.post('/api/portal/v1/repos/:id/copilot-agent/sessions', { bodyLimit: 16 * 1024 }, async (request, reply) => {
    if (!options.ai) throw new PortalError(503, 'AI_NOT_CONFIGURED', '在线模型服务尚未配置，暂不可发起任务。');
    const id = repoIdParam(request);
    const { identity, repo } = await writable(request, id);
    if (repo.empty) throw new PortalError(422, 'COPILOT_EMPTY_REPO', '项目尚无提交记录，请先初始化代码后再使用在线 Coding Agent。');
    const body = (request.body || {}) as Record<string, unknown>;
    const instruction = typeof body.instruction === 'string' ? body.instruction.trim() : '';
    if (!instruction || instruction.length > 2000 || !copilotSafeText(instruction)) {
      throw new PortalError(400, 'COPILOT_INVALID_INSTRUCTION', '请输入不超过 2000 字的任务说明，且不要包含密码或私钥。');
    }
    const base = typeof body.base === 'string' && body.base.trim() ? validRef(body.base.trim()) : repo.defaultBranch;
    if (/^[a-f0-9]{40}$/i.test(base)) {
      throw new PortalError(400, 'COPILOT_BRANCH_REQUIRED', '目标分支必须填写分支名称，不能填写提交哈希。');
    }
    const baseSha = validCommit((await adapter.tree(identity, id, base, '')).commitSha);
    const snapshot = await adapter.snapshot(identity, id, baseSha);

    let issueNumber: number | undefined;
    let issueContext: StoredCopilotSession['issueContext'];
    if (body.issue !== undefined && body.issue !== null && body.issue !== '') {
      const parsed = Number(body.issue);
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new PortalError(400, 'COPILOT_INVALID_ISSUE', '关联 Issue 编号无效。');
      }
      const detail = await collaboration.detail(identity, repo, 'issues', parsed);
      issueNumber = detail.number;
      issueContext = {
        number: detail.number,
        title: redact(detail.title.slice(0, 200)).text,
        body: redact(detail.body.slice(0, 6000)).text,
      };
    }

    const sessionId = randomUUID();
    const release = acquireTurn(identity.user.id, sessionId);
    const now = new Date().toISOString();
    const initialMsg: CopilotMessage = { role: 'user', text: instruction, at: now };
    const session: StoredCopilotSession = {
      id: sessionId,
      repoId: id,
      userId: identity.user.id,
      base,
      baseSha,
      branch: `agent/copilot-${sessionId.slice(0, 8)}`,
      instruction,
      ...(issueNumber !== undefined ? { issueNumber } : {}),
      ...(issueContext ? { issueContext } : {}),
      state: 'queued',
      fileCount: 0,
      digest: '',
      summary: '',
      messages: [initialMsg],
      steps: [{ id: randomUUID().slice(0, 12), kind: 'plan', title: '任务已入队，准备启动', at: now }],
      changes: [],
      baseFiles: Object.create(null),
      edits: Object.create(null),
      createdAt: now,
      updatedAt: now,
    };

    try {
      store.prune(1000);
      store.save(session);
      options.audit(id, 'copilot.queued', String(identity.user.id), baseSha, sessionId);
      launchWorker(session, snapshot, instruction, release);
    } catch (err) {
      release();
      throw err;
    }

    return reply.code(202).send(publicSession(session));
  });

  app.get('/api/portal/v1/repos/:id/copilot-agent/sessions/:session', async request => {
    const { id, sessionId } = sessionParam(request);
    const { identity } = await writable(request, id);
    return publicSession(store.get(sessionId, id, identity.user.id));
  });

  app.post('/api/portal/v1/repos/:id/copilot-agent/sessions/:session/followup', { bodyLimit: 16 * 1024 }, async (request, reply) => {
    if (!options.ai) throw new PortalError(503, 'AI_NOT_CONFIGURED', '在线模型服务尚未配置。');
    const { id, sessionId } = sessionParam(request);
    const { identity } = await writable(request, id);
    const session = store.get(sessionId, id, identity.user.id);
    if (!['ready', 'failed'].includes(session.state)) {
      throw new PortalError(409, 'COPILOT_INVALID_STATE', '当前会话状态不可继续追问修改。');
    }
    const body = (request.body || {}) as Record<string, unknown>;
    const instruction = typeof body.instruction === 'string' ? body.instruction.trim() : '';
    if (!instruction || instruction.length > 2000 || !copilotSafeText(instruction)) {
      throw new PortalError(400, 'COPILOT_INVALID_INSTRUCTION', '请输入不超过 2000 字的追问说明，且不要包含密码或私钥。');
    }
    const snapshot = await adapter.snapshot(identity, id, session.baseSha);
    const release = acquireTurn(identity.user.id, sessionId);
    const now = new Date().toISOString();
    session.messages = [...session.messages, { role: 'user', text: instruction, at: now }];
    session.state = 'running';
    session.error = undefined;
    session.steps = [...session.steps, { id: randomUUID().slice(0, 12), kind: 'plan', title: '开始处理追问修改', detail: instruction.slice(0, 80), at: now }];
    session.updatedAt = now;

    try {
      store.save(session);
      options.audit(id, 'copilot.followup', String(identity.user.id), session.baseSha, sessionId);
      launchWorker(session, snapshot, instruction, release);
    } catch (err) {
      release();
      throw err;
    }

    return reply.code(202).send(publicSession(session));
  });

  app.post('/api/portal/v1/repos/:id/copilot-agent/sessions/:session/cancel', { bodyLimit: 1024 }, async request => {
    const { id, sessionId } = sessionParam(request);
    const { identity } = await writable(request, id);
    const session = store.get(sessionId, id, identity.user.id);
    if (['queued', 'running', 'verifying'].includes(session.state)) {
      cancelled.add(sessionId);
      session.state = 'cancelled';
      session.error = '已由用户取消。';
      session.updatedAt = new Date().toISOString();
      store.save(session);
      const user = userState.get(identity.user.id);
      if (user?.activeId === sessionId) user.activeId = null;
    }
    return publicSession(session);
  });

  app.post('/api/portal/v1/repos/:id/copilot-agent/sessions/:session/publish', { bodyLimit: 4096 }, async request => {
    const { id, sessionId } = sessionParam(request);
    const { identity, repo } = await writable(request, id);
    if (!(adapter instanceof GiteaAdapter)) {
      throw new PortalError(422, 'COPILOT_DEMO_NO_PUBLISH', '示例环境不会创建真实 Git 分支或 PR。');
    }
    if (repo.pullsEnabled === false) {
      throw new PortalError(422, 'COPILOT_PULLS_DISABLED', '当前项目已关闭 PR 审核功能。');
    }
    const session = store.get(sessionId, id, identity.user.id);
    const body = (request.body || {}) as Record<string, unknown>;
    if (session.state !== 'ready' || !session.changes.length || body.digest !== session.digest) {
      throw new PortalError(409, 'COPILOT_NOT_READY', '提案尚未就绪、没有实际改动或版本号已变化，请先核对后重试。');
    }
    const currentBaseSha = validCommit((await adapter.tree(identity, id, session.base, '')).commitSha);
    if (currentBaseSha !== session.baseSha) {
      throw new PortalError(409, 'COPILOT_BASE_CHANGED', `目标分支 ${session.base} 已有新提交，请重新发起任务以避免覆盖他人修改。`);
    }

    const customTitle = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 180) : '';
    const prTitle = customTitle || `[Copilot] ${session.instruction.slice(0, 140)}`;
    session.state = 'publishing';
    session.updatedAt = new Date().toISOString();
    store.save(session);
    options.audit(id, 'copilot.publishing', String(identity.user.id), session.baseSha, sessionId);

    const rootPath = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
    try {
      await adapter.request(`${rootPath}/branches`, identity, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_branch_name: session.branch, old_ref_name: session.baseSha }),
      });

      const { data } = await adapter.request<{ commit: { sha: string } }>(`${rootPath}/contents`, identity, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branch: session.branch,
          force_push: false,
          message: `${prTitle}\n\nCopilot-Session: ${session.id}\nProposal-SHA256: ${session.digest}`,
          files: session.changes.map(change => ({
            path: change.path,
            operation: change.before === null ? 'create' : change.after === null ? 'delete' : 'update',
            ...(change.before === null ? {} : { sha: createHash('sha1').update(`blob ${Buffer.byteLength(change.before)}\0`).update(change.before).digest('hex') }),
            ...(change.after === null ? {} : { content: Buffer.from(change.after).toString('base64') }),
          })),
        }),
      });

      const publishedSha = validCommit(data.commit?.sha);
      const { data: commit } = await adapter.request<{ parents: Array<{ sha: string }> }>(`${rootPath}/git/commits/${publishedSha}`, identity);
      const { data: head } = await adapter.request<{ commit: { id: string } }>(`${rootPath}/branches/${encodeURIComponent(session.branch)}`, identity);
      if (commit.parents?.length !== 1 || commit.parents[0].sha !== session.baseSha || head.commit?.id !== publishedSha) {
        throw new Error('Task branch changed during publication');
      }

      const verifyNote = session.verification
        ? `${session.verification.message}${session.verification.output ? `\n\n\`\`\`\n${session.verification.output}\n\`\`\`` : ''}`
        : '未连接独立沙箱，由作者审阅 Diff 后提交。';

      const pr = await collaboration.open(identity, repo, 'pulls', {
        title: prTitle,
        body: `由网页版 Coding Agent 生成的修改提案（会话 \`${session.id}\`）。${session.issueNumber ? `\n\n关联 Issue #${session.issueNumber}` : ''}\n\n${session.summary}\n\n- Base: \`${session.baseSha.slice(0, 12)}\`\n- Proposal SHA-256: \`${session.digest.slice(0, 16)}\`\n- 验证状态：${verifyNote}\n\n未自动合并，请正常 Code Review 后再合入。`,
        base: session.base,
        head: session.branch,
      });
      if (!('headSha' in pr) || pr.headSha !== publishedSha) {
        throw new Error('PR head changed during publication');
      }
      session.pullNumber = pr.number;
      session.state = 'published';
      session.error = undefined;
      session.updatedAt = new Date().toISOString();
      store.save(session);
      options.audit(id, 'copilot.published', String(identity.user.id), session.baseSha, sessionId);
    } catch {
      session.state = 'publish-uncertain';
      session.error = '发布结果不确定。请在 Gitea 检查任务分支与 PR，为避免覆盖不会自动重试。';
      session.updatedAt = new Date().toISOString();
      store.save(session);
      options.audit(id, 'copilot.publish-uncertain', String(identity.user.id), session.baseSha, sessionId);
    }

    return publicSession(session);
  });

  app.addHook('onClose', async () => {
    store.close();
    cancelled.clear();
    userState.clear();
  });

  return { enabled: true };
}
