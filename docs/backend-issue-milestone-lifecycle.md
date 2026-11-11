# Issue/PR 内容编辑与里程碑生命周期

## 共同边界

原生Gitea仍为唯一真相源，精确原四scope不变，全部新增能力独立默认关闭，无新UI。沿用会话/Origin/CSRF/维护/private no-store及实时仓库身份复核。不推送/部署/启用真实开关。双次revision预检不是CAS，派发后失败统一503未知，不自动重试、回滚或重建；需要原子并发保证的环境不得启用。

## 里程碑编辑/删除

`WEB_MILESTONE_LIFECYCLE_ENABLED=false`，需 `WEB_ISSUE_MILESTONES_ENABLED=true`。以下根均为 `/api/portal/v1/repos/:id/milestones/:milestoneId`，要求repo write且非归档：

- GET `/management` → `{milestone,revision,nonAtomic:true,deletionDetachesAll:true}`。milestone为旧六字段加dueDate（日历日期或null）、dueOn（原生原始时间戳或null）；revision SHA256绑定仓库、全部上述字段及状态/计数。
- PATCH `/management` → 同上；完整请求 `{expectedRevision,confirm:true,nonAtomic:true,title,description,dueDate}`。仅向原生传title/description/due_on，禁止state、计数、ID及未知字段；title非空trim，原始UTF8≤100字节且无控制符；description≤2000字节，允许换行/tab/CR，拒绝无效Unicode/C0/C1危险控制符。
- dueDate严格YYYY-MM-DD，1970-01-01起的真实日历日期或null。发送原生 `date + T00:00:00Z` 或null。**原生实测把时间规范成服务器日历日23:59:59+08:00，并不保持传入具体时刻**；接口因此不接受精确时间。快照保留原始dueOn，写后核对日历日与原生返回/存储一致，不伪造精确UTC承诺。null与零时刻均实测能清空，产品选择更简单的null。
- POST `/delete` → `{id,deleted:true,nonAtomic:true}`；请求 `{expectedRevision,confirm:true,nonAtomic:true,confirmDetach:true}`。**删除定义解除全部Issue及PR绑定，包括最后预检后并发新增的绑定**；不删除讨论或修改其它标签/负责人/正文/Git refs。不能列举或原子锁住所有绑定，不自动恢复。

写前两次快照和最终授权；PATCH仅三白名单字段，返回及回读核对身份/状态/计数/日期。DELETE需204及仍有write下原生精确GET404，新增固定认证GET保留404但403仍失败；授权失效不能证明删除成功。之后任何回读、网络、状态、身份或审计错误503 `MILESTONE_WRITE_UNCERTAIN`，每请求只有一次派发。预检过期409 `MILESTONE_CONTEXT_CHANGED`，非法400、模块关闭503、无权403/404。

旧PATCH(state)、创建、列表及分配契约不变；新路径query为空、GET/HEAD无body，bodyLimit16KiB。审计仅原编号/操作/非原子标记，不存自由文本。原生外库GET/PATCH/DELETE404、read写403、删除解除Issue/PR绑定且其它字段/refs不变；错误If-Match仍200，不能当CAS。首轮“精确时刻”假设失败与次轮验证器正则转义错误均保留，最终按观察修正规范，不放宽授权或伪造日期保持。
