# Project-level read-only assistant implementation plan

**Goal:** 将单文件问答升级为当前项目、固定提交版本的跨文件问答，保留按需右侧面板。

**Architecture:** 继续复用 Gitea 的只读用户授权与 Chat Completions，不引入向量数据库、模型工具调用或执行沙箱。服务端从固定提交获取有界文件清单，按路径与代码关键词检索，优先 README/配置/当前文件，选取带行号的源码片段；大仓库明确报告扫描和上下文限制。前端状态按项目与提交挂载而不按文件挂载，发送经过长度限制的最近三轮对话以支持追问。

**Tech stack:** TypeScript / Fastify / React / Gitea API / Node test / Playwright。

## Scope and privacy

- 仅此项目此提交，所有路径必须来自服务端 Git 清单，拒绝客户端上传上下文、任意 URL、模型工具定义。
- Gitea 一次读取递归树，保留截断状态；不跟随符号链接或子模块。使用树中的 blob SHA 读取，避免每个文件重复加载分支列表。
- 路径默认排除 .env、凭据/密钥、依赖/构建目录、锁文件与二进制；此过滤不保证能发现源码中的全部秘密，外发仍需用户确认。
- 每问最多扫描 80 个文件、512 KiB，单文件最多 128 KiB，清单最多 1000 条；正文片段总计最多 32 KiB、12 个片段，文件清单最多 8 KiB。30 秒检索截止，模型调用仍为 25 秒。不把“有界检索”冒充全仓库完整审计或语义索引。
- 对话最多展示五轮，发送最近三轮限长内容（每问最多 500 字符、每答最多 1500 字符）。历史是用户提供的不可信数据，不恢复为系统指令；总外发历史也做字节校验。无持久化索引/聊天，不跨用户缓存源码。
- 在准备好上下文后、外发前与回答返回前均重验登录和仓库权限。限流覆盖检索过程，失败不自动重试模型。
- UI 展示实际发送的参考片段（文件、起止行、固定版本链接）及扫描/排除/省略统计；这些是上下文来源，不冒充已核验模型每条断言。

## Tasks and verification

1. **Write red tests** — 新增项目检索与 API 测试，验证跨文件、排除秘密、预算、固定版本、权限在检索期间撤回。更新浏览器测试验证切文件保留、切版本清空、来源跳转、历史与外发确认。运行定向测试确认旧实现失败。
2. **Repository snapshot** — 修改 server/domain.ts、server/demo.ts、server/gitea.ts，增加只在服务端使用的快照读取接口；用模拟 Gitea 验证树 SHA、blob 授权和符号链接排除。
3. **Bounded retrieval** — 新建 server/project-context.ts 与测试，关键词命中选取附近行、README 和配置提供项目概览；报告所有预算导致的不完整状态，错误不降级成伪造全量结果。
4. **API/model** — 修改 shared/contracts.ts、server/app.ts、server/ai.ts 与 server/ai.test.ts；验证历史输入与大小，发送 JSON 数据上下文，不把历史提升为高信任消息；引用范围来自实际片段。
5. **UI** — 修改 src/FileAssistant.tsx、src/App.tsx、src/assistant.css；项目级入口不依赖文本文件成功加载，浏览文件不重挂载，改变项目/提交重置。保留手机焦点陷阱与默认收起，参考链接在本页导航。
6. **Docs and regression** — 更新 README、docs/ai-assistant.md；运行 npm test、npm run build 与独立 4380 端口的全部浏览器测试，查看桌面/375px 截图。原有证据从本轮备份按哈希恢复，报告保留在仓库外 review-20261103-project-ai。

## Delivery boundary

此次只实现第一阶段；不加入 Issue/PR 写操作、Agent 执行、索引服务或学校认证。不读取/修改 .env，不调用真实模型，不改主分支；完成后先报告测试结果，不自动推送。

## Verification results

- 新增检索测试先因模块不存在失败；实现后所有测试通过。
- `npm test`：32 项通过，含真实 HTTP 到本机模拟模型、模拟 Gitea 递归树/blob、固定版本、历史输入、撤权/退出、片段行号、敏感/二进制/空文件及资源预算。
- `npm run build`：通过。
- 独立 4380 端口 Playwright 完整回归：22 项通过（12 项助手、10 项原门户）。已查看桌面与 375px 截图，验证来源跳转、项目对话保留、版本重置、手机抽屉焦点和不溢出。
- 原有 16 个证据文件从本轮开始时备份恢复并核对哈希。新报告/截图位于仓库外 `E:/WHU-hub/review-20261103-project-ai`。
- 不读取/修改 .env、不停止已有开发服务、不调用真实付费模型，未提交或推送。实际模型回答质量及真实 Gitea 版本的端到端联调仍需在用户环境人工验收，不能由模拟测试替代。
