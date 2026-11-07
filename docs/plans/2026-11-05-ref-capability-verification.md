# B：分支/标签原生能力验证计划

日期：2026-11-05。用户继续执行三人计划中 B 的 P2 分支/标签工作。本批只做原生验证与待评审契约，不把能力探测冒充门户功能交付。

**Goal：** 用新的隔离仓库验证分支/标签固定版本、对象语义、分页、重名/并发、保护与撤权，为下一批门户实现提供可复现依据。

**Architecture：** 复用 `scripts/verify-collaboration.ts` 的独立 Gitea 与本轮随机创建的虚构身份；新增专用探测模块，不更改产品路由、共享类型、OAuth scopes 或已有环境。报告只保留检查、版本、状态码和 Git SHA，不保留凭据和源码。

**Tech Stack：** TypeScript、Node.js assert、现有 GiteaAdapter、Gitea 28.2.0。

## 范围与验收

1. 读取公开 API schema，确认创建与删除参数；仅文档未提供 expected-SHA 不能推断实际原子语义。未验证 CAS 的删除/移动/覆盖端点不开放。
2. 固定旧提交创建分支、轻量标签、附注标签；主分支前移后结果仍指向旧 SHA；明确附注标签对象 SHA 与目标提交 SHA 的区别。
3. 同名分支与标签分别读回；分页对静止数据核对不重复/不漏项，不声称列表是跨请求快照。
4. 重复和同时创建不能覆盖已有 ref；并发必须唯一成功且最终 SHA 等于成功请求的目标，而非仅检查 HTTP 拒绝。
5. 只读身份写入失败，普通写入成员受原生保护限制，撤权后的分支/标签列表与详情均拒绝。
6. 完整服务回归、类型检查/构建和隔离联调通过；失败日志保留。无 UI 改动，不重跑会覆盖历史截图的浏览器套件。
7. 形成 API 契约草案、合成响应夹具和证据，明确尚无新增门户端点，待用户及 A/C 审阅后进入产品实现。

## 文件与流程

- 新增 `scripts/verify-ref-capabilities.ts`，先调用未实现模块确认红灯，再补充实际断言与报告输出。
- 修改 `scripts/verify-collaboration.ts`：只增加 import 和一个探测调用。
- 新增 `docs/backend-refs-contract.md`、`docs/contracts/refs.examples.json` 和 `docs/evidence/backend-ref-capabilities-20261105.json`。
- 验证：`npm test`、`npm run build`、`npm run verify:collaboration`、`git diff --check` 与 JSON/本地文档引用检查。
- 原始证据保存到 `E:/WHU-hub/review-20261105-b-refs/`；不复制隔离账号、令牌、app.ini 或数据库。

成功不等于生产批准，不创建/删除现存项目，不部署，不提交/推送，不启动 Runner、项目代码或真实模型。
