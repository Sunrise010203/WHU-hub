# Issue逐项多变更批量计划 Implementation Plan

> 使用brainstorming → writing-plans → executing-plans。用户已要求直接持续开发、不再反复展示方案或等待批准；不委派。基线57a2961，学校SSO排除。上一轮为实际进展：CRLF兼容修复、最终全量回归与归档；累计仍82，本批完成前不加数。

**Goal:** 将F08已交付的“同仓同一change批量”扩展为用户明确选中每个普通Issue、逐项指定多种变更（包括标题/正文）的可预览、可确认业务；真实保留其它内容与绑定。不是通过重复调用旧批量接口假装一个计划。

**Architecture:** 复用并扩展现有IssueBatch的严格原生观察/保留/权限及派发核心，旧路由与旧JSON形状/输入严格拒绝规则不变；新独立默认关闭开关、路由及类型。计划整体预检与revision绑定，按用户指定Issue顺序、每项changes顺序一次派发各实际变化；派发后未知停后缀，不重试/回滚/补偿或暴露部分私有进度。原生无CAS，不制造全批事务承诺。

**Tech Stack:** 现有TypeScript/Fastify与Gitea原四scope；无新依赖、库、表、worker、队列或UI。

## 设计、自审及取舍

- 方案1：外部串行调用旧preview/apply；拒绝。前一操作会合法使后续revision失效，重新预览又会默许用户没确认的源变化，且计划整体保留与未知边界失真。
- 方案2：复制整套旧engine；拒绝。会产生两套授权/保留/候选和未知规则，后续漂移。
- 方案3（采用）：现有engine归一化为完整选择与明确操作序列，共用每轮完整原生行和去重候选观察；旧single-change仅是其输入/输出适配，不扩大旧契约。需要完整旧127专项和真实旧OAuth回归，不能只测新路由。
- `WEB_ISSUE_BATCH_PLAN_ENABLED=false`，精确flag，启用依赖旧`WEB_ISSUE_BATCH_ENABLED=true`；不顺带启用内容/元数据旧接口。新`POST /repos/:id/issues/batch-plan/preview|apply`，无query，128KiB body；登录/CSRF/Origin/维护/private no-store/Demo拒绝保持。
- 输入`{edits:[{number,changes:[...]}]}`：同仓1..20个不同普通Issue number，每项1..8变更，总计不超过40。changes含旧state/label/assignee/milestone以及`{kind:'content',title?,body?}`。content至少一字段；显式正文空字符串合法，标题trim后1..200字符并限制UTF8字节，正文最多64KiB严格UTF8且仅允许CR/LF/tab控制。未知keys/null/缺值/PR/按查询选择全拒。
- 同一Issue的state/milestone/content各最多一次；label/assignee按kind+id最多一次，重复与相反指令均拒绝，而非接受先加后删的循环。不同Issue可不同目标/不同正文，输入顺序影响revision，不后台隐式合并命令或扩大选择。
- 整体preview双轮全选择/候选；跨行元数据一致、所有目标来源、正文/作者/ref/lock/assets/projects与未选绑定均核验。预览逐项展示按计划推导的变化与安全目标，content项展示当前正文与明确新值；非content项不额外暴露正文。revision绑定完整计划、全部原生行/候选、actor/token/精确grant及仓库上下文。
- 派发前完整预演容量/绑定限额及最终包装预算，避免合法输入在前缀写完后才发现静态计划输出超限。每步派发前/后完整观察比较，末尾两轮及授权终检；只允许该步选定字段和原生updatedAt变化。标签/负责人仍增量写，不替换集合；content PATCH只发明确title/body，不把其它字段捎带写回。
- 全无变化422/零写；单步无变化跳过，成功逐项逐步结果。apply额外要求expectedRevision/confirm:true/nonAtomic:true。失败尚未派发沿旧400/403/404/409/413/422/502；进入首个派发阶段后所有异常503未知，只返回error，可能零/部分/全部已生效。审计只IDs/number/kind/步骤序号与non-atomic，不记录标题正文。
- 每轮N个Issue和C个去重候选GET（C≤40；assignee-add共用一次完整catalog），preview2*(N+C)；S为全部明确步骤、M为实际变化数，含无变化项派发前观察及末尾两轮，apply≤(4+S+M)*(N+C)+M固定资源操作，M≤S≤40，最坏5040GET+40写，另授权。无整体deadline/并发容量/全局原子、ABA或原生CAS保证。生产请求预算需C签收，默认关闭不能当作已生产可用。
- 不用本批替代跨仓/更大批量、子任务/重复/可靠依赖/完整F08、其它F域及非作者/生产验收。

