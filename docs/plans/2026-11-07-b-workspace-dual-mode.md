# B Workspace Dual Mode Implementation Plan

**Goal:** 增量交付 B-01/B-04、复核 B-02，并交付安全受限的 B-03 首次提交。

**Architecture:** 复用 Fastify 会话/CSRF、Gitea 用户令牌、现有 collaboration 与 web-changes。Gitea topic 是场景权威来源；禁止用写前 head 检查冒充整分支 CAS。

**Tech Stack:** TypeScript, Fastify, node:test, Gitea, Playwright.

1. 在 server/workspace.test.ts、server/repository-policy.test.ts、server/auto-pr.test.ts 添加失败测试，运行 `npx tsx --test server/<name>.test.ts` 确认缺失实现。
2. shared/contracts.ts 增量类型；新增 server/repository-policy.ts，接入 collaboration-routes/collaboration/demo，仅变更创建与设置；定向测试转绿。
3. 新增 server/workspace-routes.ts，接入 server/app.ts；列表过滤、权限和空态测试转绿。
4. 新增 server/auto-pr.ts、server/auto-pr-routes.ts，复用原子文本写入；新增原子写入归档拒绝回归。验证首次创建、旧 SHA、只读、分支占用、未知结果、追加拒绝；不实现未经验证的 CAS。
5. docs/contracts/dual-mode.examples.json 提供工作台与写入全状态夹具；更新 docs/API.md 与独立 B 交接文档。新增真实验证函数并挂接隔离协作脚本。
6. 运行 `npm test`、`npm run build`、`npm run test:e2e`、`npm run verify:collaboration`，核对 git diff 只含职责范围内增量。保留既有变更，不提交、发布或触碰现有 .env/历史 Gitea。
