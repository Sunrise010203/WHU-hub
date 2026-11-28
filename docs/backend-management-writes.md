# 协作剩余写入：Release、组织、通知与跨 Fork

2026-11-10 补充。用户批准截图中的四项剩余能力，并确认组织范围包括组织/团队创建、邀请/移除、角色调整、仓库绑定。本批是实现与作者隔离验证，**不是生产部署或 A/C 非作者签收**。历史只读交付记录保留；最新验证见 [本批证据](evidence/2026-11-10-management-writes.md)。

## 配置和授权

四个开关独立、默认 `false`，只用于 Gitea；Demo 不模拟成功。开启写入而未开启对应基础读取会拒绝启动：

| 写入开关 | 必需基础开关 | 新登录授权变化 |
| --- | --- | --- |
| `WEB_RELEASE_PUBLISH_ENABLED` | `WEB_RELEASES_ENABLED` | 沿用 `write:repository` |
| `WEB_NOTIFICATION_WRITE_ENABLED` | `WEB_NOTIFICATIONS_ENABLED` | `read:notification` **替换为** `write:notification` |
| `WEB_ORGANIZATION_WRITE_ENABLED` | `WEB_ORGANIZATION_READ_ENABLED` | `read:organization` **替换为** `write:organization` |
| `WEB_FORK_MERGE_ENABLED` | `WEB_FORK_DIFF_ENABLED` | 沿用 `write:repository`、`write:issue` |

基础精确四 scope 是 `write:user write:repository write:issue read:organization`；仅通知读取开启时追加 `read:notification`。四项全开时精确五 scope 是 `write:user write:repository write:issue write:organization write:notification`。不申请 all/admin/sudo，不同时申请重复的 read/write scope。旧会话不会自动升级授权，需重新登录；授权回调必须与当次请求的精确集合一致。

`GET /api/portal/v1/write-capabilities` 需要登录，返回布尔值 `{releasePublish,notificationRead,organizationWrite,forkMerge}`。其中 `notificationRead` 专指**标为已读写入**，不表示通知列表可用。Demo 全为 false；能力标志不是本次写入授权凭证，服务端仍重查权限。

所有下列 POST 都需当前会话、Origin、CSRF、`confirm:true`，拒绝未知 query/body 字段；全局维护模式阻止写入。私有读取不缓存，身份变化/登出清除前端私有数据。写入不自动重试；派发后的错误保守标为结果不确定，界面跨刷新锁定原操作，提供只读核对及人工确认，不自动回滚。

本机 `scripts/a04-local-server.ts` 显式启用四项及持久邀请库，**仅为已有本地验收 profile**。本批没有修改真实 `.env`、重启现有服务或部署生产。`WEB_REPOSITORY_IMPORT_ENABLED=false` 保留，导入仍待部署出网/配额等验收。

## Release 正式发布

`POST /repos/:id/releases/:releaseId/publish`（下文均省略 `/api/portal/v1`）输入：

```json
{"expected":"[17,\"v1\",\"正文\",true,false,1,\"alice\",\"v1\",\"完整标签对象SHA\",\"完整提交SHA\"]","confirm":true}
```

`expected` 必须是 `releaseObservation` 的规范 JSON：`[id,name,body,draft,prerelease,author.id,author.login,tag.name,tag.objectSha,tag.commitSha]`。只发布已存在标签上的现有草稿；再次核对完整观察、标签、写权限、归档与单元状态后，向原生发送一次 **`PATCH {draft:false}`**。200 返回已发布 `RepositoryRelease`，并读取原目标确认内容/标签。

不创建标签、不编辑正文、不管理附件、不删除 Release。原生 Release/标签接口**没有 CAS**：预检和读回不能阻止发布窗口内别人修改正文、标签或附件；现有原生附件也可能随发布公开。不能宣称不可变或“仅公开观察到的字节”。并发检测异常或派发结果不明返回 `409 RELEASE_PUBLISH_UNCERTAIN`，发布可能已生效，只能核对同一 Release/标签；不得换名重发。

## 本人通知标为已读

