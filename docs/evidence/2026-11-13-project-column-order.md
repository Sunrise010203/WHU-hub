# B增量回执：Projects 单列排序值调整

## 范围与受测源

基线`79c5d07`，分支`codex/b-project-column-order-20261113`，冻结受测源`30b50432c90f71306167d610ea596f80b7ed6dc2`。[契约](../backend-project-column-order.md)补F09单个原生sorting整数[-128,127]调整：独立默认false、依赖read、原四scope，当前非归档write/open仓库Project/Projects单元及同一actor/token/grant/会话。一次PATCH仅sorting；不启其它写，不改默认列/标题颜色，不发卡片写。无新UI/DB/额外scope，学校SSO排除，仅本地提交，未push/合main/部署，前次PR #9不冒作本批已发布。

**新增1个限定单列排序能力，累计39＋1＝40个后端能力/修复子项，不是40个完整工作包。** 同值可并存，不是完整拖拽/批量重排或整列置换；默认切换及F09/全B其它范围、新UI/非作者/生产仍保留。

## 最终验证

| 检查 | 结果 |
|---|---|
| 新专项＋原Projects | 新13＋原67＝80/80，0失败/跳过 |
| 全服务 | 1002/1002（基线989＋13），失败/取消/跳过均0 |
| TypeScript / Vite构建 | PASS |
| 冻结后全新原生门禁 | 4组，`phase2-isolated-1794538112248` |
| 冻结后全新真四scope双context OAuth | 4组，`phase2-isolated-1794538136919`，无mock/业务库种行 |
| 既有工作台及管理浏览器专项 | 12/12，0 skipped/flaky；demo/mock兼容，不当新排序UI验收 |
| 主浏览器全套 / 课程Pages | 本批未重跑，未冒称全绿；此前干净main同顺序252通过/12失败、课程6通过/1失败仍保留 |
| 新排序UI / 非作者 / 生产 | 未实施 / PENDING / 未启用或签收 |

原生实测read403、nonadmin writer可200写-128/127/0，目标真实移至相应头尾（夹具其它列0）；重复同值仍200，错误If-Match仍200，不具备CAS。reset0允许同值碰撞，不要求唯一排序值。选定列其它字段/默认、其它列metadata与相对顺序不变；真实卡片绑定/内容、Project配置和refs保留。跨Project/仓列404，closed403、归档423、Projects关闭403，讨论单元关闭仍可调整列元数据；实际降级403、恢复后再撤权读/写404。

真实门户两个独立OAuth context精确`write:user write:repository write:issue read:organization`。read拒绝、实际提升nonadmin write，owner/member revision不同且跨actor reuse409。三次选定列排序-128/127/0成功，返回完整实际原生顺序和不变的其它列metadata；同值无变化/旧revision409。普通Issue和PR实际绑定在目标列、内容和refs保留。第四次sorting=1在讨论单元关闭时成功，空Project清单仍真实为空，外来列不能操作。closed/archive/Projects、跨仓Project、降级/真实撤权与退出均验证；其它列写开关未被启用。HTTP/query/GET/HEAD正文/空HEAD/输入界限及CSRF均严格；375px既有工作台无横溢、页面错误0。产品审计正好4条`project_columns.ordered`，仅ID detail。

产品只读取列元数据和Project配置，不读取/冻结全看板；上述真实卡片保留是夹具验收，不当作并发下所有卡片已被运行时快照覆盖。sorting是键不是下标，同值列的精确位置不承诺；非原子、无持久幂等或ABA保护，写后发现不一致不能防止/撤销并发覆盖。

## 失败与修正

初始12个新测试因没有路由/实现全红（`red.log`）；首次实现新12＋原67共79通过。再补默认列真实排序后仍保持default、原标题颜色接口即使开启也拒绝sorting及传输标记组，共13新＋67旧＝80通过，不声称13项都先红。

首次原生门禁`phase2-isolated-1794537659037`前三组通过，最终保留检查因前面closed/reopen夹具更新了卡片嵌入Project的`updated_at`而失败，非排序或卡片内容丢失。排序后、生命周期夹具前的原始嵌入Project比较仍保留；最终比较仅排除讨论自身及嵌入Project更新时间，仍精确核对全部其余字段、成员/内容、顺序和Project配置。未移除卡片/绑定/refs断言，完整失败日志/JSON保留。修正后`phase2-isolated-1794537794195`原生4组通过。

早期OAuth`phase2-isolated-1794537953674`4组通过；之后冻结受测源，在上述两个全新实例重跑原生与真实OAuth才作为最终验收。本批没有改A页面或现有浏览器断言来凑绿。

## 证据、保全与交接

`project-column-order-20261113/`保留初始红测、全部绿测、首次原生失败和中间/最终原生/OAuth JSON、服务/类型/构建/浏览器日志和报告、533份含ops受测源码指纹、905份历史证据清单/恢复结果、环境清理及SHA256SUMS。原始文件按专用-text属性保留，磁盘/index/HEAD逐份字节核验；不复制app.ini、数据库、真实.env或凭据。

浏览器新输出独立另存后905份历史证据逐份SHA恢复；E盘两份他人文档SHA/mtime不变。本地node_modules独立junction/static10.1.10、外部共享static10.1.10与上批结果一致，本批不安装/修改依赖，不抹去此前外部安装版本变化。4180/4191/4192/4480/4482/4580/4606/4498/8092测试端口无监听，不停止他人服务。本批不改src、tests/browser、浏览器harness、依赖定义或生产配置。

最坏管理12固定JSON GET，排序36加1PATCH，另有多次身份/仓库检查；整体deadline/取消/全站并发/速率/生产容量未签收，默认关闭。任何派发后异常未知503，不自动重发/反向排序；仍获授权时只读人工核对，退出/撤权后停止私有读取。A新UI/C预算/非作者/生产见[集中交接](../backend-ac-handoff.md)，其余B业务不转移为“只等A/C”。
