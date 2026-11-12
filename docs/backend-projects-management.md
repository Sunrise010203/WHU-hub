# 仓库 Projects 可逆元数据管理后端

在[只读目录/看板](backend-projects-read.md)上新增创建、标题/描述编辑、关闭/重开。Gitea是唯一真相源；无删除、列/卡片写入、绑定管理、新UI、数据库、队列或额外OAuth scope。学校SSO排除，仅本地提交，不推送/合main/部署。

## 开关、授权与读取

`WEB_PROJECTS_WRITE_ENABLED=false`，严格true/false；开启必须同时`WEB_PROJECTS_READ_ENABLED=true`，否则启动失败。不启用其它写开关，产品保持原精确四scope。Demo不模拟成功。当前登录、受支持精确grant、相同actor/token/会话、当前仓库write（无需admin）、非归档和明确开启的Projects单元缺一不可；管理快照也需要write。原只读API继续允许read成员及归档仓库。

根为`/api/portal/v1/repos/:id`，规范正整数ID，所有接口拒绝query：

| 方法/路径 | 成功响应 |
|---|---|
| GET/HEAD `/projects/manage` | `{projects:[{id,title,description,state}],revision,nonAtomic:true}` |
| GET/HEAD `/projects/:projectId/manage` | `{project:{id,title,description,state},revision,nonAtomic:true}` |
| POST `/projects` | `{project,revision,nonAtomic:true}`，HTTP200 |
| PATCH `/projects/:projectId` | 同上，HTTP200 |

GET/HEAD无正文或传输标记；HEAD成功空正文。所有响应私有no-store。目录是完整有界state=all集合，最多100项、原生20/页只以空页结束；严格UTF8 JSON与原读取契约一致，不将403/404/空正文/畸形当空。管理响应不返回creator/邮箱/URL或原生template/card配置。

revision是64位小写hex不透明摘要，绑定当前repo、actor/token/精确grant；目录绑定完整有序Project投影，单项额外绑定原生template_type/card_type。两次观察一致并最终复核授权才返回；不是签名凭据、锁、持久幂等键或原生CAS。

## 写请求

两个写接口都要求`expectedRevision`、`confirm:true`、`nonAtomic:true`，且只接受列出的全部字段：

```json
{"expectedRevision":"<当前管理快照的64位revision>","confirm":true,"nonAtomic":true,"title":"项目标题","description":"描述","template":"basic_kanban"}
```

上例用于POST；PATCH将`template`替换为`state:"open"`或`"closed"`。标题/描述trim，标题非空，分别最多1024/16384 UTF8字节，严格Unicode及控制符；描述允许换行/tab。缺失、额外字段或其它值400。HTTP bodyLimit128KiB；沿用全局Origin/CSRF、会话及维护守卫，不为本接口绕过既有安全顺序。

- **创建**：template只允许`none`/`basic_kanban`，固定原生`card_type:text_only`；完整目录已有精确同名409，达到100项413，均不派发。此检查仅约束门户本次观察，不是原生唯一约束。原生实际允许同名，不能用标题认领未知创建结果。
- **编辑/关闭/重开**：只PATCH title/description/state，不发送template/card配置、列或卡片。无变化409。不能以此作为可撤销删除或自动反向补偿入口。
- 双管理快照及最后当前授权预检；编辑还复核原始元数据/config。单次原生POST201或PATCH200后核验ID/目标投影/config、严格读取当前详情并重新生成管理revision、再次核对当前授权。创建还完整核对目录新增唯一新ID且其它成员/投影/顺序未变。只确认这些字段，不声称Project所有属性或成员总账不变。
- 成功审计仅`projects.created`及`id:non-atomic`，或`projects.updated`及`id:open|closed:non-atomic`；不记录标题/描述。原生卡片/列不由产品写入，真实关闭/重开夹具验证已有卡片绑定保留。

## 错误与未知结果恢复

派发前：非法输入400（复用`INVALID_ISSUE_METADATA`验证错误）、未登录/退出/身份变化401、read或缺grant403、归档409、旧revision/观察变化409、无变化409、精确同名创建409、容量413、Projects关闭422、未知单元/无效上游502、产品开关关闭503。上游隐藏策略继续适用，不能从拒绝响应推导私库存在。匿名写可能先被全局CSRF守卫403拒绝，不承诺先401。

**一旦调用原生写请求，任何失败均503 `PROJECT_WRITE_UNCERTAIN`**，包括超时/原生拒绝或异常状态、响应字段/config不符、读回失败、退出/撤权/单元变化、最终revision或审计失败。可能已执行，错误不返回私有部分结果；只派发一次，不自动重试、回滚、删除或反向开关状态。

客户端立即停止写入，在当前仍获授权时人工只读核对已知ID或完整目录；撤权/退出时不得继续读取，需由获授权人员独立核对。创建未知时不能按同名自动认领、重新提交或自动删除疑似对象。重新读取revision不证明前次操作没有发生，也不能作为自动重放依据。无持久化操作回执/跨重启幂等保障。

## 并发、运行与剩余差距

本版本原生错误If-Match仍200，没有expected-state CAS。最后预检后仍有并发覆盖窗口；写后不一致只报告未知，不能防止或撤回覆盖，非原子标记不是并发安全保证。创建精确同名和容量预检同样存在竞态，不能承诺原生最多100项或全局唯一标题。

最坏管理目录24次固定JSON GET，管理单项2次；创建最多63次固定JSON GET加1次原生写，编辑8次加1次原生写，另有多次身份/仓库复核。无整体deadline/取消/并发/速率或生产容量签收，C需独立核对请求放大与预算。关闭产品开关不会关闭/删除已创建Project或撤销原生已执行操作。

用户文本以纯文本/安全方式展示，禁用原始HTML和远端资源自动加载；不承诺用户自己写入的文本已去除个人信息。没有新管理或看板UI，旧375px工作台兼容不等于新控件验收。Project删除、列/卡片/绑定管理、字段/筛选/迭代/路线图/自动化、A/C非作者与生产签收仍缺，F09/全B未完成。最终验证、失败历史和范围见[本批回执](evidence/2026-11-12-projects-management.md)。
