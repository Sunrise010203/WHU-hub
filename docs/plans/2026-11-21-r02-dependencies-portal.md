# R02.2 任务2b：门户可靠依赖执行清单

**Goal:** 消费0027原生契约，完成明确单项/批量确认与durable未知结果只读核对；不回退旧依赖写，不提前签收R02.2。

**当前：任务2b本地 B/API 验证通过。** 当前授权、严格HTTP、单项/20条批量、durable未知与flag-off只读恢复已接入；32定向/3471服务及真实OAuth9组通过后，自审新增custom static兼容回归，先行为RED再最小修复。最终33定向/3472全服务/类型构建及新独立真实9组重验通过；另有旧规划8/治理6/批量9组真实兼容。任务3其它结构化关系仍未完成，R02.2保持IN_PROGRESS；冻结证据以[R02唯一摘要](../evidence/2026-11-20-r02.md)为准。[门户契约](../backend-issue-dependencies.md)。

**Architecture:** Gitea是唯一关系真相。门户校验原生能力、完整响应与当前授权，绑定actor/token/grant/origin和两端选择；本地操作记录只约束单次派发与保存逐项结果，不保存影子图、正文或可重放凭据。复用显式SECURITY_DB_PATH、新增独立issue_dependency_operations表；不改A前端。

**Tech Stack:** TypeScript/Fastify、既有GiteaAdapter、严格重复键JSON解析、node:sqlite、原四scope OAuth。仅本地候选，不push/合main/部署/覆盖旧实例。

## 1. 原生上下文消费边界（已完成；前批冻结保持原样）

文件：新增`server/issue-dependencies-contract.ts`及同名测试。

1. 增加最小可调用解析函数和正向/反向行为测试；先运行，证明错误header、缺失/隐藏占位、身份别名、重复JSON与超限内容未被拒绝的RED，而不是缺import编译失败。
2. 最小实现：固定header/capability/complete/no-store、严格UTF-8/JSON/字段、稳定Issue或PR/repoID/编号与选择匹配；完整直接边500上限。相同端点出现多次必须元数据一致，不能只靠URL；legacy自边计算原始边时仅计一次，仍可移除修复。
3. 运行定向测试、类型/构建和152相关回归；保存首次失败与最终结果，不改原生0027或任何冻结目录。此步骤不新增HTTP路由/开关，不冒称授权或门户写已接入。

已验证：8个契约测试（先2通过/6行为RED，后全通过）、160相关测试与类型/构建通过；未变0027上的真实四scope OAuth8组响应均经过新decoder校验。没有门户依赖写消费者，任务2b整体仍未完成。

## 2. 当前授权与只读上下文（已实现并验证）

新增`server/issue-dependencies.ts`、测试和后续共享DTO。先测actor/token/grant/origin变更、源/候选/既有边所在仓撤权和Issue/PR单元变化、跨仓/路径/原生ID别名及第三轮读变化，再接当前完整原生只读端点。每次读前后验证当前身份，所有返回仓库均独立核对当前access；最终回到源上下文确认。revision绑定两端与完整图、全部授权来源，不缓存旧完整列表或返回部分结果。

## 3. 单项/批量与持久派发界限（已实现并验证）

当前授权和执行服务先有可编译宽松实现的行为RED；store首次记录时已实现并通过，不冒称store先RED。操作UUID绑定当前actor/选择/确认digest；原生派发前持久记录dispatch边界；同操作重复请求和跨连接竞争不再派发，进程中断后不恢复业务写。单项与批量共用一条受控执行路径，批量最多20条显式唯一边；每步重新验证当前授权与预期上下文，成功只推进本次已知边变化，不能把外部变化吸收成新预期。部分/未知立即停止，不续跑、反向恢复或补偿。

响应丢失、提交后撤权、回包/回读不符、审计失败及重启遗留dispatch全部UNKNOWN；只读核对只显示当前授权的事实，不从边存在/版本恢复推断某操作APPLIED。持久记录只保留编号、hash与逐项状态，无token、标题正文或私有关系快照。新增默认关闭开关、严格CSRF/Origin/GET/HEAD与JSON边界；旧入口不自动启用。

## 4. 真实验收与保全

全新当前0027实例/原四scope真实OAuth：普通非admin writer、Issue/PR两端、单项/批量、循环/跨仓政策、实际撤权、原生成功后丢响应、门户/原生重启、同操作重复零派发、逐项只读核对及refs/正文保全；旧规划/关系/批量回归。全部通过才评估任务2完成，子任务/重复/关联（含PR）仍需任务3，R02.2此前保持IN_PROGRESS。45目标10 VERIFIED/1 IN_PROGRESS/34 TODO和历史102/main74不变。
