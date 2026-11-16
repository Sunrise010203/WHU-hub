# 本人两态Watch / Issue订阅实施计划

> 使用writing-plans / executing-plans在本会话批量执行，不创建子代理、提交或部署。

**Goal:** 按[批准设计](../superpowers/specs/2026-11-06-subscriptions-v2-design.md)交付六接口及真实OAuth验收，不覆盖旧三态NO_GO。

**Architecture:** Gitea唯一来源；独立服务/路由、当前read即可调整本人状态；专用Watch GET解码真实空404而不放行403，前后授权；默认关闭，单次写入/回读与不确定结果协议。

**Tech Stack:** TypeScript、Fastify、Node test/assert、Gitea28.2.0、现有Playwright harness。

## Task1 基线与新门禁

新增`scripts/verify-subscription-v2-capabilities.ts`，最小修改`scripts/verify-collaboration.ts`添加`--subscriptions-v2-gate`。保存基线SHA256与244项测试；新实例探测当前scope、空Watch404结构、普通两态和Issue本人增删、重复请求、归档及撤权。`npm run verify:collaboration -- --subscriptions-v2-gate`成功后实现；不沿用旧NO_GO作为新版GO。

## Task2 红灯测试与六接口

新增`server/subscriptions.ts`、`server/subscription-routes.ts`、`server/subscriptions.test.ts`；最小修改`server/gitea.ts`专用Watch读取、`server/app.ts`注册/私有审计、`shared/contracts.ts`、`.env.example`。

先写输入/权限/原生空与畸形/会话变化/未知写入/单次请求等失败测试，`npx tsx --test server/subscriptions.test.ts`保存红灯，再实现。只读取专用路径真实404，普通request错误行为不变；严格回读及最后授权。`npm test`、原28项辅助测试和`npm run build`通过。

## Task3 OAuth与完整回归

新增`scripts/verify-subscriptions.ts`，在harness追加两态原生及真实OAuth分组，仅隔离夹具开启订阅开关。双身份覆盖六接口、只读/归档、撤权、CSRF/PR、本人隔离。冻结受测源码后`npm run verify:collaboration`从新实例运行原24＋新2组，保留原大Diff。失败则保留报告、修复后从新实例重跑。独立43项浏览器套件不覆盖旧证据，未运行记NOT_RUN。

## Task4 交接与完整性

新增`docs/backend-subscriptions-v2.md`、`docs/contracts/subscriptions-v2.examples.json`、`docs/evidence/backend-subscriptions-v2-20261106.json`；更新API、本设计/计划和B台账。核对19份旧JSON、186张截图、JSON/本地链接/空白和端口清理，A/C评审及生产启用PENDING，B全量未完成。

## 进度

- [x] 用户批准两态契约；基线244项通过。
- [x] Task1 原生门禁，新实例4组GO；空与撤权404正文相同，只能结合独立当前授权判断。
- [x] Task2 六接口与服务测试：277项（新33）、辅助28项、构建通过；GET未解析正文有红灯/修复回归。
- [x] Task3 真实OAuth及完整回归：最终新实例26组通过，保留原24组。
- [x] Task4 交接与完整性验证；A/C非作者评审及生产批准不在此完成勾选内。

## 最终记录

- 最终冻结源码夹具`.runtime/phase2-isolated-1793962540044`完整26组通过，其中新原生4组、新OAuth6组覆盖6接口，后两者是26组内部计数，不能额外累加。
- 服务277/277（原244＋新33）、辅助28/28、构建/类型检查通过。10份受测源码匹配，19份旧证据/186张历史截图保持不变。
- 第一次新原生门禁误以为空与撤权404正文不同；实际同为not found，修正探测并从新实例验证独立当前授权，未绕过权限。首轮完整联调26组也通过，但随后补上GET未解析正文拒绝和真实OAuth负向用例，因此保留首轮并重跑最终冻结源码全量，不使用旧结果替代。
- 独立43项浏览器套件NOT_RUN，避免覆盖旧固定输出；完整harness已有OAuth/UI流程。模型/OSV/验证器仍为mock，无真实Runner/项目执行。默认开关false，无部署。详见[证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-subscriptions-v2-20261106.json)。
