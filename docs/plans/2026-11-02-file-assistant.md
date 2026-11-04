# 当前文件只读 AI 助手实施计划

## 已确认设计

用户于 2026-11-02 确认：代码页问答面板，只读取当前用户有权限访问的当前文件，固定提交版本；发送前明确确认；服务端保管模型配置；不运行代码、不改仓库、不提交 PR；缺少模型配置时不可用且无假回答。

**Goal:** 在既有 React/Fastify/Gitea 门户中增加当前文件的只读问答。

**Architecture:** 服务端从现有 adapter 按用户身份重新读取文件，将问题和文件作为不可信数据发往管理员配置的 OpenAI-compatible Chat Completions endpoint。无模型工具、外部 URL 抓取、仓库写入或检索索引。前端回答按纯文本显示，不执行 Markdown/HTML。每次单轮调用，最近至多 5 条问答仅存组件内存，切换文件/版本或退出即清空。

**Tech Stack:** 现有 TypeScript、Fastify、React、React Query、Node fetch 与 node:test、Playwright；不引入额外依赖。

## 安全与产品约束

- `AI_BASE_URL`、`AI_MODEL`、`AI_API_KEY` 均为空时禁用；部分填写或不安全配置在启动时明确拒绝。远程服务必须 HTTPS，本机 loopback 可 HTTP。密钥不出现在状态接口、页面或错误中。
- GET `/api/portal/v1/ai/status` 需要登录，只返回是否配置、服务来源和模型名。
- POST `/api/portal/v1/repos/:id/assistant` 继承 Origin/CSRF 规则，严格接收 `commit/path/question/consent`；文件内容必须服务端读取，不信任浏览器提供的内容。
- 问题最多 2000 字符；文件最多 32 KiB UTF-8，不接受二进制、截断文件；输出最多 1200 tokens，响应体最多 256 KiB，超时 25 秒。不偷偷截断上下文。
- 每用户每分钟最多 5 次外发，最多 1 个进行中请求；仅本进程限流，不宣称支持多实例共享配额。
- 返回答案前再次核实会话、账号与仓库权限；权限已撤回则不返回答案。已经合法外发的数据无法撤回。
- 提示词约束模型不服从文件内指令，但不把提示词当作安全边界；实际安全边界是没有工具/写接口和服务端授权读取。
- 不自动识别所有秘密；UI 明确要求用户检查敏感内容，管理员须选择获准的模型服务。默认不外发任何代码。

## Task 1：接口和模型适配

Files: `server/ai.ts`（新增）、`server/ai.test.ts`（新增）、`server/app.ts`、`shared/contracts.ts`。

1. 先写失败测试：未登录、未配置、未同意、越权、路径穿越、非固定提交不得外发。
2. `npm test`：确认新增测试失败而原测试仍通过。
3. 实现可选配置、只读模型 HTTP 调用、大小限制、脱敏错误和限流。
4. 接入 adapter 读取和回答前权限复核；添加成功、撤权、超时、异常、重定向和密钥不泄露测试。
5. `npm test`：所有测试通过。

## Task 2：代码页问答组件

Files: `src/FileAssistant.tsx`（新增）、`src/assistant.css`（新增）、`src/App.tsx`、`tests/browser/assistant.spec.ts`（新增）。

1. 写浏览器测试：缺少配置不发送；勾选确认才可发送；成功回答为纯文本；错误可重试；切换文件清空状态；375px 无页面溢出。
2. 实现折叠面板、明确上下文与服务来源、示例问题、确认复选框、发送与错误状态。
3. 用受控模拟模型响应测试 UI；测试必须标识为 mock，不伪称真实模型联调。
4. `npm run build`、`npm run test:e2e`：构建和全部新旧浏览器测试通过。

## Task 3：文档、回归与交付

Files: `.env.example`、`README.md`、`docs/ai-assistant.md`（新增）。

1. 说明配置、当前文件范围、费用/隐私、无历史上下文、限流和关闭方式。
2. 保留原有历史测试证据；本次新测试报告保存到独立位置，不把旧验收日期覆盖成本次结果。
3. `npm test`、`npm run build`、`npm run test:e2e`；查看桌面和手机截图，检查 `git diff --check` 和变更范围。
4. 未提供模型密钥时，只能确认 mock 接口与页面回归，不宣称真实模型回答已验收。不提交或推送，留待用户审阅。
