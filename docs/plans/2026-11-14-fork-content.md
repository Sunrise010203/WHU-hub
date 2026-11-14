# Cross-Fork PR Content Implementation Plan

**Goal:** 完成F06直接Fork、未合并PR的标题/正文编辑业务；不是审核、合并、同步或分支写入。

**Assumptions:** 按用户持续自主执行授权，不委派；原四scope、Gitea唯一数据源、现有权限/维护/CSRF；不改A/C UI、真实.env/业务库/旧服务，不push/合main/部署。新能力默认关闭；安全审查提交/同步的NO_GO不改判。保留源/目标双仓可见性及原生作者或目标write权限，不能用源仓write替代目标授权。

**Architecture:** 新独立`WEB_FORK_PULL_CONTENT_ENABLED`依赖旧discussion content，新GET/HEAD/PATCH `/repos/:id/pulls/:number/fork-content`；原有content入口和同仓行为不变。复用原有内容输入/输出、双预检/单PATCH/回读/未知503与ID-only审计，显式可选policy仅用于新路径。新policy绑定固定及刷新actor/token/精确grant、base/head仓库身份/直接parent关系/同visibility/非归档，以及PR两端ref/SHA；每次前后持续dual access。current access沿统一生命周期守卫，不直接绕过。实测发现native content_version：新路径须绑定并派发原生版本、严格递增回读；错误If-Match仍不保护。版本检查不等于整个流程原子CAS/持久幂等/原子撤权，原生通知副作用不可撤回。

1. 独立虚构private base/direct fork，read作者和目标writer真实原生PATCH、read非作者403、源仓撤权、关闭/合并、unit/归档与错误If-Match；核对PR身份/状态/metadata、两仓refs保留。先原生门禁，不按同仓行为猜cross-Fork。
2. 针对性先红：默认关闭/依赖、权限分离/双方撤权、关系/身份/版本变化、固定/刷新token/grant、坏字段/正文/HTTP、单写和派发后未知/无补偿、旧路由仍422。最小policy和可选内容观察实现；旧测试不改期望来迁就新路径。
3. 真四scope双context OAuth：作者base read但fork write；basewriter不拥有fork的编辑；实际降权/撤权/归档/关闭恢复、native201后实际fixture撤权导致503且编辑保留；零Git/refs写，仅一次目标PR PATCH，无head PR/Issue alias旁路。无新UI/模拟字节/业务行种入。
4. 冻结源码后专项/全服务/类型构建、新实例native/OAuth及既有内容/跨Fork兼容/工作台回归；历史证据备份逐SHA恢复，失败/绿日志及全部原始报告/源码和历史manifest/cleanup/凭据模式扫描/SHA/index字节保全。验证前不增加55计数；真实完成后契约/回执/台账/F06/路线/AC同步，全B和未完成项继续保留。

**原生发现/修正：** 首次无条件If-Match不保护；二次发现content_version能拒绝已过期值、正确值递增。第三次实际并发同版本title-only返回[201,201]且版本未前进，推翻通用CAS假设（失败完整保留）。归档首校验误期望标题并发后版本+1；原始失败保留，追加与产品完全相同title/body/version三字段的body并发探测。新路径仍可在显式nonAtomic条件下提交content_version作尽力过期检查，并核验单次+1；不得宣称防并发覆盖，要求原子性时不可启用。原生门禁记录NO_GO的是atomic content version保证，不把后续单次[201,409]改判成GO。

**精确字段补证：** title/body/version并发实测[201,409]，不将title-only当作该payload失败。另证外部title-only修改不推进version，随后携带旧version的完整三字段仍201覆盖该标题；因此对跨原生通道的完整PR编辑原子保证仍NO_GO。服务增加同样时序的限制测试，明确nonAtomic成功可能覆盖外部并发标题，不伪装为被拒绝。
