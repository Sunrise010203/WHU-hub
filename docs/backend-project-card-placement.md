# Projects 卡片绑定与同 Project 跨列移动后端

> 后续补充：当前Project的[独立卡片解绑切片](backend-project-card-detachment.md)已交付，单独默认关闭；本页绑定/移动接口不因此接受detach，以下范围描述保留原切片边界。

仅支持当前仓库普通Issue/PR到指定列的绑定，以及同一Project内跨列移动。Gitea唯一真相源，无解绑/删除、跨仓或跨Project搬移、卡片排序/批量、新UI/数据库/额外scope。学校SSO排除，仅本地提交，不推送/合main/部署。

## 开关、权限与接口

`WEB_PROJECT_CARD_PLACEMENT_ENABLED=false`，严格true/false，开启必须`WEB_PROJECTS_READ_ENABLED=true`，否则启动失败。不依赖或开启Project元数据write或列管理开关。原精确四scope及已支持profile不变；当前登录、非归档write（无需admin）、open仓库Project、明确Projects单元、候选及实际看板卡片所需Issue/PR单元、相同actor/token/grant/本地会话必需。Demo422，不模拟成功。

根`/api/portal/v1/repos/:id/projects/:projectId/cards/:number`，repo/Project/number均规范正整数；number是**仓库内讨论编号**，不是PR数据库id或全局Issue id。所有接口无query。

- `GET/HEAD /manage` → HTTP200 `{project:{id,title,description,state},card:{id,number,title,state,kind,updatedAt},columns:[{id,title}],columnId:number|null,revision,nonAtomic:true}`。
- `POST /placement` → HTTP200 `{card,columnId,revision,nonAtomic:true}`。

GET/HEAD无正文/传输标记，HEAD成功空正文；私有no-store。响应不含正文、作者/邮箱/URL、原生Project配置、其它Project成员ID/名称、其它卡片列表或计数。候选信息来自当前固定`/issues/:number`，PR使用其全局Issue alias；不读取/返回PR源仓库/分支/审核。列与候选标题安全纯文本，不执行HTML或远端资源。

## 显式意图、容量与成员定位

POST只接受以下全部字段，bodyLimit16KiB，沿用Origin/CSRF、会话及维护守卫：

```json
{"expectedRevision":"<当前管理快照64位小写hex revision>","confirm":true,"nonAtomic":true,"action":"attach","columnId":123}
```

action仅`attach`或`move`；columnId是当前Project完整有界列清单中的原生ID，不接受客户端issueId/repo/URL/sorting/fromColumn等字段。服务端用当前候选alias取得全局Issue id。

- `attach`：候选不属于当前Project，且未出现在当前列枚举中；成功会新增当前Project成员关系并放入明确指定列。其它已观察到的同仓仓库Project成员关系应保留，不是从其它Project搬走。
- `move`：候选在当前Project的某一明确列中；只跨列移动，已在目标列409不派发。不发送排序参数，不承诺目标位置或同列重新排序。
- action与当前归属不符409，旧revision409，目标列不在清单404。closed讨论可处理，但closed Project409，必须另行明确重开，不能自动重开。
- 原生候选`projects:null`明确表示本次无成员，数组也可为空；缺失字段/null以外的畸形封套不归一为空。最多100个嵌入成员，ID规范唯一，必须同仓repository Project；跨仓/组织/个人Project成员422，不过滤后称完整。不额外读取或披露其它Project内容。
- 候选已有当前Project成员ID、但当前完整列投影未定位到该卡片时422；反向不一致也拒绝。不能把未分配/不可枚举成员猜成未绑定后自动写入。
- 复用[原生只读看板](backend-projects-read.md)的完整有界双观察：最多20列、全看板100卡片，原生每页20只以空页终止；异常/跨仓/重复/超限不当空、不截断。满100时拒绝新增绑定413；已有卡片移动不增加数量，仍可操作。候选正文最多256KiB、严格UTF8；正文和原生非负content_version只用于内部指纹，不返回。