2026-11-13守卫修复：整次操作现在绑定同actor/token/排序后的精确grant，每次当前身份及仓库授权返回都复核；同用户中途更换凭据或切换到另一个受支持profile也不能继续原确认。读取当前主题前及最后仓库复核时要求对应Issue/PR单元明确开启（PR只看PR单元，不因Issue别名要求Issue单元）。关闭422、未知502，派发后才发生的变化仍按原未知409且不重试；归档本身不禁止本人已读状态。无新增scope/开关/UI，旧路由和返回类型不变。[本批验证](evidence/2026-11-13-notification-write-guards.md)不等于原生通知CAS或原子撤权隔离。

`POST /notifications/:id/read` 输入 `{expected:PortalNotification,confirm:true}`，`expected` 为列表中完整的 `{id,repoId,kind,number,title,state,unread,updatedAt}`。服务器通过当前用户原生 thread GET 证明接收者，复查仓库身份/可读性、受信主题 URL、当前 Issue/PR、完整观察，再只 PATCH 该 thread 的 `to-status=read`。200 返回核对后的通知。

无批量写入、无浏览自动已读、无邮件。原生会在标记时更新 `updated_at`，且**没有通知时间戳 CAS**；与标记并发的新事件可能被原生一并标记，不能当作冻结事件的阅读回执。读回要求同主题/状态且 unread=false、时间不倒退。未知结果 `409 NOTIFICATION_WRITE_UNCERTAIN`；界面恢复只读 all 第一页，找不到不代表未发生。

## 组织与团队

入口 `/organizations?manage=1[&org=账号]`。组织读取/管理均通过原生 `is_owner` 验证，普通团队 admin/can_write 不等于组织所有者。仅创建私有组织和私有基本团队。Owners、高级/公开/全仓库团队、有创建组织仓库权限或不支持的自定义单元映射只读，不覆盖其设置。

| 接口 | 输入 / 返回 |
| --- | --- |
| `POST /orgs` | `{login,name,confirm}` → `{id,login,name}` |
| `GET /orgs/:org/manage` | `{org:{id,login,name}}` |
| `GET /orgs/:org/manage/teams\|members\|repos?page=1` | `{items,page,hasMore}`，每页20，无总数/快照 |
| `POST /orgs/:org/teams` | `{name,permission:read\|write\|admin,confirm}` → `ManagedTeam` |
| `GET /orgs/:org/teams/:teamId/members\|repos?page=1` | `{team,items,page,hasMore}` |
| `POST /orgs/:org/teams/:teamId/role` | `{revision,permission,confirm}` → 更新后的 `ManagedTeam` |
| `POST /orgs/:org/members/role` | `{login,userId,expectedRole:member\|owner,role:member\|owner,confirm}` |
| `POST /orgs/:org/members/remove` | `{login,userId,confirm}` → `{removed:true,id,login}` |
| `POST /orgs/:org/teams/:teamId/members/remove` | `{login,userId,revision,confirm}` → 同上 |
| `POST /orgs/:org/teams/:teamId/binding` | `{repoId,revision,bound:boolean,confirm}` → `{teamId,repoId,bound}` |

`ManagedTeam` 为 `{id,orgId,name,permission,revision,editable}`；revision 是团队设置的规范 SHA-256，不是原生事务/CAS。原生 scoped team 可能省略 organization，需在该组织团队分页中证明归属（最多20×50），否则拒绝。支持原生 `units_map` 权限表示。

不能改变自身所有者身份；其他 owner 先明确降级，之后才能移除。移出唯一团队时原生可能同时撤销组织资格。角色升为 owner 授予全组织管理能力。绑定只接受当前组织拥有的非归档仓库，解除不删仓库，不撤销其它团队/个人授权。原生多请求间没有组织设置锁，读回不保证捕捉所有并发往返变化。派发后异常 `409 ORGANIZATION_WRITE_UNCERTAIN`，先只读核对成员/角色/绑定。

### 邀请：接受与授权分离

原生缺少可用邀请 REST 接口，故本批实现门户 **发出邀请 → 对方接受 → 发起邀请的当前 owner 再明确确认加入**。不是把直接加人伪装成邀请，不发邮件，不持有后台管理员/OAuth 凭据。

| 接口 | 输入 / 结果 |
| --- | --- |
| `POST /orgs/:org/invitations` | `{teamId,revision,login,confirm}` → `OrganizationInvitation` |
| `GET /org-invitations?view=received\|sent&page=1` | 仅本人的收件/发件，每页20；发件重查 owner |
| `GET /org-invitations/:invitationId` | 仅原收件人或仍为 owner 的原发件人 |
| `POST /org-invitations/:invitationId/accept\|decline\|cancel\|apply\|reconcile` | `{confirm:true}` → 当前邀请 |

