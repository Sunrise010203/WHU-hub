# Issue Labels Backend Implementation Plan

> 使用 writing-plans / executing-plans 在当前会话顺序执行；用户已要求直接按设计修改。不启用子代理、额外会话、提交或部署。

**Goal:** 执行[已确认设计](../superpowers/specs/2026-11-06-issue-labels-design.md)，先验证原生标签能力，只有 GO 才交付默认关闭的仓库/普通 Issue 标签接口。

**Architecture:** Gitea 是唯一数据源；独立 Fastify 路由及服务复用当前用户凭据、即时仓库授权和最后会话检查。单标签增删，不全量替换；高级标签只读，不改变旧 Issue/PR 响应。

**Tech Stack:** TypeScript、Fastify、Node test/assert、Gitea 28.2.0、现有隔离/OAuth harness。

## Task 1：基线与原生门禁（先红后绿）

Files: `scripts/issue-label-probe.ts`、`scripts/issue-label-probe.test.ts`、`scripts/verify-issue-label-capabilities.ts`；最小修改 `scripts/verify-collaboration.ts`，添加独立 `--issue-label-gate`，保留默认完整联调。

1. 保存当前源文件/历史证据/截图 SHA256，日志写到工作区外本批专用目录。运行 `npm test` 保存基线。
2. 写严格探测结果校验器测试，执行 `npx tsx --test scripts/issue-label-probe.test.ts` 确认失败，再实现最小校验器并重跑。
3. 新夹具验证私有读/写/撤权、只读 Issue 作者、单标签幂等/跨库 ID/缺失/PR编号、归档、分页、空列表、组织与高级标签、特殊字符和长度边界。冻结初版输入：名称 trim 后 UTF-8 最多 50 字节、描述最多 200 字节、无控制字符，颜色六位 hex；不创建 `::` 作用域标签。
4. `npx tsx scripts/verify-collaboration.ts --issue-label-gate`。门禁失败交付 NO_GO，不创建产品路由/类型/开关，不自动改用 PUT replace。

## Task 2：仅 GO 后测试及实现

Files: `server/issue-labels.ts`、`server/issue-label-routes.ts`、`server/issue-labels.test.ts`，修改 `server/app.ts`、`shared/contracts.ts`、`.env.example`。

1. 先写失败测试：严格输入、分页/畸形原生响应、默认关闭、demo拒绝、权限/归档/PR/跨库/高级标签拒绝及零写入、最后会话/权限撤销、单次原生写入/不重试。
2. 运行 `npx tsx --test server/issue-labels.test.ts` 保存红灯。
3. 最小实现五个候选接口与 `WEB_ISSUE_LABELS_ENABLED=false`。读取保留高级属性，写入只支持本仓库普通标签。创建201，绑定增删200/ok。不新增数据库，不改旧协作映射。
4. 执行新测试、`npm test`、`npm run build`，不得将历史数量当作本批结果。

## Task 3：隔离 OAuth 联调

Files: `scripts/verify-issue-labels.ts`；最小修改 `scripts/verify-collaboration.ts` 的完整流程。

1. 使用新实例与真实 OAuth 会话验证五接口、CSRF、只读作者/无权/撤权、跨库/PR拒绝、保留其它标签、关闭开关。
2. `npm run verify:collaboration` 保留原有22组，追加本批门禁及 OAuth 组；完整流程失败如实记录，不重用不确定写入夹具。

## Task 4：交接与证据

Files: `docs/backend-issue-labels.md`、`docs/evidence/backend-issue-labels-20261106.json`、`docs/contracts/issue-labels.examples.json`、`docs/API.md`；更新本批设计/计划。

1. 记录 GO/NO_GO、输入边界、错误/并发限制、测试计数、受测源码指纹及完整运行范围；不保存令牌/正文/数据库。
2. 检查历史证据/截图未改变、链接/JSON/空白和本轮端口清理。A/C及生产批准仍 PENDING。

## 进度

- [x] 用户确认设计并授权直接执行。
- [x] Task1 基线与原生门禁：213项服务基线；9项辅助测试；6个原生观察检查，Issue标签原生分页失败，NO_GO。后续原生高级语义门禁NOT_RUN。
- [ ] Task2 GO后实现：NOT_EXECUTED_BY_GATE，不创建产品接口、开关、类型或示例。
- [ ] Task3 新隔离完整联调：NOT_EXECUTED_BY_GATE；历史22组/43项不当作本批执行。
- [x] Task4 交接与证据：负向报告、源码/历史证据指纹、213项回归、9项辅助测试、构建与端口检查完成。

### 执行记录

首次辅助测试因模块尚未实现失败，随后实现严格集合校验，5项绿灯。首轮原生夹具 `phase2-isolated-1793946344723` 完成6个观察检查并发现 Issue 分页参数被忽略。增加4项分页校验测试，验证重复/遗漏/外库ID/异常状态不会被误判为完整分页；从全新夹具 `phase2-isolated-1793946445936` 重跑最终源码，仍为 NO_GO。

保留首轮日志/夹具，不重试旧数据库中的不确定写入。最终服务213/213、辅助9/9、构建通过；仅增加探测入口，产品源文件保持不变。详见[本批交付](../backend-issue-labels.md)。
