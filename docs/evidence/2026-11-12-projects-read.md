# B 增量回执：仓库 Projects 目录与看板只读

## 交付与范围

基线`6c7a8d8`，冻结受测源`11a3938`，分支`codex/b-projects-read-20261112`。按用户直接继续开发指令补[F09原生仓库Project目录及真实列/卡片只读后端](../backend-projects-read.md)。学校SSO排除，仅本地提交，不推送、合main、部署，不改变真实配置/业务库/旧服务/共享安装。

独立`WEB_PROJECTS_READ_ENABLED=false`、原精确四scope，无新UI/数据库/索引/后台任务/产品写。两条GET/HEAD：`/api/portal/v1/repos/:id/projects`及`/projects/:projectId`，均无query/正文，原生为唯一真相源；不是将普通Issue列表更名为Projects。

目录包含open/closed Project，只投影id/title/description/state。看板保留真实有序列及同仓普通Issue/PR卡片摘要，不返回creator/body/邮箱/URL/原生计数/PR分支源仓库。color缺失规范为空串，不合成颜色；原生空列数组不合成默认列。跨仓/组织/个人Project、跨仓卡片整项拒绝，不过滤后称完整。

最多100 Project、20列、全看板100卡片，内部20/页，只以空页结束，字段/窗口超限拒绝；仅完整有效UTF8 JSON数组可为空，空正文/null/畸形/403/404不当空。两次完整有序投影、每轮前后Project核对及逐卡当前讨论详情校验，最后当前仓库/Projects及卡片对应Issue/PR单元/actor/token/精确grant/本地会话复核。变化409，撤权/退出拒绝整项。

**新增1个限定目录/看板读取能力，累计32＋1＝33个后端能力/修复子项，不是33个完整工作包。** F09现为IN_PROGRESS，Project/列/卡片与绑定写入、字段/筛选/迭代/路线图/自动化、新UI/A/C非作者/生产签收仍缺；全B未完成。Blame真实隔离资源阻塞未变，未重复探测或计完成。

## 最终验证

| 检查 | 结果 |
|---|---|
| Projects新增专项 | 11/11：独立默认关闭、原生结构/最小投影、短页继续/分页/空集、严格HTTP、当前单元、跨仓/畸形/重复/限额、上游故障、观察变化、晚期撤权/身份/token/grant/退出 |
| 全服务 | 910/910（基线899＋新增11） |
| TypeScript / Vite构建 | PASS |
| 全新原生门禁 | 3组 |
| 真四scope双context OAuth | 4组，无mock/业务库种行 |
| 完整主浏览器 | 206/206，失败/跳过/flaky均0 |
| 随后课程 / Pages | 7/7，严格串行 |
| Projects新UI / 非作者 / 生产 | 未实施 / PENDING / 未签收 |

最终原生实例`.runtime/phase2-isolated-1794480085877`：真实Swagger及私库read，22个Project全状态目录20/2/0；basic_kanban的4个真实列以limit2读到2/2/0，首列21个普通Issue（含1个closed）20/1/0，另一列真实PR卡片1个。自定义颜色实际返回#112233，其它原生列color可省略；空仓目录200/[]。外仓Project ID404，归档Project及PR Issue alias200。关闭Projects后详情403；关闭Issue或PR后对应列卡片仍200，但当前讨论alias404。恢复全部单元后成功，再实际撤销成员使Project404，避免将禁用单元与真正撤权混同。

最终门户实例`.runtime/phase2-isolated-1794480116412`：两独立真实登录context，精确`write:user write:repository write:issue read:organization`。owner/read的22目录及4列、21 Issue＋1 PR看板与原生最小投影完全一致；Project标题/关闭状态、列标题和Issue标题原生编辑后可见，closed Project仍可读。none模板空看板原生与门户均零列，空仓目录明确[]；没有伪造默认列或空卡片。

归档可读，Projects禁用后两接口422，Issue/PR单元禁用时整看板422而目录仍可读；恢复后明确成功，再真实撤权使目录与看板404，owner仍可读，重新授read恢复。HEAD空、非法query/GET/HEAD正文拒绝，退出后两接口401；Git refs与夹具准备后基线相同，Projects产品写审计0，页面运行错误0。

375px旧工作台等待`projects-native`项目卡片加载后检查无横向溢出，最终截图已实际查看；这仅是已有页面兼容，不是看板UI验收。完整主浏览器后才运行课程/Pages，两者新输出分别独立保存并恢复617份旧证据。

## 失败与修正（保留历史）

- 初始11项因路由未实现全部失败。首次实现10通过/1失败：畸形color夹具9字节先正确命中7字节容量413，而该测试想验证格式502；改用7字节非法颜色，未放宽产品容量。
- 补充原生repository.owner含未配对代理字符的红测，实际encodeURIComponent抛URIError，门户500。先严格校验owner/name再编码，回归502。另补组织Project的原生repo_id0情形，先错误502，修为先检查unsupported type，明确422；均不返回该内容。
- 首轮原生夹具把PR数据库id误当全局Issue id，实际上把已有closed Issue移到另一列，首列变成20/0/0，而非预期21/1/0。修为读取PR的当前Issue alias并使用其全局id，后续真实PR卡片及分页通过；不能据首轮失败推断closed卡片被原生过滤。
- 首轮OAuth在关闭Project之后PATCH列得到原生404；将夹具列/Issue编辑放在关闭之前，产品读取逻辑不变。第二轮又误假设none模板空看板至少有一列，实际零列；增加原生[]与门户[]显式等值验证，不合成默认列，也不将故障当空。
- 第三轮四组真实OAuth通过，随后冻结源码的新原生/OAuth与全部回归才是最终验收；所有早期成功/失败日志和部分发现报告独立保留，不覆盖成成功。

## 保全、性能边界与交接

原始目录`projects-read-20261112/`保存47份内容文件及SHA256SUMS：全部失败/成功日志、原生/早期OAuth发现、最终报告/手机截图、完整浏览器JSON、617份旧证据清单、452份含ops受测源码指纹及环境只读核对。磁盘/index/HEAD逐份核对，受测源与冻结提交一致；旧证据先备份，新输出保存后分别恢复，617份SHA256全部一致。

原两份他人文档SHA/mtime、node_modules junction、原共享static10.1.7/当前10.1.10不变；测试监听4180/4480/4482/4580/4606/4498/8092全部关闭。不改真实.env/库/旧服务，不启动或下载Blame依赖。

顺序观察非原子，最后检查后仍有并发窗口；complete只指有界原生投影，不是完整组织/个人Projects、未来卡片、自定义字段/迭代/路线图或自动化。完整性仅覆盖固定列/列内卡片API枚举集合，不用原生计数声称Project成员总账已对齐，不补造未分配卡片或证明所有成员均归入列中；该覆盖仍是完整产品差距。未投影的creator/body/计数/模板配置不作稳定保证。目录至多12次固定JSON GET；看板两轮至多448固定JSON GET，另有多次仓库/身份检查，无整体deadline/取消/并发/限流/生产容量承诺。默认关闭，需C独立预算及运行签收。A/C待办见[集中清单](../backend-ac-handoff.md)，作者验证不代签上线，也不将其它B业务缺口写成只等A/C。
