# Cross-Fork Fixed Diff Implementation Plan

> 使用 writing-plans / executing-plans 流程，在当前工作区顺序执行，无子代理、新会话、提交或推送。

**Goal:** 执行已获用户“是”确认的 [固定版本Diff契约](../backend-fork-diff-contract.md)，先过原生能力门禁，再开放独立、默认关闭的只读端点。

**Architecture:** Gitea负责完整SHA三点比较；门户分别即时授权双仓库并验证PR身份、分支及commit，最后复核会话，不回退可变PR Diff。不改变旧Diff/审核/合并/AI路径。

**Tech Stack:** TypeScript、Fastify、Node test/assert、Gitea28.2.0、Playwright真实OAuth。

## Task 1：原生能力 GO / NO_GO

- 新增 `scripts/verify-fork-diff-capabilities.ts`，接入 `scripts/verify-collaboration.ts` 的新隔离实例。
- 创建私有源/直接Fork，制造双端独有提交；分别请求完整SHA两点与三点raw compare，验证三点仅有贡献变化。
- 覆盖Unicode/增删改/binary标记、分支前移后旧SHA结果不变、超原生显示阈值末尾sentinel不丢失，以及撤权边界。
- 保存脱敏部分报告和状态码。运行 `npm run verify:collaboration`，先读取新原生报告；能力不满足则不实现门户，保留拒绝并报告原因。

## Task 2：服务与路由红灯

- 新增 `server/fork-diff.test.ts`，使用与既有测试一致的原生模拟/OAuth夹具。
- 测试严格查询/路径、独立开关、双仓库授权/关系/身份、当前双分支/commit、PR改向、晚到撤权/注销、大小/畸形/错误、固定原生路径及零写入。
- 运行 `npx tsx --test server/fork-diff.test.ts` 保留红灯；未有能力GO之前不实现产品。

## Task 3：最小产品实现

- 新增 `server/fork-diff.ts`、`server/fork-diff-routes.ts`；修改 `shared/contracts.ts`、`server/app.ts`、`.env.example`。
- 新类型 `ForkPullDiff`；独立 `WEB_FORK_DIFF_ENABLED=false`；独立 `/repos/:id/pulls/:number/fork-diff`，旧路由不变。
- 完整SHA原生compare仅一次；验证原生状态/类型/内容边界。前后授权/身份/分支/SHA/PR/会话检查失败均不返回内容；不执行任何原生写入或模型。
- 运行新增测试、`npm test`、`npm run build`，保留红绿记录；缺陷修复不放宽权限断言。

## Task 4：真实OAuth新增验收与回归

- 新增 `scripts/verify-fork-diff.ts`，接入完整隔离harness，并只在新建门户内存配置启用读取开关。
- 贡献者、显式获得源读取授权的上游所有者均可读；未授权404、过期409、撤去源/目标权限后拒绝；检查Diff身份/语义、旧路径仍拒绝、无写入影响。
- `npm test` / `npm run build` / `npm run verify:collaboration` 对最终源码重跑。原有18组不能代替新增原生与OAuth检查，以实际数量交付。

## Task 5：交接

- 更新契约状态与API，新增交付及 `docs/evidence/backend-fork-diff-20261105.json`，不改旧批次证据。
- 在 `E:/WHU-hub/review-20261105-b-fork-diff-backend/` 保存日志、脱敏报告和受测源码SHA256；核对8张历史截图。
- `git diff --check`、新JSON/表格/本地链接、端口清理检查；无UI、真实环境改动、生产启用、Runner、真实模型或用户项目执行。A/C评审仍PENDING。

## 实施记录

- 新增服务测试已因实现模块不存在而红灯；保存 `diff-red-tests.log`，尚未用缺失实现的结果冒充功能通过。
- 原生门禁初次已通过三点/两点语义、二进制标记和两端前移后固定字节检查；1005文件夹具写入超过10秒，保留 `native-gate-integration.log` / `native-gate-timeout-report.json`。
- 改为每批40文件后，后续准备请求仍触及10秒。保留 `native-gate-retry.log` / `native-gate-batched-timeout-report.json`。仅对全新隔离夹具的准备写入使用60秒上限，不重试写入，不改变产品适配器10秒限制；最终固定比较仍通过原有适配器执行。该调整不是原生完整性门禁已通过。
- 新实例 `.runtime/phase2-isolated-1793868052410` 完成6项原生能力门禁GO及19组旧流程回归；之后才实现产品服务/路由。其进程在产品实现前已加载，不用作新端点验收。
- 产品新增24项初轮23项通过，失败为HTTP禁用夹具的undefined默认参数误启用；仅修正夹具后186项通过。安全复查又新增1项原生private缺失/非布尔红灯，修正mapper不再猜公开；最终187项服务测试通过，最终完整联调需以该修正后的新进程为准。

## 最终结果

- Task1–5完成本批限定后端切片；独立读取默认关闭，A/C评审与生产批准仍PENDING。
- 最终187/187服务测试、类型检查/构建、20组完整隔离联调通过；新增6项原生能力与6项真实双OAuth检查。
- 最终源码对应 `.runtime/phase2-isolated-1793870016092`，日志 `E:/WHU-hub/review-20261105-b-fork-diff-backend/gitea-integration-final.log`。修正private前的20组进程只作interim，不代替最终源码验收。
- 13份源码指纹一致、8张历史截图未变化、本轮4180/4480/4580无遗留监听。详见 [交付](../backend-fork-diff.md) 和 [证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-fork-diff-20261105.json)。
