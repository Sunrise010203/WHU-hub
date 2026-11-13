# B增量回执：Projects 卡片解绑

## 范围与受测源

基线`674abee`，分支`codex/b-project-card-detachment-20261113`，冻结受测源`bee8427d5bd7fa7d51c0636d8429100626e5f447`。[契约](../backend-project-card-detachment.md)补F09可逆解绑：独立默认false、依赖Projects read、原四scope、当前非归档write/open Project及讨论单元。只删当前Project成员绑定，不删Issue/PR/Project/列，不做新UI/DB/跨仓/排序/批量。学校SSO排除，仅本地提交，未push/合main/部署；不借前次PR #9冒充本批已发布。

**新增1个限定解绑能力，累计38＋1＝39个后端能力/修复子项，不是39个完整工作包。** 其它F09与全B范围、A/C非作者及生产签收仍保留，不把接口数量或回归数量叠加计完成。

## 最终验证

| 检查 | 结果 |
|---|---|
| 新专项＋原Projects | 新14＋原53＝67/67，0失败/跳过 |
| 全服务 | 989/989（基线975＋14），失败/取消/跳过均0 |
| TypeScript / Vite构建 | PASS |
| 冻结后全新原生门禁 | 4组，`phase2-isolated-1794536730615` |
| 冻结后全新真四scope双context OAuth | 4组，`phase2-isolated-1794536766228`，无mock/业务库种行 |
| 既有工作台及管理浏览器专项 | 12/12，0 skipped/flaky；demo/mock兼容，不当新卡片UI验收 |
| 主浏览器全套 / 课程Pages | 本批未重跑，不冒称全绿；此前干净main同顺序252通过/12失败、课程6通过/1失败仍保留 |
| 新卡片UI / 非作者 / 生产 | 未实施 / PENDING / 未启用或签收 |

原生与门户均真实解绑，非拒绝接口或URL代办。原生记录read403、nonadmin write204空确认、重复/错误列/外来列/跨仓alias404、closed讨论及PR、归档423/closed Project403/Projects关闭403，以及实际降级和恢复后再撤权404。错误If-Match不阻止204，无CAS；Issue/PR单元关闭原生仍204，门户额外守卫，不将原生不足伪装成门户允许。

真实OAuth两个独立context精确`write:user write:repository write:issue read:organization`。先read拒绝、实际提升nonadmin write；owner/member revision不同且跨actor revision409。普通Issue解绑后讨论内容/content_version和控制Project绑定保留，重复/旧revision409。closed PR通过全局Issue alias解绑，PR本体/正文保留；目标仅余控制卡片，控制Project两讨论绑定、列、Project配置及refs不变。归档/closed Project/独立单元、外来Project及实际撤权后读写均拒绝，owner仍可读；Origin/CSRF/query/GET/HEAD正文/空HEAD、独立placement关闭、375px既有工作台及退出验证。页面错误0；产品审计正好2条`project_cards.detached`、仅ID detail。原生重新绑定仅为后续guard测试夹具，不是产品自动补偿。

新14专项覆盖默认/严格依赖/独立开关、HTTP/ID/字段/容量/确认及CSRF/匿名/维护；Issue/PR/closed、满100解绑保留99卡片；旧revision/未绑定/隐藏或跨仓成员/畸形/超限；候选内容/config/成员/列变化及晚期降级/退出/actor/token/grant/profile；每次派发错误/超时/意外确认和未应用结果；已应用后其它卡片/列/成员/正文/config/单元/授权/审计失败全部未知503，只有一次DELETE、无补偿或部分成功。原53项继续验证原目录、Project管理、列和绑定/移动契约。

## 失败与修正（完整保留）

最初12个新测试因缺少新路由/实现全红（`red.log`），不是14项都先红；实现后新12＋旧53共65通过，再补满100和写后token/grant/profile/actor两组成为67通过。

首次原生门禁`phase2-isolated-1794536287464`在解绑成功后失败：控制Project中同一候选的嵌入`projects`也应随目标解绑去掉目标Project，完整原始JSON不应逐字相等。门禁改为对该卡片去掉预期变化的`projects/updated_at`后逐字段比较其余内容，并**另行精确断言成员只剩控制Project**，不删除内容/其它成员/控制卡片保留检查。首次失败日志/JSON完整保留。修正后新实例`phase2-isolated-1794536394974`4组通过；最终还明确断言重复/错误列404和错误列成员不变，之后冻结并新实例复跑。

首次真实OAuth`phase2-isolated-1794536565615`完成3组，最后退出POST期望401却实际403 `CSRF_REJECTED`，故整轮失败，不冒称首次通过。全局先CSRF的既有行为不是授权放行；保留退出GET401，POST改为严格断言403及该错误码，不更改产品守卫。修正后早期实例`phase2-isolated-1794536642644`4组通过；只有冻结后最终新实例用作最终验收。

## 证据和保全

`project-card-detachment-20261113/`保留全部红/绿、首次门禁/OAuth失败和中间/最终报告、完整服务/类型/构建/浏览器日志及JSON、530份含ops受测源码指纹、872份历史证据清单和SHA恢复结果、环境清理报告与SHA256SUMS。不复制app.ini、数据库、真实.env或凭据。raw目录专用-text，磁盘/index/HEAD逐份字节核验。

浏览器输出独立保存后，872份旧证据逐份SHA恢复；E盘两份他人文档SHA/mtime不变。本地node_modules仍独立junction、static10.1.10，外部共享static10.1.10与上批结果一致，本批未安装或修改依赖；此前外部安装的版本变化不追溯抹去。4180/4191/4192/4480/4482/4580/4606/4498/8092测试端口均无监听，不停止旧服务。本批不改src、tests/browser、浏览器harness或依赖定义，不改A断言凑绿。

原生无CAS，最后复核后变化/同列解绑再重绑ABA仍可能覆盖；写后验证不是预防、锁或持久幂等。最坏管理454固定JSON GET、解绑1362加1DELETE，另有身份/仓库检查；整体deadline/取消/并发/速率与生产预算未签收，默认关闭。未知503必须停止自动写，仍获授权时只读人工核对，不自动重绑。其余B职责不转移为“只等A/C”，集中交接见[待签收清单](../backend-ac-handoff.md)。
