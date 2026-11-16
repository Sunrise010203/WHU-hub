# Fork Sync Preview Capability and Implementation Plan

> 使用writing-plans / executing-plans，在当前工作区顺序执行；无子代理、新会话、提交/推送、生产启用或实际.env/旧凭据访问。

**Goal:** 执行[已确认设计](../superpowers/specs/2026-11-06-fork-sync-preview-design.md)，先验证无PR的原生固定版本双向提交集合；仅GO后实现只读预览，NO_GO则只交付能力缺口与回归证据。

**Architecture:** 复用Gitea固定完整SHA比较及现有隔离harness，门户需要双仓库即时授权、精确分支/对象及最后会话复核。不用文件Diff推导提交关系、不创建PR/ref导入对象、不调用mirror-sync；不新增同步写入。

**Tech Stack:** TypeScript、Node test/assert、Fastify、Gitea28.2.0、已有Playwright OAuth harness。

## Task 1：基线与探测结果校验器（先红灯）

**Files:** 新增 `scripts/fork-sync-probe.ts`、`scripts/fork-sync-probe.test.ts`（探测辅助，不是产品服务）。

1. 保存当前213项服务基线及第八批13源码/8截图指纹核对；日志放 `E:/WHU-hub/review-20261106-b-fork-sync-capabilities/`。
2. 写辅助校验测试：原生比较必须200、total_commits非负安全整数、commits为完整数组、长度一致、SHA完整/无重复；比较实际集合须精确等于夹具预期。空Diff、错误状态、缺对象、同树不同提交都不能被猜成空集合。
3. `npx tsx --test scripts/fork-sync-probe.test.ts` => 保存模块不存在或行为错误的红灯，再实现最小校验器并运行绿灯。辅助测试不计作新增门户服务功能。

## Task 2：全新原生门禁

**Files:** 新增 `scripts/verify-fork-sync-capabilities.ts`，最小修改 `scripts/verify-collaboration.ts`。

1. 新增 `--fork-sync-gate`，使用现有harness全新数据目录/账号/临时凭据，仅运行本批原生探测；默认完整联调不得删除原有22组或大Diff夹具。快速报告必须标为NATIVE_GATE_ONLY，不冒充完整联调。
2. 确认版本/schema中JSON比较字段；新建私有原始仓库/直接Fork，分别即时验证关系、可见性、所有者ID及双账号读取。所有测试PR集合始终为空。
3. 创建四类小图：同SHA、仅上游新提交、仅Fork新提交、双方独有；验证本地各自对象存在，不要求源head已在上游可达。选定双向完整SHA表达式，观察上游/源仓库各自承载比较的真实结果。
4. 聚焦探测经验证身份构造的owner:fullSHA候选跨库表达式，标记它们没有schema保证、不是产品回退；不能忽略具体Fork ID或SHA。允许得出不支持，不顺序猜任意URL、不创建PR/ref使结果成功。
5. 在可比较的小图上验证精确预期集合、同树不同SHA、固定旧SHA随分支移动不变、缺对象和撤权；核对所有分支/ref及空PR集合未被读取改变。
6. 如果四类必要状态或身份绑定失败：记录NO_GO，其他依赖成功比较的容量/合并图/门户验收标记NOT_RUN，不造通过。若小图全GO，再实施设计要求的大集合完整性、合并图与异常历史门禁，全部满足才能最终GO。
7. `npx tsx scripts/verify-collaboration.ts --fork-sync-gate` => 原生报告与命令执行结果分开：预期NO_GO可作为成功完成探测，不能当作功能通过。保存状态、集合SHA及拒绝原因，不保存令牌/配置/数据库/正文。

## Task 3A：仅原生GO后实施

**Files:** 新增 `server/fork-sync-preview.ts`、`server/fork-sync-routes.ts`、`server/fork-sync-preview.test.ts`、`scripts/verify-fork-sync-preview.ts`；仅此分支修改 `server/app.ts`、`shared/contracts.ts`、`.env.example`、`docs/API.md`。

