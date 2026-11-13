# Projects 列创建及标题/颜色编辑后端

> 2026-11-13后续：[默认列显式切换](backend-project-column-default.md)已由另一个独立默认false开关补齐，单次原生POST不移动卡片。本页原标题/颜色接口仍拒绝default；下文“默认切换仍缺”仅是原切片当时范围，不作为当前完全无后端判断。

> 后续补充：[独立单列sorting调整切片](backend-project-column-order.md)已交付，单独默认关闭；本页原标题/颜色接口仍不接受sorting，以下保留原切片范围，不代表当前完全没有列排序后端。

本切片扩展F09，只管理原生仓库Project的列元数据；不包含列删除/排序/切换默认列、卡片绑定/移动、Project删除、新UI、数据库或额外scope。Gitea为唯一真相源。学校SSO排除，仅本地提交，不推送/合main/部署。

## 开关与接口

`WEB_PROJECT_COLUMNS_ENABLED=false`，严格true/false，开启依赖`WEB_PROJECTS_READ_ENABLED=true`，非法配置启动失败；不依赖或开启`WEB_PROJECTS_WRITE_ENABLED`，不授权Project元数据写入。原精确四scope及受支持profile不变；当前登录、write（无需admin）、非归档、明确开启的Projects单元、相同actor/token/grant/本地会话必需。只管理open仓库Project，closed管理快照/写入均409，必须另行明确重开，不能自动重开再操作。Demo422，不模拟成功。

根`/api/portal/v1/repos/:id/projects/:projectId`，规范正整数repo/Project/column ID，全部无query：

| 方法/路径 | HTTP200响应 |
|---|---|
| GET/HEAD `/columns/manage` | `{project:{id,title,description,state},columns:[{id,title,color,default,sorting}],revision,nonAtomic:true}` |
| POST `/columns` | `{column:{id,title,color,default,sorting},revision,nonAtomic:true}` |
| PATCH `/columns/:columnId` | 同上 |

GET/HEAD无正文/传输标记，HEAD成功空正文；私有no-store。不会读取或返回卡片/讨论正文、creator/邮箱/URL/计数、template/card配置。颜色原生省略时只规范为空串，不合成颜色。管理只投影有界列元数据，不是完整Project成员或卡片快照；没有卡片读取，因此不要求无关Issue/PR单元开启。

## 写入与字段

POST/PATCH都只允许下列全部字段，不接受sorting/default/cards/actor/URL等额外字段：

```json
{"expectedRevision":"<当前列管理快照64位小写hex revision>","confirm":true,"nonAtomic":true,"title":"进行中","color":"#112233"}
```

title trim后非空、最多1024 UTF8字节，严格Unicode/控制符；color必须原样六位`#RRGGBB`（大小写保留）或空串，不trim/猜测颜色。空串显式清空，原生响应可以省略color，产品仍返回空串。bodyLimit16KiB，沿用Origin/CSRF、会话和维护守卫。

- 创建仅发送title/color，不设置默认列或sorting。原生即使空看板首列也`default:false`，产品保留该语义，不能向用户承诺首次创建可自动接收未指定列的卡片。当前完整目录已有精确同名创建409；20列容量413，不派发。原生实测允许精确同名201，门户预检不是原生唯一约束。
- 编辑只发送title/color；无变化409，目标ID不在当前完整列清单404。不发送或修改default/sorting；必须保持返回的ID/default/sorting、完整其它列投影和原生顺序不变。编辑标题不承诺全局唯一。
- 原生每页20、最多20列/两窗口，只以空页结束；空正文/null/畸形/无效UTF8/重复ID/跨Project列/非法字段整项拒绝，不过滤后返回“完整”。超出字段/集合/窗口容量拒绝，不截断。所有列project_id必须精确匹配当前Project。
- 每轮前后使用既有Project管理双观察核验最小Project/config；扫描完整列清单，再进行第二轮完整观察。revision绑定原生Project配置及元数据、完整有序列投影、repo/actor/token/精确grant；返回前再次复核当前身份/仓库/单元/会话。不是CAS、签名凭证、持久化操作回执或幂等键。
- 两次完整管理快照及最后授权预检后单次派发原生POST201/PATCH200；验证响应与完整管理快照回读，确认原Project元数据/config不变，创建是唯一新ID/default:false且其它列投影/顺序保留，编辑仅目标title/color变化。再次复核授权后记录ID-only审计`project_columns.created|updated`，detail为`projectId:columnId:non-atomic`，不记录标题/颜色。

## 失败与人工恢复

派发前：输入400（复用`INVALID_ISSUE_METADATA`），未登录/退出/身份变化401，缺grant/read403，归档或closed409，旧revision/观察变化/无变化/同名创建409，容量413，Projects关闭422，未知单元/畸形上游502，开关关闭503。上游403/404沿既有隐藏策略整项拒绝，不当空。匿名写可先被全局CSRF守卫403拒绝，不承诺先401。

**只要调用原生写请求，任何失败统一503 `PROJECT_COLUMN_WRITE_UNCERTAIN`**：网络/状态/响应/回读/配置或其它列变化、退出/撤权/单元变化、最终授权或审计失败均可能在原生已执行之后出现。不返回私有部分结果，不自动重试、删除、反向编辑或补偿。

停止原操作；仅在仍获授权时人工只读核对已知列ID或完整列清单。创建未知不能按同名自动认领、重发或删除疑似新列；新revision不是前次没执行的证明。撤权/退出后不得继续私有读取，交由获授权人员独立核对。无持久幂等或跨重启回执，不自动恢复写入。

## 并发、运行与交接

原生错误If-Match仍200，无expected-state CAS；最后预检后仍有覆盖窗口，写后发现不一致不能防止或撤回覆盖。精确同名/容量预检也存在竞态，不承诺原生全局最多20列或唯一标题。快照未绑定未投影的卡片、creator、时间等全部原生状态；真实夹具确认本次元数据操作保留卡片绑定，但不宣称全卡片成员账本/并发冻结。

最坏每次管理快照12次固定JSON GET（两轮，每轮4次Project详情及两列窗口）；每次创建/编辑最多36次固定JSON GET加1次原生写，另有多次身份/仓库复核。无整体deadline/取消/并发/速率/生产容量签收，C需独立预算。关闭开关不撤回原生已创建/编辑的列。

文本以纯文本/安全渲染展示，不执行HTML/远端资源；color只能作为已验证颜色值，不能当任意CSS。没有新列管理UI，375px旧工作台兼容不代替新控件验收。列删除/排序/默认切换、卡片/绑定、字段/筛选/迭代/路线图/自动化、A/C非作者及生产签收仍缺，F09/全B未完成。真实证据和失败历史见[本批回执](evidence/2026-11-12-project-columns.md)。