## 快照、派发与保留核验

每次管理快照在看板双观察前后核对候选当前alias和Project管理快照（包括原生template/card配置），并最终复核身份/仓库/单元/会话。revision绑定repo/actor/token/精确grant、Project元数据/config、完整有序列与卡片投影、候选摘要/正文指纹及观察到的成员ID集合；不是可复用授权、签名凭证、原生CAS或持久幂等键。

写入前取得两次一致管理快照，核对revision、action、目标列和容量并最后复核权限。只派发一次固定原生`POST /projects/:projectId/columns/:columnId/issues/:globalIssueId`，无正文；原生必须201空响应，不能把200/204/非空201冒充确认。

之后完整管理回读：候选必须在目标列，id/number/title/state/kind及正文/content_version指纹不变，观察到的成员ID集合仅允许attach增加当前Project，原Project元数据/config不变，除候选外所有列字段与其它卡片投影/顺序保留。候选updatedAt可以因原生绑定/移动改变，返回实际新值；非目标卡片的updatedAt仍在保留核对中。

最后授权复核和ID-only审计：`project_cards.attached|moved`，detail=`projectId:globalIssueId:columnId:non-atomic`，不记录正文/标题或其它Project。原生门禁和真实OAuth另核对已有其它Project列绑定、讨论内容及Git refs保持；产品运行时不扫描其它Project的所有列，因此不宣称全站卡片成员/位置总账或其它Project全部字段不变。

## 失败与人工恢复

派发前：非法输入400（复用`INVALID_ISSUE_METADATA`），未登录/退出/身份变化401，缺grant/read403，归档/closed/旧revision/观察变化/action不符/无变化409，容量413，单元关闭/不支持成员422，畸形上游502，关闭开关503。403/404沿既有隐藏策略整项拒绝；关闭Issue/PR单元时原生候选alias可能直接404，门户保留404，不尝试其它入口绕过或推断类型。若已取得候选类型或看板卡片，则主动检查对应当前单元，关闭返回422；未知单元502。匿名写可先被全局CSRF403拒绝。

**任何原生写调用后的失败均503 `PROJECT_CARD_WRITE_UNCERTAIN`**：包括原生状态/超时/非空确认、实际未应用、读回或保留核验失败、退出/撤权/单元变化、最终授权或审计失败。可能已执行，不返回私有部分结果，不自动重试、解绑、删除或反向移动补偿。

停止操作；仍获授权时只读核对原Project/列与讨论编号，不能以新revision证明前次没执行或自动重放。退出/撤权后不得继续私有读取，由获授权人员独立核对。没有持久化操作回执、跨重启幂等或自动恢复写入。

## 原生限制、运行预算与剩余

实测原生重复放置仍201、错误If-Match仍201，无expected-placement CAS；Issue/PR单元关闭后原生放置仍可能201，因此不能仅依赖原生写权限。最后预检后仍有并发覆盖窗口，写后核验只能发现部分不一致，不能预防或撤回覆盖；同名/计数/成员观察不是原子快照。

每次管理快照最坏454固定JSON GET（看板448、候选2、Project管理4），一次写最多1362固定JSON GET加1原生写，另有多次身份/仓库复核。此为有界请求数，不是容量/SLA承诺。没有整体deadline/取消/全局并发或速率预算，C必须独立评估请求放大及拟启用环境；默认关闭，关闭开关不撤销已执行的绑定/移动。

没有新卡片UI，375px旧工作台兼容不当新控件验收。解绑、卡片排序/批量/跨仓、未分配成员管理、Project/列删除、列排序/默认切换、字段/筛选/迭代/路线图/自动化及A/C非作者/生产签收仍缺，F09/全B未完成。真实证据与限制见[本批回执](evidence/2026-11-12-project-card-placement.md)。
