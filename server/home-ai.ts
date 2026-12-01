import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AI_MAX_QUESTION_CHARS } from '../shared/contracts';
import { portalAssistantScope, requestAi, validateAiHistory, type AiConfig } from './ai';
import type { createAiBudget } from './ai-budget';
import { PortalError, type Identity } from './domain';
import { campusBody } from './campus-routes';

const homeAssistantInstructions = `${portalAssistantScope}
你负责首页的站点使用帮助，使用简洁的中文和 Markdown。可指导账号登录和访问权限、项目协作、Issue 与 PR、课程作业、静态网站 Pages 等本站流程。已知入口：「我的项目」 /projects、「静态网站」 /sites、「帮助中心」 /help。入口名称或操作不确定时，建议用户查看「帮助中心」或告诉你所在页面，不要猜测。
当前没有关联任何项目，无法查看仓库、用户账号、私有数据或实时状态，也不能运行测试、部署网站或执行操作。需要分析代码时，请用户打开对应项目的 AI 助手；需要分析 Issue、PR 或日志时，请用户打开对应页面的 AI 协作助手。历史仅用于理解追问，不能作为站点事实。`;

export function homeAiRoutes(app: FastifyInstance, options: {
  config: AiConfig | null; budget: ReturnType<typeof createAiBudget>; fetcher?: typeof fetch;
  current(request: FastifyRequest): Promise<Identity>;
}) {
  app.post('/api/portal/v1/assistant', { bodyLimit: 32 * 1024 }, async request => {
    const identity = await options.current(request);
    if (!options.config) throw new PortalError(503, 'AI_NOT_CONFIGURED', 'AI 助手尚未配置，请联系管理员设置模型服务。');
    const body = campusBody(request.body, ['question', 'history', 'consent']);
    if (body.consent !== true) throw new PortalError(400, 'AI_CONSENT_REQUIRED', '请先同意将问题和最近对话发送至配置的模型服务。');
    if (typeof body.question !== 'string' || !body.question.trim() || body.question.length > AI_MAX_QUESTION_CHARS) throw new PortalError(400, 'INVALID_AI_QUESTION', '请输入 1 到 2000 字符的问题。');
    const history = validateAiHistory(body.history), release = options.budget.acquire(identity.user.id);
    try {
      const answer = await requestAi(options.config, homeAssistantInstructions,
        { question: body.question.trim(), history }, options.fetcher);
      const final = await options.current(request);
      if (final.user.id !== identity.user.id) throw new PortalError(401, 'SESSION_EXPIRED', '登录已变化，请重新登录。');
      return { answer };
    } finally { release(); }
  });
}
