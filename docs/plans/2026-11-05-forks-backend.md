# Fork / Cross-Fork PR Backend Implementation Plan

> 执行方式：使用 writing-plans / executing-plans 流程，在当前工作区逐项红绿验证；不创建新会话或子代理，不提交/推送。

**Goal:** 实现用户确认的个人直接 Fork、就绪读取和双仓库固定 SHA 校验的 PR 创建；写入独立默认关闭。

**Architecture:** Gitea 为唯一关系/权限权威；新增 forks 服务和独立路由，复用即时身份/仓库检查及元数据审计。扩展仓库可选元数据和 PR 必需双仓库 ID；不通过放宽旧 pulls 权限或 validRef 实现跨仓库。未适配的跨 Fork Diff/审核/合并/AI 显式拒绝；Agent 只保留原有同仓库发布。

**Tech Stack:** TypeScript、Fastify、Node assert/test、Gitea 28.2.0、现有 Playwright OAuth 隔离验证。

## 已确认边界

- 用户“继续”确认 [最小契约](../backend-forks-contract.md)，不是 A/C 独立批准或生产启用。
- 三个端点：`POST /repos/:id/forks`、`GET /repos/:id/forks/:forkId`、`POST /repos/:id/fork-pulls`，前缀 `/api/portal/v1`。
- 新开关 `WEB_FORKS_ENABLED=false`，只在新建隔离门户显式开启；不读取/更改真实 .env、历史凭据或用户项目。
- 私有 Fork 的旧副本原生保留，不自动删除、同步、关闭 PR 或收回内容；所有传输撤权仍须 C 评审。

## Task 1：红灯测试

**新增：** `server/forks.test.ts`。

1. 写严格输入/开关测试及可变原生 fixture（准确 owner/parent/名称、分支/commit、POST计数、故障钩子）。
2. 覆盖202/ready/pending、名称冲突、关系伪造、撤权、固定双 SHA、重复/并发、写后不确定、最终分支移动、审计失败。
3. HTTP 覆盖认证、CSRF、限长、关闭开关、Demo、注销与维护；旧 pulls 写权限不放宽。
4. 运行 `npx tsx --test server/forks.test.ts`，保留缺少实现的红灯日志。

## Task 2：最小产品实现

**新增：** `server/forks.ts`、`server/fork-routes.ts`。
**修改：** `shared/contracts.ts`、`server/gitea.ts`、`server/app.ts`、`.env.example`。

1. 增加 ForkRequest/Accepted/Status/ForkPullRequest/Result；原生仓库保留 ownerId、fork、parentId、archived、pullsEnabled，可选仅为兼容旧读模型，新增功能遇缺失元数据拒绝。
2. 单次 Fork POST 验证202与返回身份/直接关系/可见性；不自动采用现有仓库；GET只在明确 empty 时 pending，ready 验证 commit、末次分支及最终授权。
3. PR精确 branches/immutable commit 双仓库解析；expected SHA 写前409，单次原生201后验证返回及当前 PR、分支、身份、关系，异常503未知结果；只原生明确409映射冲突。
4. 审计开始/成功/未知仅记元数据；不写正文/凭据，不重试、不删除补偿。
5. 运行新增测试，按实际缺陷修复，不降低安全断言。

## Task 3：PR 消费路径边界

**修改：** `server/collaboration.ts`、`server/ai-collaboration-routes.ts`；仅更新相关旧测试夹具。

1. PR mapper 保留并校验双仓库 ID，不对缺失身份猜测同仓库；Demo明确填充本仓库 ID。
2. 跨 Fork 元数据读回验证源/目标可读，最终再授权；不存在/不可读的源不返回内容。
3. 未适配的 Diff、审核列表/提交、合并及 AI PR上下文明示422，先于原生内容/模型/merge guard；同仓库回归保持通过。
4. 固定文件端点仍由调用方显式指定仓库 ID 并由 adapter授权，不把 Fork SHA 注入目标仓库；Agent原有发布只接受同仓库 PR，不新增跨 Fork 自动化。
5. 运行 `npm test`、`npm run build`。

## Task 4：真实双 OAuth 验收

**新增：** `scripts/verify-forks.ts`。
**修改：** `scripts/verify-collaboration.ts`（import、隔离开关、一次调用）。

1. 全新私有源，Bob只读、Alice管理；Bob真实 OAuth 创建并按返回ID轮询 Fork，核对原生关系/隐私；测试重复/CSRF/名称冲突。
2. Bob在自己的 Fork通过原生夹具提交，门户创建双仓库 PR；验证旧路由仍拒绝Bob、双SHA、同名分支、重复/stale及消费路径拒绝。
3. Alice OAuth 读取PR元数据，撤权后Bob门户状态/新PR被拒；保留副本不被删除；读取元数据审计但不泄露正文。
4. 运行完整 `npm run verify:collaboration`，预期18组（新增一组，原有17组回归）。报告只含脱敏元数据，失败保留部分结果。

## Task 5：交付与最终核验

**新增：** `docs/backend-forks.md`、`docs/evidence/backend-forks-20261105.json`。
**更新：** 契约状态、合成示例、`docs/API.md`，不覆盖第五批历史证据。

- `git diff --check`；新文件空白/JSON/Markdown引用检查；18组联调报告及实际测试数量，不能预写通过。
- 在 `E:/WHU-hub/review-20261105-b-forks-backend/` 保存测试/构建/联调日志、脱敏报告和最终受测源 SHA256；更改受测源码后重跑相应验证。
- 比较历史8张截图不变；不重跑会覆盖截图的独立浏览器套件；退出仅停止本轮创建的进程，检查4180/4480/4580无遗留监听。
- 无 UI、部署、提交/推送、Runner、项目执行、真实模型或旧环境修改；A/C 评审保持 PENDING。

## 实施发现与计划调整

真实门户PR并发返回201/201，顺序重复请求的409不能作为并发唯一保证。保留失败日志/部分报告，新增模拟该行为的红灯测试，并用最小的adapter/进程内in-flight集合拒绝相同PR的并发提交；不增加队列、重试或持久任务。跨实例/外部原生写入不受此集合保护，生产多实例需C另行设计；完整最终联调须重跑，不使用修正前进程的结果证明修正后代码。

## 最终验收结果

- Task 1–5已完成本批后端切片；不是F05全部完成，也不是A/C评审或生产启用。
- 服务测试162/162（新增27个Fork测试、1个AI拒绝测试），类型检查及构建通过；最终18组完整隔离联调、11项新增真实双OAuth检查通过。
- 最终夹具 `.runtime/phase2-isolated-1793864322215`；日志 `E:/WHU-hub/review-20261105-b-forks-backend/gitea-integration-acceptance.log`。并发Fork409/202、PR409/201且原生只有一个对应PR。先前201/201未核实两个实体，不能据此声称重复实体。
- 验证私有Fork需要独立源读取权限：上游所有者先得到404，隔离夹具显式授予只读后才读取元数据；未放宽产品授权。
- 16份源码指纹未变、8张历史截图未变，本轮端口4180/4480/4580无遗留监听；脱敏报告与历史失败记录已保留。详细结果见 [本批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-forks-20261105.json)。
