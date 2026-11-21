# Issue/PR 内容编辑与里程碑生命周期

> 本页历史说明保留；2026-11-21又为旧state-only入口增加期限保全与严格身份/单元守卫，见下文，不再沿用历史“未改旧state-only”结论。

> 2026-11-14后续守卫修复：[回执](evidence/2026-11-14-draft-milestones.md)。仅既有milestone lifecycle入口使用严格context：对应Issue单元必须当前true（关闭422/缺失畸形502），固定实际派发身份与独立刷新身份的actor/token/精确支持grant持续绑定；快照及PATCH确认严格UTF8 bytes，DELETE204须空字节。不会改基础metadata/旧state-only或共享MetadataContext的行为，不新增能力、开关、scope或UI，累计仍58。派发后关闭单元/失权照旧未知503，无重试回滚，不增加成功审计。原生归档/关闭Issue单元仍可PATCH200，不能以原生状态代替门户守卫；校验仍非原子CAS。原日期日历语义、输出、编辑/删除确认及审计协议不变。

> 2026-11-14另有独立默认关闭的[直接Fork未合并PR标题/正文编辑](backend-fork-content.md)，新fork-content路径，不改变本页原有路径/权限，也不启审核/合并/同步；原生版本并发不是CAS。历史批次范围保留其当时事实。

## 共同边界

原生Gitea仍为唯一真相源，精确原四scope不变，全部新增能力独立默认关闭，无新UI。沿用会话/Origin/CSRF/维护/private no-store及实时仓库身份复核。不推送/部署/启用真实开关。双次revision预检不是CAS，派发后失败统一503未知，不自动重试、回滚或重建；需要原子并发保证的环境不得启用。

## 里程碑编辑/删除

`WEB_MILESTONE_LIFECYCLE_ENABLED=false`，需 `WEB_ISSUE_MILESTONES_ENABLED=true`。以下根均为 `/api/portal/v1/repos/:id/milestones/:milestoneId`，要求repo write且非归档：

- GET `/management` → `{milestone,revision,nonAtomic:true,deletionDetachesAll:true}`。milestone为旧六字段加dueDate（日历日期或null）、dueOn（原生原始时间戳或null）；revision SHA256绑定仓库、全部上述字段及状态/计数。
- PATCH `/management` → 同上；完整请求 `{expectedRevision,confirm:true,nonAtomic:true,title,description,dueDate}`。仅向原生传title/description/due_on，禁止state、计数、ID及未知字段；title非空trim，原始UTF8≤100字节且无控制符；description≤2000字节，允许换行/tab/CR，拒绝无效Unicode/C0/C1危险控制符。
- dueDate严格YYYY-MM-DD，1970-01-01起的真实日历日期或null。发送原生 `date + T00:00:00Z` 或null。**原生实测把时间规范成服务器日历日23:59:59+08:00，并不保持传入具体时刻**；接口因此不接受精确时间。快照保留原始dueOn，写后核对日历日与原生返回/存储一致，不伪造精确UTC承诺。null与零时刻均实测能清空，产品选择更简单的null。
- POST `/delete` → `{id,deleted:true,nonAtomic:true}`；请求 `{expectedRevision,confirm:true,nonAtomic:true,confirmDetach:true}`。**删除定义解除全部Issue及PR绑定，包括最后预检后并发新增的绑定**；不删除讨论或修改其它标签/负责人/正文/Git refs。不能列举或原子锁住所有绑定，不自动恢复。

写前两次快照和最终授权；PATCH仅三白名单字段，返回及回读核对身份/状态/计数/日期。DELETE需204及仍有write下原生精确GET404，新增固定认证GET保留404但403仍失败；授权失效不能证明删除成功。之后任何回读、网络、状态、身份或审计错误503 `MILESTONE_WRITE_UNCERTAIN`，每请求只有一次派发。预检过期409 `MILESTONE_CONTEXT_CHANGED`，非法400、模块关闭503、无权403/404。

