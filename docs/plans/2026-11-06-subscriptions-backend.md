# 本人仓库 Watch / Issue 订阅实施计划

> 使用writing-plans / executing-plans在本会话连续执行。遵守已批准设计，不创建子代理/其它会话、不提交或部署。

**Goal:** 按[设计](../superpowers/specs/2026-11-06-subscriptions-design.md)验证并交付6接口；原生能力不足则保存NO_GO与差异，不伪造成功。

**Architecture:** Gitea为唯一订阅来源，独立服务/路由沿用登录、CSRF、即时授权与私有审计；仅当前本人且要求read，默认关闭。先完成原生门禁再决定是否允许产品实现。

**Tech Stack:** TypeScript、Fastify、Node test/assert、隔离Gitea28.2.0、现有Playwright OAuth harness。

## Task 1 基线与原生门禁

Files: 新增`scripts/verify-subscription-capabilities.ts`；最小修改`scripts/verify-collaboration.ts`，仅添加`--subscriptions-gate`分支，不删除旧24组默认流程。

1. 在新的外部证据目录保存现有源码/文档、18份旧JSON证据、历史截图SHA256；运行`npm test`，预期244项通过。
2. 新实例读取公开Swagger契约，记录版本、当前scope对应路径与状态语义；不访问旧实例/配置/凭据。
3. 用只读成员验证Watch none/watching/ignored、Issue显式空/订阅/取消、重复请求、本人隔离、归档与撤权。只发明确订阅变更；未知结果不自动重试。
4. 运行`npm run verify:collaboration -- --subscriptions-gate`，保留每次全新夹具及报告。冻结6接口无法支持则明确NO_GO，Task2/3不得伪装通过。

## Task 2 先失败测试，再实现6接口（仅门禁GO）

Files: 新增`server/subscriptions.ts`、`server/subscription-routes.ts`、`server/subscriptions.test.ts`；最小修改`server/app.ts`、`shared/contracts.ts`、`.env.example`。

1. 写关闭开关/demo、登录/CSRF、输入/容量、本人隔离、只读个人写、PR别名、当前授权/身份/命名空间变化、畸形响应、单次写入/回读及不确定结果的失败测试。
2. `npx tsx --test server/subscriptions.test.ts`保存预期红灯日志。
3. 实现本人状态适配及白名单输出；写前/返回前复核，不将404无条件解释为空，不重试或补偿写入，审计仅ID/动作。
4. 重跑新测试、`npm test`、辅助测试和`npm run build`。新开关严格默认false，demo拒绝真实写入。

## Task 3 真实OAuth与完整回归（仅门禁GO）

Files: 新增`scripts/verify-subscriptions.ts`；向`scripts/verify-collaboration.ts`默认流程追加原生/OAuth组，开关仅隔离夹具true。

1. 双身份真实OAuth覆盖6接口、只读成员本人偏好与其它身份不变、撤权/CSRF/PR/归档边界，不使用PAT替代门户验收。
2. `npm run verify:collaboration`从新实例运行旧24组及新组，保留1006文件Diff样本。最终受测源码冻结SHA256；修复后必须用新实例重跑。
3. 模型、OSV、验证器保持夹具mock；不执行真实Runner/项目。独立浏览器套件不覆盖旧截图/报告，未运行则记NOT_RUN。

## Task 4 证据、契约与台账

Files: `docs/backend-subscriptions.md`、`docs/evidence/backend-subscriptions-20261106.json`；GO时增加契约示例及API说明；更新本计划/设计、B台账。

1. 记录模块实际GO/NO_GO、失败原因、原生数据与产品实施区别、源码/日志指纹和测试范围。若NO_GO，仅交付真实探测和后续选项，不增加未验证的开关/路由。
2. 检查历史证据/截图不变、JSON/本地链接/空白、端口清理；不杀未知进程。
3. A/C评审及生产启用PENDING，F10/B全量未完成。不请求逐接口确认；仅真实门禁阻断或超出批准范围时报告。

## 进度

- [x] 批量设计已批准。
- [x] Task1 基线与原生门禁执行完成，结论NO_GO；PR别名等后续产品检查未继续，未声称全部能力GO。
- [ ] Task2 BLOCKED_BY_NATIVE_GATE：三态Watch缺少ignored，未实现6接口。
- [ ] Task3 NOT_RUN：未实现产品，不进行订阅门户OAuth或冒充完整集成通过。
- [x] Task4 探测证据、差异说明与台账交接；不是产品完成。

## 最终验证

服务244/244、辅助28/28（新7项探测断言）、构建/类型检查通过。最终原生夹具`.runtime/phase2-isolated-1793960445828`完整执行4组，Issue/普通归档偏好/撤权3组GO，三态Watch NO_GO；新产品接口0个。

首次原生夹具`.runtime/phase2-isolated-1793960330355`的过严状态码预期已纠正并保留，未修改旧报告。当前原生Watch200忽略请求仍回读为watching是真实阻断。详见[门禁说明](../backend-subscriptions.md)及[证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-subscriptions-20261106.json)。未擅自删除ignored、增加第二套状态存储或扩大OAuth权限，等待范围变更确认。
