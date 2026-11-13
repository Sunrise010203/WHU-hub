# B增量回执：Projects默认列显式切换

## 范围与冻结源

基线`f2fb151`，分支`codex/b-project-column-default-20261113`，冻结受测源`23869962fd396870231f62104b8846c415a858d6`。[契约](../backend-project-column-default.md)补F09已有列设为默认列：独立默认false，依赖Projects read、原四scope，当前非归档write/open仓库Project/Projects单元及同actor/token/grant/门户会话。完整有界0..20列metadata、至多一个default；双预检与最后授权后单次无正文POST，严格204空确认与完整回读，只有default标记变化，保持列标题/颜色/sorting/原生顺序/config。

不迁移卡片，不创建/删除列，不读取全看板，不启其它Project/列/卡片写；无新UI/DB/依赖/scope。学校SSO排除，仅本地提交，未push/合main/部署，不将前次PR #9当本批发布。**新增1个限定默认列能力，累计42＋1＝43个后端能力/修复子项，不是43个完整工作包。** 列/Project删除、整列置换、卡片排序NO_GO/批量/跨仓和高级看板、新UI/非作者/生产及F09/全B仍未完成。

## 最终验证

| 检查 | 结果 |
|---|---|
| 新专项＋原Projects | 新13＋原80＝93/93，失败/取消/跳过均0 |
| 全服务 | 1042/1042（基线1029＋13），失败/取消/跳过均0 |
| TypeScript / Vite构建 | PASS |
| 冻结后全新原生门禁 | 4组，`phase2-isolated-1794542362454` |
| 冻结后全新真四scope双context OAuth | 4组，`phase2-isolated-1794542387879`，无mock/业务库种行 |
| 既有工作台/管理浏览器专项 | 12/12，0 skipped/flaky；demo/mock兼容，不当新默认列UI验收 |
| 主浏览器全套 / 课程Pages | 本批未重跑；此前干净main同顺序252通过/12失败、课程6通过/1失败保留，不冒称全站全绿 |
| 新默认列UI / 非作者 / 生产 | 未实施 / PENDING / 未启用或签收 |

原生read403、nonadmin writer204，一次POST切换目标/重复设置/明确恢复；每次只有default标记改变，完整列顺序/其它metadata保留，既有卡片不搬移。错误If-Match仍204，重复同默认仍204，无CAS证据。空模板首列创建仍default:false，再明确设置后true；跨Project/仓库列404。closed403、归档423、Projects关闭403，讨论单元关闭仍204；实际降级403、恢复后再撤权读/写404。普通Issue/PR绑定、控制Project成员、讨论正文/版本、Project配置及refs保留。

真实门户两个独立OAuth context精确`write:user write:repository write:issue read:organization`。read管理403、实际提升nonadmin write，owner/member revision不同且跨actor reuse409。切换目标/明确恢复原列共2次，返回唯一default及完整原生列顺序；旧revision/已默认409。普通Issue和PR分别保留在原列，控制Project同一Issue成员保留。第三次在讨论单元关闭时切换成功；空Project管理真实为空、外来目标404，原生创建首个非默认列后门户第四次明确设为默认。

Project/列标题颜色/sorting写开关未被启用，旧接口不能借default新字段改默认。closed/归档409、关闭Projects422、外来列/Project404，实际降级403/恢复后再撤权读写404、owner仍可管理，退出GET401/POST先CSRF403均验证。HTTP/query/GET及HEAD正文/传输标记、空HEAD、额外字段和CSRF严格；375px既有工作台无横溢，页面错误0。持久审计正好4条`project_columns.defaulted`，仅ID detail。

## 红测、原始发现与最终复验

初始12项因没有路由/实现全红，保留`red.log`。最小实现后补1项：即使新开关和旧列编辑/排序开关同时开启，旧接口仍拒绝default字段；共新13＋原80＝93通过，不宣称13项全部先红。本批无额外失败或类型错误，不删除历史失败、不改A页面或既有浏览器断言凑绿。

首次原生发现实例`phase2-isolated-1794541898913`4组通过，确认Swagger的`repoSetDefaultProjectColumn`及实际204空返回、重复/If-Match行为。扩展实例`phase2-isolated-1794542197226`4组通过，收紧全部成功状态为204并新增真实PR和控制Project绑定保留；首次真实OAuth实例`phase2-isolated-1794542222194`4组通过。之后冻结源码，再用上表两个全新实例复验才作为最终结论；所有中间/最终JSON保留，不以初期门禁代替产品验收。

## 边界、成本与保全

一次原生调用不是CAS、已验证事务或原子授权/归档隔离。最后预检后仍可并发切换、变更列/配置/权限或ABA，回读不能防止/撤销覆盖；无持久幂等或跨重启回执。任意派发后异常，包括非204/不完整确认、网络/回读、未应用/多默认/无默认/顺序或其它字段变化、晚期归档/撤权/退出/审计失败，统一未知503，不重发/反向切回/补偿。恢复旧默认是重新读取并明确确认的一次新非原子操作，仍获授权时只读人工核对，退出/撤权后停止私有读取。

产品只观察列metadata/config，真实卡片/控制成员/正文保留是夹具验收，不当作全看板并发账本。门户卡片绑定仍显式columnId，未新增省略列自动放置或卡片排序接口。管理最多12固定JSON GET、切换36加1POST，另有身份/仓库检查；整体deadline/取消/全站并发/速率/生产容量需C独立预算，默认关闭。其它B业务见[当前范围](../backend-b-current-status.md)，不转移为“只等A/C”。

`project-column-default-20261113/`保留初始红测/全部绿测及最终日志、中间/最终原生/OAuth JSON、浏览器报告/截图、543份含ops受测源码指纹、1010历史证据SHA清单及恢复结果、环境清理、凭据模式扫描和SHA256SUMS。原始文件按专用-text属性存储，磁盘/index/HEAD逐份字节核验，不复制真实.env/app.ini/数据库/凭据。

浏览器新输出另存后1010份历史证据逐份SHA恢复；E盘两份他人文档SHA/mtime不变。本地独立junction/static10.1.10与外部共享static10.1.10和上批一致，本批不安装/恢复共享依赖，不抹去此前外部版本变化。4180/4191/4192/4480/4482/4580/4606/4498/8092测试端口无监听，只关自己新启动子进程；不改src、tests/browser、浏览器harness、依赖定义或生产配置。