1. 先写严格参数/双授权/关系/双分支/对象/四状态/容量/会话/零写入的红灯测试，再最小实现独立GET与默认关闭 `WEB_FORK_SYNC_PREVIEW_ENABLED=false`。不得在原生门禁之前创建产品模块或开关。
2. `npx tsx --test server/fork-sync-preview.test.ts`、`npm test`、`npm run build` => 保存实际结果；旧审核写入、合并、AI/Agent边界不变。
3. 全新双OAuth证明普通只读、上游无源权拒绝/显式授权/撤权、版本过期、无PR或ref写入。
4. 最终源码执行 `npm run verify:collaboration`，包含原有22组与本批新增能力/OAuth，不用快速门禁替代。记录真实计数，不计旧浏览器43项为新增。

## Task 3B：原生NO_GO时的停止点

1. Task3A标为NOT_EXECUTED_BY_GATE；不创建产品路由、共享类型、开关或冒充可用的API示例，不自动切换提交图遍历/原生改造。
2. 仅检查探测脚本的类型/构建、辅助测试、已有213项服务回归；是否重跑完整联调以实际执行为准。若只改变快速分支，可保留旧22组为历史，绝不声称本批完整联调/OAuth已过。
3. 保留详细负向证据，说明最小必要场景为何失败、哪些门禁未执行、未来需另行批准的方案。

## Task 4：交接与完整性

**Files:** 新增 `docs/backend-fork-sync-capabilities.md`、`docs/evidence/backend-fork-sync-capabilities-20261106.json`；更新本批设计/计划，不修改前八批证据。

1. 保存脱敏报告、失败历史、受测源码SHA256；核对原产品13指纹（harness除外因本批探测入口修改）、8张历史截图和前八批证据文件不被修改。
2. 校验Markdown链接/JSON/空白，检查4180/4480/4580，只清理本轮进程，不停止既有服务。
3. 明确原生GO/NO_GO与任务完成不同，未实现就写未实现。A/C评审和生产批准PENDING，B整体仍未完成。

## 进度

- [x] 用户确认设计。
- [x] Task1基线与辅助校验器：213项基线及6项辅助校验器测试。
- [x] Task2原生门禁：观察到GET使外来对象可寻址，源撤权后上游路径仍可读；NO_GO。
- [x] Task3B按门禁停止产品实现；Task3A为NOT_EXECUTED_BY_GATE，不当作已交付。
- [x] Task4证据交接：负向原生报告/文档、源码及历史证据指纹、测试/构建和端口检查完成；未进行产品部署或启用。

### 原生门禁过程记录

- 初轮新夹具 `.runtime/phase2-isolated-1793944910775` 已记录无PR矩阵和候选语法；随后探测夹具误读Git Commit的tree层级（实际为`commit.tree.sha`）导致脚本失败。此轮仅为失败/部分观察，不能算门禁完成。
- 同时观察到限定语法GET后外来对象404变200；按已确认设计中的“原生GET副作用需记录并由C复核”扩展撤去源授权后的导入副本读取探测。修正夹具字段读取并使用全新实例重跑，不重用初轮数据库、凭据或不确定写入。
- 第二轮 `.runtime/phase2-isolated-1793945116059` 完成8项观察并得出NO_GO。候选语法部分200，但外来对象由404变200，撤去源权限404后仍经上游读取提交/文件200；不能当作无副作用只读能力。
- 修正harness快速模式的完成提示，避免把“观察断言通过”误读为“产品能力GO”，并对最终源码再次全新隔离运行。容量/合并图/重写历史及新OAuth/完整联调NOT_RUN；未修改原有22组默认流程或产品模块。
- 最终夹具 `.runtime/phase2-isolated-1793945246255`：8项观察完成、NO_GO；辅助测试6/6、服务213/213、构建通过。4份受测探测源码、12份原产品源码、8份历史证据及8张截图核对一致；4180/4480/4580无遗留监听。详见[交付](../backend-fork-sync-capabilities.md)与[本批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-fork-sync-capabilities-20261106.json)。