## Task1 原生门禁与先失败测试

1. 新`scripts/verify-issue-batch-plan-gate.ts`接入`--issue-batch-plan-gate`。全新私仓真实不同标题/CRLF Unicode正文（含显式空正文）PATCH；多步状态/标签/分派/里程碑实际组合，原生回包/回读、原始未选Issue/PR/refs及未操作绑定保留；错误If-Match不能当CAS，实际成员撤权后的后续步骤404。只fixture，不计产品能力。
2. 新`server/issue-batch-plan.test.ts`先跑缺路由的真实RED：逐项内容+元数据、明确顺序、空正文、无变化与整请求先验、旧路由仍拒绝新输入；不把碰巧返回错误的负测试当先验已实现。
3. 扩展fixture仅支持新增明确content PATCH，不削弱旧fixture断言；保留原始失败日志。

## Task2 最小共享实现

1. `shared/issue-batch.ts`加独立计划输入/输出类型；旧类型不加可选“兼容”字段。
2. `server/issue-batch.ts`按上述方案共用观察/派发；`server/issue-metadata-routes.ts`仅新flag和2路由；`.env.example`说明默认关闭/依赖。
3. 先核心新测试绿，再扩展输入/容量、末项失权、固定与独立刷新actor/token/grant、审计hook后失权、写后保留/未知与无后缀重放；旧专项全部不改期望通过。若共享实现改旧revision算法，明确兼容影响而非承诺字节不变；旧HTTP形状和语义不变。

## Task3 真实OAuth与冻结回归

新`scripts/verify-issue-batch-plan-portal.ts`真实原四scope、非admin writer不同Issue各自内容+元数据实际应用；read/PR/旧确认/输入/CSRF/Origin/归档/单元/退出拒绝。实际早步与末步成功后撤权分别未知，owner独立回读确认前缀和未派发后缀，不用fixture补偿冒充产品恢复。原未选Issue/PR/refs保留，重启后原生值保留，ID-only审计无内容。

冻结源码后串行新专项/相关Issue与身份全链/全服务/tsc/build/工作台4、新native与OAuth、旧batch/content/governance/metadata及模板创建关键链。OAuth期间不重建dist；失败保留、必要时重新冻结，不挪用旧绿灯。

## Task4 证据与交付

`docs/backend-issue-batch-plan.md`、真实回执/报告/日志/源码SHA和旧证据保全、SHA256及凭据扫描、Git索引原字节校验。更新F08当前矩阵和四处台账及A/C清单，能力只能按一个计划闭环计、不按操作数或API计。只本地提交、不push/main/部署/启用；全B目标保持active。

## 执行结果

原生初跑在未选PR内嵌仓库open_issues_count比较失败：关闭已选Issue合法使3→2，改为独立断言计数和仅剔除该字段的其余完整PR保留检查，不删PR内容/refs检查。新6测试先因缺路由全部红；核心45运行绿后tsc发现输入unknown窄化问题，修正统一已校验selection；扩展身份70/71仅审计fixture误把repo参数当detail，改为明确repo10/actor2/detail[3]后通过。日志均保留。

最终冻结1c36f60：34新增、73 batch、367相关/2483全服务、tsc/build、工作台4、原生4、新OAuth9；六旧链batch9/content7/governance6/form-submit5/Markdown8/CRLF11全部通过，761源码/3424历史证据逐字保全。Task1–4本次计划闭环已作者验证并归档，累计83而非完整F08/全B；[回执](../evidence/2026-11-16-issue-batch-plan.md)。无新库/依赖/scope/UI；非作者/生产PENDING、学校SSO排除、仅本地提交，全B目标active。
