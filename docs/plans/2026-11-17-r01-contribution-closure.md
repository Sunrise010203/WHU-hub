# R01 Fork/PR 核心贡献闭环实施清单（2026-11-17）

> 执行方式：按 writing-plans / executing-plans 串行执行；用户已授权按重排计划继续，不再请求方案选择，不使用子代理。R00 本地验收已结束，当前主要工作包为 R01。

**Goal:** 补齐真实 Fork 上游同步到独立审核、反馈/修改、保护合并的贡献闭环；分项以 R01.1–R01.6 验收，不把原生探测或快进子能力计作完整 R01。

**Architecture:** 原生双仓库当前权限、精确身份/grant与incarnation仍为权威。旧 compare 对象导入与审核复用草稿路线保持 NO_GO；先验证只向本人 Fork 推送的隔离 GitHTTP 替代，完整预计head lease，不用owner凭据代办。实际导入历史必须明确确认持久副本/撤权边界；无新依赖/scope/生产启用。

**Tech Stack:** 现有 TypeScript、GiteaAdapter、隔离bare GitHTTP、Fastify、Node测试/真实OAuth；完整日志放`.runtime/`，Git仅简短结论与索引。

**执行记录：** Task1快进/lease原生前提已通过，另补安全分叉合并/冲突门禁。Task2产品源码`2a99a41`已实现，具体接口以[同步写入契约](../backend-fork-sync-write.md)为准，以下候选为开工时的规划，不再表示接口尚未实现。冻结`4b377df`新实例10组真实OAuth及旧ancestry/content/Git lease/完整协作链均通过，12受测源码SHA未变；目标转移/实际降权前两轮Windows目录占用失败保留。R01.1本地VERIFIED，历史限定子项97、main仍74；R01.2–.6未完成，不签收完整R01。

## Task 1：同步写入的原生安全前提（非产品交付）

**文件：**新增`scripts/verify-fork-sync-write-gate.ts`；仅在`scripts/verify-collaboration.ts`添加专用入口/准确scope。

1. 新虚构私有上游与个人直接Fork；普通贡献者只有上游read，本人Forkwrite。明确按ID/分支/完整SHA核对，filtered fetch仅从受信两端到隔离临时库。
2. 上游新增后证明目标旧head是其祖先；只对Fork ref作一次精确旧head lease，核对原生Fork目标head、上游未改、无PR/额外ref。
3. 原生Fork并发提交后旧lease拒绝且不覆盖；分叉时双向祖先检查失败，不直接force/reset。快进成功不能称分叉合并/冲突处理已交付。
4. 验证Fork私有独有提交没有因本路径在上游变得可读；实际撤去上游read阻止新fetch，观察本人Fork保留副本的可读性，不能承诺撤权自动擦除已转移内容。
5. `npx tsc --noEmit`、`npx tsx scripts/verify-collaboration.ts --fork-sync-write-gate`；失败保留，不放宽旧NO_GO，不计新增业务。

## Task 2：R01.1 产品接口与完整写入验收

**拟新增文件：**`server/fork-sync-write.ts`、`server/fork-sync-write.test.ts`、`shared/fork-sync-write.ts`及真实OAuth验证脚本；路由接现有Fork边界，独立默认关闭。Task1通过才写具体契约与RED测试，不能把下面候选当现有API。

- 候选只读计划：固定上游/Fork ID、双分支/完整SHA，返回严格绑定actor/token/grant/两端incarnation/权限/head和传输意图的revision；不得借旧预览proof冒充新的写授权。
- 候选显式同步POST：所选双SHA/expectedRevision/confirm/nonAtomic/明确历史副本保留确认；无URL、作者、正文、任意ref或owner凭据输入。成功给最终head/原预期head/实际方式；不返回仓库文件原文。
- R01.1须明确快进、分叉、冲突三种真实行为。快进使用已证明祖先和单次lease；分叉合并须另验不执行用户merge driver/钩子的有界替代及正常父链；冲突不得静默改正文或强制回退，交R01.5实际显式解决。
- 两端最终授权、原生保护拒绝、真实并发/源撤权/目标降权/推送后未知，ID/hash-only审计；派发后未知503不重试/回滚/重建目标。作者本机不是A/C或生产批准。
- 先补失败测试，再最小实现，运行受影响Fork/refs/Git/auth专项、全服务/类型/构建和旧Fork预览/创建/PR/内容链。真实写入OAuth通过前保持IN_PROGRESS，不先计业务完成。

## Task 3：其余贡献闭环，不借同步结项

- R01.2：独立review草稿ID隔离及提交head证明；原集合POST会发布旧草稿，未验证替代前继续拒绝，不删除他人/已有草稿。
- R01.3/R01.5：行/多行线程、过期锚点、解决、suggestion与来源分支冲突实际写回，以完整版本/lease防覆盖；先验证原生或最小可靠替代。
- R01.4：真实草稿/正式转换及可信状态证明；忽略draft字段、标题约定不冒充独立状态。
- R01.6：间接Fork、长历史/重写/来源删除及双端终检；超预算明确拒绝不是完整能力。所有分项完成后再做非管理员Fork→PR→反馈→修改→独立审核→保护合并联验。

每个当前业务只保留一份最终验收摘要，细日志/原始失败另留`.runtime/`。R01未完成不转R02刷小切片；main同步仍需候选评审，保留main独有A前端，不随本清单push/merge/deploy。
