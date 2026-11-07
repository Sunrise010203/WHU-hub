# B Auto PR Lifecycle Implementation Plan

**Goal:** 完成双模式后端剩余的已合并新周期和首次孤立草稿审核恢复，不改变普通上传或已有 reopen。

**Architecture:** 复用原生用户授权、完整有界自动 PR 状态、现有隔离 bare Git 和显式 lease。新周期取 main 文件树，保留旧草稿和 main 父节点，绝不重置历史。恢复只创建 PR，不移动 ref。用户已授权自主执行，无方案审批/中间汇报。

**Tech Stack:** TypeScript, Fastify, node:test, Git plumbing, isolated Gitea OAuth, Playwright.

1. 增加 `server/auto-pr-lifecycle.test.ts` 失败测试，覆盖严格字段、状态/SHA/权限/身份、恢复单次写入与未知结果；增加 Git 新分支 porcelain 验证和历史列表逆序测试。运行并记录预期失败。
2. 增加 `server/auto-pr-lifecycle.ts` 和共享请求类型；扩展既有 Git 写入内部参数支持明确新周期、main 树、多父及 expected-absent lease；既有 append 默认路径保持原语义。
3. 接入 `/cycle`、`/recover` 路由及预算；运行定向测试，修复最小实现。
4. 增加 `scripts/verify-auto-pr-lifecycle.ts` 和隔离驱动 `--auto-pr-lifecycle-portal`；以普通协作者 OAuth 实测真实 PR 合并/新周期/恢复、后续追加、并发、权限、保护及未知结果，不触碰已有运行环境。
5. 增补 A 请求/响应/错误夹具、API、B→A/C 文档与实际验收证据；运行后端/构建/浏览器及既有真实回归切片。必要时修复并再次验证，不用历史结果代替本轮。
6. 只暂存本轮 B 差异，导出暂存树独立测试和构建，确认无混入现有 Agent/前端/ops 改动后提交并推送 b（沿用用户前序提交推送要求）。不合入 main，不生产启用。最终报告结果与 A/C 外部交接边界。

## 执行与验证记录

步骤 1–5 已完成；步骤 6 的选择性暂存、独立快照验收和源码指纹复核已完成，提交/推送以 Git 记录为准。失败先行记录、真实行为修复及最终证据见 [生命周期验证](../evidence/2026-11-07-b-auto-pr-lifecycle.md)。

仅 B 受测树 `3071cf21c96eed17a8b828559b46c6524912247e`：后端 437/437、浏览器 57/57、构建通过；真实生命周期 13 组、追加 8 组、reopen 6 组、双模式基线 5 组及完整回归 29 顶层组通过。192 份源码/配置验收后哈希未变；最终收尾仅追加证据/本注记，不混入共享 Agent/前端/ops。A/C 签收仍待完成，无生产启用。
