# 教学、揭榜、静态托管与首页 AI 实施计划

**Goal:** 在现有门户内完成第 2/3/4/5 项，不修改排行榜或已有 Coding Agent 工作。

**Architecture:** 使用独立 campus 契约、SQLite 存储与路由实现作业/榜题和固定代码快照。静态托管使用独立 Fastify 监听器和不可变发布包，禁止平台同源托管与执行构建；首页 AI 复用模型配置、同意机制与预算，不依赖仓库。

**Tech Stack:** React、Fastify、Node SQLite、Gitea 适配器、node:test、Playwright。

## 验收与步骤

1. 创建 `shared/campus.ts`、`server/campus-store.ts`、`server/campus-routes.ts` 和 `server/campus.test.ts`。
   - 教师身份来自管理员配置；demo 中仅 zhou 是教师。
   - 作业指定学生，榜题登录可见；学生先揭榜才能提交榜题。
   - 选择仓库、固定 SHA 与文本文件，服务端读取并持久化；不授予教师仓库权限。
   - 测试：未授权发布、跨学生读取、伪造版本、超限、截止、幂等重试、重启、反馈绑定旧版本。
2. 创建 `server/pages.ts` 与 `server/pages.test.ts`。
   - 仅仓库管理员明确确认后发布非课程、非私有项目的指定静态目录。
   - 文件白名单、路径/符号链接/容量检查，完整复制后原子切换；保留历史，可回滚与撤下。
   - 独立源提供文件，无门户会话或 API；sandbox CSP、不缓存、无目录枚举。
   - 测试：危险路径、私有/课程项目、同源配置、非管理员、发布失败保留旧站点、回滚与撤下、真实 HTTP 安全头。
3. 添加首页 AI API 与 `src/HomeAssistant.tsx`。
   - 测试：无需仓库、需登录/CSRF/同意、限流、未配置不伪造回答、不外发仓库/凭据。
4. 创建 `src/Campus.tsx`、`src/StaticSites.tsx`、`src/CodeVersionPicker.tsx` 和局部样式；接入 `src/App.tsx` 与首页。
   - 沿用现有颜色、组件、字体和权限提示；提供加载、失败、空状态与移动布局。
5. 新增浏览器闭环测试，执行 `npm run build`、新服务端测试、完整服务端回归与新增浏览器用例。
6. 写入运行与验收说明。真实模型、生产域名/HTTPS、真实 Gitea 的未验证边界明确说明。

## 首版边界

- 不包含成绩排名、代码运行/自动评分、支付、团队揭榜与课程编排。
- 作业/榜题验收为教师文字反馈及通过/需修改状态；多次提交与反馈均保留。
- 静态托管不运行 npm、模板引擎或后端代码；未配置独立源时明确不可发布。
- 保留仓库内原有 AI 助手，首页增加无项目通用问答。
