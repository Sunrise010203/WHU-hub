# B 增量回执：Projects 卡片绑定与同 Project 跨列移动

## 交付与范围

基线`edc3dd6`，冻结受测源`b41a2c5fcfac1b0776dc8ddeb890a44d07faa037`，分支`codex/b-project-card-placement-20261112`。沿用户继续开发指令补[同仓普通Issue/PR卡片绑定与同Project跨列移动](../backend-project-card-placement.md)。无解绑/删除、跨仓或跨Project搬移、卡片排序/批量、新UI/数据库/额外scope。学校SSO排除，仅本地提交，不推送/合main/部署，不改真实配置/业务库/旧服务/共享安装。

独立`WEB_PROJECT_CARD_PLACEMENT_ENABLED=false`依赖Projects read，不开启Project元数据write或列管理。当前非归档write（无需admin）、open仓库Project、明确Projects及讨论单元、actor/token/精确四scope/grant/本地会话必需。客户端使用仓库内讨论number，服务端读取真实Issue alias取得全局Issue ID，不能使用PR数据库ID或客户端自报全局ID。

管理快照绑定完整有界列/卡片投影、Project原生配置、候选正文/content_version指纹及已观察成员ID集合；两次一致预检、单次原生POST、严格201空确认、完整回读及保留核验、最终授权和ID-only审计。任何派发后失败均未知503，不重试、解绑或反向移动补偿；没有原生CAS或持久幂等。原生`projects:null`明确表示本次无成员，不把缺字段/未分配不可枚举成员当未绑定。

**新增1个限定卡片绑定/移动能力，累计35＋1＝36个后端能力/修复子项，不是36个完整工作包。** 解绑/排序/批量/跨仓、Project/列删除、列排序/默认切换、字段/筛选/迭代/路线图/自动化及新UI/A/C非作者/生产签收仍缺，F09/全B未完成。Blame真实隔离资源阻塞未变，不重复探测或计完成。

## 最终验证

| 检查 | 结果 |
|---|---|
| 新卡片专项 | 16/16，缺模块/路由时先16失败；覆盖严格输入/HTTP、开关依赖、权限/单元/归档/closed、候选与成员归属、容量、旧revision/意图/无变化、单次派发及未知结果、内容/其它成员/列卡片/config保留、晚期授权/退出/审计 |
| 全服务 | 952/952（基线936＋新增16），失败/跳过/取消均0 |
| TypeScript / Vite构建 | PASS |
| 全新原生门禁 | 4组 |
| 真四scope双context OAuth | 4组，无mock/业务库种行 |
| 完整主浏览器 | 206/206，失败/跳过/flaky均0；既有demo/mock界面回归，不当新卡片控件验收 |
| 随后课程 / Pages | 7/7，严格串行 |
| 新卡片UI / 非作者 / 生产 | 未实施 / PENDING / 未签收 |

最终原生实例`.runtime/phase2-isolated-1794485142361`：read绑定403，非admin writer绑定/移动201；重复及错误If-Match仍201。PR采用其全局Issue alias，closed Issue可移动。其它Project成员和真实列绑定、非目标卡片、正文/content_version及Git refs保留。外来列/外仓Issue404，closed Project403、归档423、Projects禁用403；Issue/PR单元禁用后原生放置仍201，不能只依赖原生权限。降权403；恢复write后真正撤销成员，读写404。

最终门户实例`.runtime/phase2-isolated-1794485174686`：两个独立真实登录context，精确`write:user write:repository write:issue read:organization`。read403，升为非admin write可绑定普通Issue，并在关闭Issue后跨列移动；PR绑定/移动使用真实alias。owner/member revision不同，旧revision、错误意图、目标相同409，外来列404。closed/归档409、Projects禁用422，关闭Issue/PR单元后的原生alias404保持拒绝；降权403、实际撤权404、退出401。其它Project列绑定、非目标卡片、讨论正文及Project配置/refs保留。实际SQLite审计恰2条attached＋2条moved，仅Project/globalIssue/column ID与non-atomic。

HEAD成功空正文，非法query/GET/HEAD正文及额外issueId字段拒绝，缺CSRF403，页面运行错误0。375px已有工作台项目卡片可见、无横向溢出，最终截图已实际查看；不是新卡片管理UI交付或验收。未重跑其它全部历史能力的原生/OAuth门禁，不能用本批8组代替全产品真实联调。

## 失败记录与保全

初始16项因缺新模块/路由全部失败，首次实现16通过；随后同16项补充非空201及空201但未生效的负确认断言，仍全部通过。首次原生4组和首次OAuth4组也通过，冻结后在两个全新实例重跑才是最终验收。未声称有未发生的实现修复，未删失败记录或放宽断言。

归档时逐字节Git校验先发现全局忽略的`.log`未入index，显式纳入后又检出自动换行归一导致SHA差异；按既有批次添加本目录专用`.gitattributes`保留原始字节，重新纳入并校验。未重写日志或降低摘要断言，不是产品测试失败。

原始目录`project-card-placement-20261112/`保存30份内容文件及SHA256SUMS：红/绿/最终日志、早期发现、最终原生与OAuth报告、手机截图、浏览器JSON、745份历史清单、467份含ops受测源码指纹和环境核对。主浏览器后才运行课程/Pages，每轮新输出另存后恢复745份旧证据，逐份SHA256一致。磁盘/index/HEAD逐份验证后本地保存，不覆盖历史报告。

原两份他人文档SHA/mtime、node_modules junction、原共享static10.1.7/当前10.1.10不变；测试端口4180/4480/4482/4580/4606/4498/8092全部关闭。不停止旧服务，不下载/启动Blame资源，不执行真实模型/Runner/项目代码。

## 限制与交接

最多20列、全看板100卡片；满100拒绝新增绑定，已有卡片移动不增加数量。候选正文最多256KiB、嵌入成员最多100，同仓repository Project限定，未定位成员拒绝而非猜成未绑定。不扫描其它Project全部列，运行时只核对观察到的成员ID集合；真实夹具额外核对另一Project列绑定不等于产品提供全站成员账本。

最后预检后仍有并发覆盖窗口；写后核验只能发现部分不一致，不能预防或撤回覆盖。关闭开关不撤销已执行操作。未知结果后停止写入，仅仍获授权时只读人工核对；新revision不能证明前次没执行，退出/撤权后不继续私有读取。

**请求放大较高：管理快照最多454固定JSON GET，一次放置最多1362加1原生POST，另有多次身份/仓库复核。** 仅为有界请求数，不是SLA或生产容量保证；无整体deadline/取消/全局并发/速率预算。C须独立评估拟启用环境，开关默认关闭。A/C待签收详见[集中清单](../backend-ac-handoff.md)，B其余业务见[当前范围](../backend-b-current-status.md)，不把未完成职责转成只等A/C。
