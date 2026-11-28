# Projects完整成员读取与无列成员投影

> 2026-11-15后续：[同Project多卡片字段批量事务](backend-project-field-batch.md)已有限交付，一次本地document CAS/事务、全目标当前成员及完整候选校验；55新专项与真实OAuth7/受影响旧链通过。只保证本地字段事务原子，写后失权/成员变化仍可能已提交；不是原生批量/跨仓事务/自动化。[回执](evidence/2026-11-15-project-field-batch.md)，默认关闭，无新UI/表/scope/原生产品写。以下保留原契约及历史事实。

> 2026-11-15后续：[跨Project统一路线图](backend-project-portfolio.md)已接通明确同仓/跨仓多目标及本契约既有实时语义；54专项、真实OAuth6和受影响旧链通过，见[回执](evidence/2026-11-15-project-portfolio.md)。这是默认关闭、无新UI的只读聚合限定能力，不是完整跨项目规划/F09/全B；依赖/关键路径/保存路线图配置、原生最终观察后窗口、非作者与生产容量签收仍缺。以下为原契约及历史时点，不以本批替代。

> 2026-11-15后续：[必填约束与真实缺失状态](backend-project-required.md)接通规则管理、实际patch/初始化强制、完整启用恢复门禁和实时保存查询；不是原生全局强制或自动初始化。学校SSO排除、仅本地提交，以下保留原验收时点。

> 2026-11-15后续：[默认值配置与显式初始化](backend-project-defaults.md)已联通字段schema/实际卡片值/实时公式和保存查询；读/原生加入/移回不隐式初始化，学校SSO排除、仅本地提交。自动化初始化/必填仍缺，以下保持历史验收时点。

> 2026-11-15后续：[实时数值公式](backend-project-formulas.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-formulas.md)。formula是只读派生number的有界常量/字段引用/四则AST，完整图/未筛当前成员计算及候选预算，查询/保存apply实时，无计算结果表/脚本执行/新库/scope/UI。下方“公式尚缺”保留历史时点；默认/必填、自动分配/燃尽/通用自动化、新UI/非作者/生产仍缺，非完整公式语言/F09/全B。

> 2026-11-15后续：[真实日期/迭代路线图](backend-project-roadmap.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-roadmap.md)。沿完整原生成员、当前schema/值及revision与授权终检；筛选前验证完整时间区间及路线图预算，改期/归档/移出移回实时反映，无额外固定GET或原生写。下方“路线图尚缺”保留历史时点，跨Project统一规划/依赖/保存配置、新UI/生产和自动循环/燃尽仍未完成。

F09后端完整有界Project成员视图、字段值与保存查询联通；不是新UI、无列成员放置写入、完整Projects或全B。[计划](plans/2026-11-15-project-membership.md)、[交付回执](evidence/2026-11-15-project-membership.md)。仅本地提交，不push/合main/部署/启用；学校SSO排除。

## 原生事实和数据权威

Gitea28.2.0仓库Issue/PR目录`/issues?type=all&state=all`提供真实`projects`成员数组，支持当前普通read读取；单个Issue alias可再次核对。`/projects/:id/columns/0/issues`404、move的column_id0为422，不能把0当作未分配列。none模板添加Issue projects关系会自动创建默认列。本轮没有通过原生API构造“仍属Project但不在任何列”的真实状态；无列分支由单测fixture覆盖，不当作真实OAuth放置写入证明。

关闭PR单元时，原生仓库讨论目录仍200但省略PR；因此完整成员模式必须要求Issue及PR单元均明确开启，即使当前Project没有该类卡片。旧placed-cards模式按既有实际类型单元校验，不因本批静默扩大读取。

成员/列关系唯一来源仍是Gitea，不建成员数据库、不猜测列0/默认列、不把保存视图或字段库当成员授权。字段值仍仅存专用字段SQLite，保存查询库仅存定义；没有新增库、scope、产品原生写或代码执行能力。

## 开关与查询

`WEB_PROJECTS_MEMBERSHIP_ENABLED=false`，启用需VIEW/READ。非法布尔/缺依赖启动拒绝；不要求开启字段或逻辑开关。

既有`GET/HEAD /api/portal/v1/repos/:id/projects/:projectId/view`：

