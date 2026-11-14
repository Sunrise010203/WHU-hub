# 仓库 Projects 目录与看板只读后端

> 2026-11-14后续另有独立默认关闭[标签/负责人/里程碑ID与none筛选](backend-project-metadata-filters.md)。复用同一双轮响应、不增固定资源GET；旧board及基础filter未请求新条件时不增加字段/元数据解析，不隐式启新条件。以下初次交付范围与累计数保留历史事实，完整F09/全B仍未完成。

> 2026-11-14后续另有独立默认关闭[当前看板条件筛选/列内展示排序](backend-project-board-filters.md)。旧两条读取路径形状、query拒绝及原生顺序不变；新增路径的placed-cards覆盖数不代表全部Project成员。完整F09/全B仍未完成，下文保留初始只读交付范围。

本切片读取Gitea真实的仓库Project、列与卡片关系，不把普通Issue清单改名为Projects。原生为唯一真相源，无新数据库/索引/后台任务/前端，无创建/编辑/关闭/删除Project、列重排/卡片移动或自动化产品写接口。学校SSO排除，仅本地提交，不推送/合main/部署。

## 开关与接口

独立`WEB_PROJECTS_READ_ENABLED=false`，严格true/false；不依赖/开启其它产品写开关，不扩原精确四scope。真实Gitea模式；当前登录/有效grant/会话和仓库read必需，归档可读。Projects单元必须明确开启；未知单元或归档状态502。

- `GET/HEAD /api/portal/v1/repos/:id/projects` → `{projects:[{id,title,description,state}],complete:true,nonAtomic:true}`。完整有界原生`state=all`目录，包含open/closed，不提供分页/筛选query。
- `GET/HEAD /api/portal/v1/repos/:id/projects/:projectId` → `{project,columns:[{id,title,color,default,sorting,cards:[{id,number,title,state,kind,updatedAt}]}],complete:true,nonAtomic:true}`。`kind`为issue/pull，state为open/closed；不返回PR源仓库/分支/审核、Issue正文、作者/邮箱/URL、原生计数或用户对象。

两条均无query/正文，拒绝page/state/column/URL及传输标记，规范正整数ID；HEAD成功空正文，响应私有no-store。404/403不当空；只能由当前授权固定GET返回的有效空数组证明本轮可用空集。Demo不模拟成功。

color是原生六位`#RRGGBB`或空串；原生省略color时规范为空串，不伪造颜色。sorting只提供原生整数提示，实际列与卡片顺序保留原生数组顺序，不另行按ID/标题排序，不承诺数值严格递增。id是原生Project/列/全局Issue身份，number是仓库内讨论编号，PR数据库id不能冒充卡片全局Issue id。

## 有界完整性与返回前授权

- 全部读取使用已有bounded bytes模式，必须HTTP200、完整有效UTF8 JSON；空正文、JSON null/封套/畸形数据、损坏编码整项502，不将其归一为空目录。
- 原生每页20，**只以空页结束**；目录至多100个Project/6个窗口、列至多20个/2个窗口，每列卡片至多100个/6个窗口，且整看板卡片总数至多100。短页继续，不截断；超限413。
- Project必须type=repository且repo_id为当前仓库；列project_id必须匹配所请求Project。跨仓/组织/个人Project及跨仓卡片422整项拒绝，不过滤后冒称完整；畸形ID/状态、重复Project/列/卡片ID或全看板重复讨论编号502。
- title至多1024字节，Project description至多16384字节（允许换行/tab）；color至多7字节，sorting为-128..127整数；时间最多100字节且可解析。文本严格Unicode/控制符检查，不执行HTML或链接。目录最多100条描述，因此不是256KiB响应承诺。
- 目录两次完整有序投影一致；看板每轮Project前后投影一致、完整列/卡片扫描并逐卡固定当前`/issues/:number`核对id/number/title/state/kind/updatedAt，再进行第二轮完整观察。当前仓库身份/所有者/名称/可见性/归档及actor/token/精确grant/本地会话复核，返回前再次复核Projects及实际卡片对应Issue/PR单元；变化409。
- Issue卡片要求当前Issue单元开启，PR卡片要求当前PR单元开启。关闭任一卡片所需单元整看板422，未知状态502；不能因原生Project卡片仍200而展示被禁用的讨论。没有该类卡片的空看板/Project目录不因此要求开启无关单元。

每轮至多2次Project详情、2列窗口、最多120卡片窗口及100次当前讨论读取（合计至多224固定JSON GET），两轮至多448，另有多次仓库/身份复核。目录至多12固定JSON GET。已授权顺序调用不是容量/性能签收，无整体deadline/取消/并发/限流或生产运行保证；启用前需C独立核对请求放大和预算。

## 错误、并发及展示

非法输入400；未登录/退出/身份或凭据变化401、缺grant403；关闭503、Demo422。原生403/404沿既有隐藏策略整项404；重定向/网络/服务故障502，429为503，不自动重试。Project/卡片变化409时丢弃整项，客户端刷新重读，不保留旧私有内容冒充成功。切换身份/退出清缓存。

这些观察不是原子权限/Project数据库快照；最后复核后仍存在并发窗口，complete仅指当前有界原生目录/看板的完整投影，不是全组织/个人Project、所有未来卡片、迭代/路线图/自定义字段或自动化完成。完整性仅覆盖这些固定列/列内卡片API实际列出的集合，不用原生计数冒称Project成员总账已对齐；不补造未分配/未被列接口枚举的卡片，也不证明全部Project成员均归入列中。未投影的creator/body/计数/模板配置等不作稳定保证；无固定Git提交或跨页快照语义。

所有标题/描述/颜色以纯文本或明确安全的渲染方式展示，禁用原始HTML与自动远端资源；用户文本可能主动包含个人信息，不承诺脱敏。没有新Projects UI，375px旧工作台兼容不算看板控件验收。A/C非作者与生产签收、看板写入/绑定管理/筛选/迭代/路线图仍待完成，F09/全B未完成。真实发现与最终验证见[本批回执](evidence/2026-11-12-projects-read.md)。