旧PATCH(state)的请求/成功形状不变，但2026-11-21起须原生0023的明确state-only保全证明；无证明422零派发、派发后失败503未知，详见[元数据契约](backend-issue-metadata.md#状态切换期限保全2026-11-21)。创建、列表及分配不变；新路径query为空、GET/HEAD无body，bodyLimit16KiB。审计仅原编号/操作/非原子标记，不存自由文本。原生外库GET/PATCH/DELETE404、read写403、删除解除Issue/PR绑定且其它字段/refs不变；错误If-Match仍200，不能当CAS。首轮“精确时刻”假设失败与次轮验证器正则转义错误均保留，最终按观察修正规范，不放宽授权或伪造日期保持。

## Issue/同仓 PR 标题正文编辑

`WEB_DISCUSSION_CONTENT_ENABLED=false`，不依赖元数据模块开关。根 `/api/portal/v1/repos/:id/{issues|pulls}/:number/content`，GET返回 `{discussion,revision,nonAtomic:true}`，PATCH接受完整 `{expectedRevision,confirm:true,nonAtomic:true,title,body}` 并返回新快照；不扩展旧PATCH(state)或创建接口。

- 标题原始UTF8≤200字节、非空trim且无控制符；正文≤32768字节，保留Markdown/空白/换行/tab/CR，拒绝不安全C0/C1及无效Unicode。未知字段、缺字段、错误revision/确认均400。bodyLimit64KiB、query必须为空、GET/HEAD无body。
- 可读且非归档的作者或repo write成员允许编辑；readonly非作者不能读编辑快照或写入，旧普通详情读取不受影响。只有作者身份但仓库已撤权仍404。关闭Issue可编辑；跨Fork或已合并PR明确422，本批不支持，不借内容接口调用审核/合并或绕过Fork边界。Issue路径实际返回PR对象时404，PR目标身份不一致502。
- 对应Issue/PR单元必须显式开启，关闭时在读快照/派发前422 `DISCUSSION_UNIT_DISABLED`，上游未提供可信布尔状态时502。原生实测关闭Issue单元后GET404但PATCH仍201；不能依赖原生读取隐藏来保证写入关闭，门户独立复核单元状态。
- revision绑定仓库/类型/编号、标题/正文、state、作者ID/login、创建/更新时间、标签/负责人ID集、里程碑ID、观察到的锁定状态；PR另含双仓库ID、分支、精确head/base SHA和merged。不从动态mergeable推断编辑权限，不将缺失锁状态伪称false。
- 双次完整快照和最后作者/write授权预检，原生PATCH仅title/body且实测成功201。回读核对新文本、作者/状态/创建时间/metadata和PR版本未改变，允许原生正常推进updatedAt；返回与回读的版本一致再最终授权。原生编辑可能产生提及/更新通知，不能承诺“无通知副作用”。
- 无CAS，最后预检后的编辑/撤权/状态/头变化仍有竞态；nonAtomic明确接受此限制。派发后任意网络/状态/回读/身份/审计失败503 `DISCUSSION_CONTENT_UNCERTAIN`，只读核对，不自动重试/回滚。预检过期409 `DISCUSSION_CONTENT_CHANGED`；每请求至多一个原生PATCH，不操作任何refs、标签/负责人/里程碑或review端点。
- 审计只记录repo/actor和类型/编号/非原子标记，不存标题、正文、令牌；审计失败不能返回确定成功。原生实测作者降为read后仍可编辑自己的Issue/PR，read非作者403，closed Issue可编辑、其它metadata及Git refs保持，错误If-Match仍201且实际改动，非CAS。

## 验证范围

两模块共22项新增服务测试（含多情形循环），完整785服务测试/构建通过。新管理API没有UI；真实OAuth/现有详情展示和总浏览器回归的最终结果见本轮 `docs/evidence/2026-11-11-b-issue-milestone.md`，不能把API-only后端或明确拒绝子集当全F06/F08完成。
