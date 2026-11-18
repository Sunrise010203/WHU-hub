# 隔离审核 v2 门户接入实施清单

**Goal:** 在默认关闭的新入口，通过真实当前用户OAuth提交仅包含本次明确载荷、固定完整head和原生选择的独立审核；不解除旧集合审核NO_GO。

**Architecture:** 复用现有会话/CSRF/维护守卫与forkReadAuthority，支持同仓PR及真实可读Fork父链，不另建官方审核表。新POST预览绑定actor/token/grant/origin、仓库incarnation/完整父链、原生PR ID、双仓/分支/SHA、事件/正文/此次单行集合；提交重新加载并匹配revision，仅调用原生isolated-review-v2一次。未知结果一律503，不重试、删除或发布PENDING补偿。审核资格仍由原生判定，非官方审核不冒充保护批准。

**Tech Stack:** TypeScript/Fastify、现有GiteaAdapter/OAuth四scope、独立8d48362候选、Node测试与真实OAuth。串行，不使用子代理，不更改A前端、依赖或生产配置，不push/合main/部署。

## 1. 契约与失败测试

- 新增shared/isolated-pull-review.ts、server/isolated-pull-review.test.ts；新独立flag `WEB_ISOLATED_PULL_REVIEWS_ENABLED` 默认false，旧flags不能打开此入口。
- 路径为 `/api/portal/v1/repos/:id/pulls/:number/isolated-review[/preview]`，均POST；无额外查询字段。预览严格接收原生pullRequestId、headRepoId、双branch/SHA、event/body/comments；每行只允许path/body/oldPosition/newPosition，恰一侧正整数。正文/单行各64KiB、最多100行、HTTP总8MiB，不裁剪或自动改绑。
- 提交另需expectedRevision/confirm=true/nonAtomic=true。revision绑定此次内容，不提供持久幂等或Git/DB原子承诺。
- 先录得缺失入口/实现的RED，再验证成功、输入/能力拒绝、旧入口阻断、跨身份/权限/选择变化零POST，以及派发后错误/畸形响应/失权/audit失败仅一次POST且未知。

## 2. 最小服务与路由

- 新增server/isolated-pull-review.ts和对应routes，仅在server/app.ts挂载新路由/metadata-only audit；旧审核实现不动。
- 原生GET能力必须准确v2；当前PR/双ref/commit、归档/状态/原生ID和完整父链在预览/提交反复核对；同仓无需Fork，跨仓不能跳父链或中间权限。不可批准/拒绝自己PR；read成员COMMENT及原生允许的非official审批不强行要求write。
- 原生POST返回201后按新ID只读核对审核、准确事件/body/head/actor/commit-bound及此次行集合（含重复行多重集），再终检授权与PR选择；只返回ID/hash/状态元数据，不回传原生URL或隐藏内容。
- 派发后的任意错误均未知；仅派发前错误可称确定拒绝。全程不列举、读取、复用或提交已有PENDING；不新增scope/owner代办/自动重发。

## 3. 回归与真实OAuth

- 跑定向新旧审核/权限/Fork链测试、完整服务、tsc及build；记录实际结果和失败，不重复计业务能力。
- 新虚构独立候选实例建立非管理员owner/author/reviewer/read成员/outsider；真实OAuth登录和门户HTTP验证新审核、旧隐藏草稿全字段不变、head推进/保护合并、真实撤权及派发后未知不重发。旧原二进制链不得悄悄替换为新候选来冒充兼容。
- 每次产物与源指纹冻结到忽略.runtime，Git仅源码、短唯一摘要及SHA/bytes索引。不把PAT或mock当真实OAuth，不把单行集合当R01.3完整线程。
- R01.2保持IN_PROGRESS直至该目标的整体验收确实通过；R01.3/.4/.6及全部45项原范围保留，学校SSO排除。

## 最终执行记录（2026-11-18）

上述三阶段已完成本地验收：12个新顶层测试、相关125/全服务3274 passed（0失败/跳过）、类型/构建通过。最终同一验证器两新实例各8组真实四scope OAuth，包含就绪状态2下旧批准明确405、新审核后保护合并、实际撤权/未知不重试及隐藏PENDING全字段不变；原二进制另跑读取10/反馈9/保护合并9真实OAuth与完整链30。原始失败与边界只保留在[R01唯一摘要](../evidence/2026-11-17-r01.md)，不以mock或早期成功替代最终源。

[118项制品索引](../evidence/r01-isolated-review-portal-20261118-artifacts.csv)及61受测源冻结；旧11索引、原exe和54未修改源不变，app/harness两文件预期修改。R01.2本地VERIFIED / NOT_DEPLOYED，45目标6 VERIFIED/2 IN_PROGRESS/37 TODO、历史限定99/main74；仅新增一个集成能力。下一项R01.3，R01.4/.6保留；无协作远端push、合main、实例替换、部署或生产启用。