邀请含 `{id,org,team,issuer,recipient,state,createdAt,expiresAt}`，按稳定用户 ID/login、组织 ID 和原团队 revision/权限绑定。有效期7天；每位发件人至多1000个活跃邀请；同组织/团队/收件人只允许一个活跃邀请。过期 pending/accepted 不再接受或派发，须取消旧邀请后重邀（不自动放行）。已应用的邀请是历史记录，当前成员资格仍以原生为准。

SQLite 状态：`pending → accepted → applying → applied`，另有 `declined/cancelled/uncertain`。接受仅记录同意，不写原生成员；apply 仅原发件 owner 操作。**先持久化 applying，再派发一次 PUT**；崩溃/断连保持 applying/uncertain，禁止重放/取消后再授予。reconcile 只读当前成员：在原团队且 revision 未变才可标 applied；否则仍停在待核对，需人工处理。关闭开关不撤销已授予权限。

### 持久化、备份和回退

- 生产开启组织管理必须显式设置绝对、持久的 `ORGANIZATION_DB_PATH`（禁止内存/相对路径）；开发默认 `.runtime/organization-invitations.sqlite`。文件绑定配置的 Gitea origin，不能混用其它实例。
- 文件含私有账号/团队邀请信息，限制服务账号访问。数据库不存访问令牌，但也不能公开备份。
- **现有离线备份脚本没有自动纳入本库**。启用前须扩展实际备份/恢复清单，并演练：停止门户及所有写该库的进程，保存 DB 和存在的 `-wal`/`-shm` 文件；不要在运行中只复制主 DB。恢复到同一原生实例及一致时点，核对原生成员与 applying/uncertain，不自动重放。
- 本批仅验证 SQLite 重启后状态持久和 origin 拒绝，不代表生产灾备演练、跨多实例调度或容量验收。
- 回退：关闭四写入开关、重启门户、按剩余读配置重新登录；保留邀请库与审计。不要回滚原生已发布版本、权限/通知或合并提交来假装撤销。

## 跨 Fork 合并

`POST /repos/:id/pulls/:number/fork-merge` 严格输入 `{headRepoId,baseSha,headSha,baseBranch,headBranch,method:"merge",confirm:true}`。200 返回 `{merged:true,number,baseRepoId,headRepoId,headSha}`。

独立默认关闭的路由，**不放宽旧同仓库 merge/review/state guard**。`4727724`于2026-11-18局部冻结通过，支持真实父链内Fork到所选原始/中间目标，至多16个中间仓库逐ID证明parent/同可见性及当前read；非归档、目标write，不能用目标owner身份替代源/中间read或自动加人。绑定原actor/token/精确支持grant/origin及完整已观察仓库incarnation/权限、准确原生PR ID/作者/分支/完整SHA，guard后再复核才派发。45定向、3262服务/377相关、真实OAuth9及旧完整链30通过；实际5次POST中3明确成功、1应用后未知、1原生405未知且只读确认未合并，不将未知算成功；详见[R01唯一摘要](evidence/2026-11-17-r01.md)，不代表完整R01.6或生产启用。

只使用普通 merge，发送原生 `head_commit_id`（原生原子来源校验）、`force_merge:false`、`merge_when_checks_succeed:false`、`delete_branch_after_merge:false`。目标 base SHA 是预检，**不存在原生 base CAS**；目标可按原生保护和合并策略推进，不承诺观察 base 上的不可变快照合并。成功须读回准确原PR merged/closed、固定merge_commit_sha及普通双父/第二父为所选来源head、目标实际branch和来源原branch，最终完整父链仍授权。原有ID/hash-only合并事实审计后再终检，不把已写入审计当200回执保证。

仅合并POST本身的明确原生409返回409 `FORK_MERGE_REJECTED`；传输/后续读回409/权限或身份变化/审计异常均沿用409 `FORK_MERGE_UNCERTAIN`，可能已经合并，不将其说成拒绝或成功。只派发一次，始终只读核对原PR，不重试或回滚/补偿。此旧合并未知错误契约与其它入口503未知不同，调用者须按code展示不可重发语义。

仍不开放跨 Fork review 写入、自动同步或删除来源。原生保护保持不变；验收使用独立账号的原生审核，而不是弱化规则让测试通过。