- 显式`includeUnassigned=true`切换完整成员视图，`coverage.scope='project-members'`，totalCards为真实当前Project成员数量，matchedCards为完整验证后筛选数量。
- card.columnId为原生真实列ID或null；null表示目录projects确实含当前Project，但完整列枚举找不到该成员。保留真实列及其卡片原顺序，将无列成员按原生讨论目录顺序附后，不发明列。
- `placement=placed|unassigned`仅在includeUnassigned=true时可用，与kind/state/q/columnId、metadata、where/customWhere/combinedWhere所有条件AND。没有placement则全部；非空columnId条件与unassigned同时传入可以得到空结果，不猜列ID。
- `includeUnassigned=false`规范省略，无参数继续旧placed-cards形状/覆盖范围；关闭新flag时这两个参数都是未知400，不忽略。GET/HEAD拒正文、重复query、非法值，旧board/filter API不接纳新参数；未登录401、关闭view503、Demo422、HEAD成功空正文、私有no-store。
- 原生/自定义排序及字段条件保持其独立开关与语义；完整未筛与最终JSON256KiB包括无列成员和规范filters，placed-only或零匹配不能掩盖超限/坏数据。

## 完整扫描与一致性

1. 绑定实际dispatch actor/token/精确grant并独立刷新；当前同仓read、明确Projects/Issue/PR单元/仓库scope保持。先核对原生Project存在及投影，避免不存在Project先扫全仓。
2. 扫描全部仓库讨论目录（含非本Project行），每页20，只以真实空页结束。最多1000行/51个窗口，短页不提前结束；重复id或number、封套/null/损坏UTF8、跨仓/坏身份/缺kind或projects拒绝，不截断。非成员只验证摘要身份/kind/projects，不返回或复制其正文。
3. 每行projects明确null或数组，最多100个、唯一正safe ID、同仓repository类型，跨仓/个人/组织成员整请求422，不过滤后称完整。只以真实projects中含当前Project选择成员，最多100个含已放列/未放列；对每个目标成员固定alias核对完整摘要/友好metadata/成员ID集合。其它Project细节和关系ID不返回。
4. 两轮完整目录及目标alias夹住既有双轮列看板观察；两轮目录投影一致，每个placed card必须同时在成员目录且摘要/metadata一致，否则409。只有真实成员不在列时才columnId:null。Project在开始/结束及board各轮核对，最后仍复核所有必需单元/当前身份/仓库。
5. 自定义字段document revision及保存定义revision读取中变化各自409，不混旧数据与新版本。不是原子权限/跨页或原生数据库快照，最后检查后仍有窗口；没有整体deadline/限流/生产容量签收。

22个成员（仓库另有一个非成员）实测118固定资源GET：既有列看板66＋两轮目录6＋两轮目标alias44＋前后Project2；另外频繁身份/仓库授权请求单列。最坏原看板448＋目录102＋alias200＋Project2＝752固定GET，启用前C须独立预算，不把有界上限当容量验收。

## 字段值、休眠和保存查询

同时启用字段及成员flag时，既有field cell GET/POST验证当前完整成员，而非仅placed-cards；所以真实无列成员可有字段值。默认view无参数仍只显示placed，不自动扩大。相同native id/number/kind在同Project置列或无列之间变化不清值；移出Project才休眠，仍属其它Project不能授权目标Project值，各Project字段库scope分开。

值写继续当前非归档write、schema/cell同文档SQL revision CAS；完整原生成员预读、SQLite事务内候选完整投影256KiB预验，提交后完整成员/权限/全部单元终检。提交后失败409 PROJECT_FIELD_WRITE_UNCERTAIN可能已经生效，只读核对、不自动重试/回滚/补偿。schema操作仅需原生Project及当前权限，不为读schema扫描全仓。无原生关系写或分布式事务。

保存query规范存`includeUnassigned:'true'`/placement（总8192字节限制不变）；create/update需新flag，已有定义GET/list在关闭时仍可读，apply503 PROJECT_MEMBERSHIP_DISABLED，不能丢范围后用placed结果冒充完整。重启重新开启后实时apply，同字段/原生最新成员联通，不缓存卡片。

## 未完成与交接

- 本批没有新增attach/place-unassigned原生写或放宽旧placement/detachment guard；真实无列成员放入列、解绑及真实无列状态专门验收仍未完成。旧原生0路线不支持不代表所有替代方案NO_GO。
- A需columnId:null、coverage两种范围及placement筛选UI，安全纯文本/冲突/写后未知结果体验；本批无新UI，375px旧工作台通过不替代新控件签收。
- C沿字段和保存库私有路径、origin同源重装/更名转移隔离及同恢复点停机备份恢复约束。本批未改真实.env/业务库/旧服务/备份脚本，未做非作者/生产/恢复/容量签收。
- 迭代/路线图/自动化、字段多选/默认值/公式/必填、Project/列删除、卡片排序NO_GO/批量/跨仓及其它F域仍缺，完整B目标保持active。
