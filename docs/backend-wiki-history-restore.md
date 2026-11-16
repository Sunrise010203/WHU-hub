# Wiki 固定历史正文与显式 Git 恢复

本地冻结验收与失败保全见[R00唯一摘要](evidence/2026-11-17-r00.md)；95→96仅计一个当前页历史正文/恢复闭环，不是完整Wiki或全B。

## 范围与前提

为**当前仍存在**的受支持 Wiki 页面读取完整有界历史中的某次固定正文，并将其恢复成一个新提交。不回退分支、不删改既有历史，不是删除页恢复、安全更名、任意 ref/文件访问或完整 Wiki/F13/全B。学校统一登录排除；无新 UI、数据库、依赖或 OAuth scope。

旧原生 REST `wiki/page/:name?ref=...` 会忽略 ref，不能作为历史正文来源。本能力使用当前 OAuth 身份访问服务端固定推导的 `.wiki.git` GitHTTP；不用宿主原生仓库路径读写产品数据，不使用后台 owner 凭据。原生 API 仍为当前身份、项目/Wiki权限和当前页面/完整按页历史的权威，Git 对象为所选历史字节的内容寻址来源。

- `WEB_WIKI_HISTORY_BODY_ENABLED=false`，依赖 Wiki read 和 `WEB_WIKI_HISTORY_ENABLED=true`。
- `WEB_WIKI_HISTORY_RESTORE_ENABLED=false`，另依赖历史正文与 `WEB_WIKI_WRITE_ENABLED=true`。
- 受限 Unicode 读取/写入仍分别需现有 Unicode read/write 开关；不由本能力隐式开启。
- 可选 `WEB_WIKI_GIT_PATH` 为绝对可执行路径，默认 `git`；运行环境须支持 Wiki GitHTTP 和实际 advertised filtered fetch。普通仓库支持不代表 Wiki remote 支持。
- 原四个精确 scope；读取当前 read，恢复当前 write 且非归档。Wiki必须启用、内部且单元信息明确，当前项目 ID/owner/创建时间/可见性/权限与凭据绑定。生产开关批准清单不扩张。

### 原生目录限制（2026-11-17）

Gitea28.2.0 的 Wiki 详情可读取 `100755` 文件，但目录会遗漏它。若目录与总数或当前目标无法完整对应，历史正文与恢复均失败关闭，不能仅因 Git 能读取就绕过目录资格。Git 驱动保留当前普通文件 mode 的校验不等于本环境已交付可执行 Wiki 文件恢复。空正文用独立 `100644` 夹具验证；可执行文件夹具只验证拒绝，不冒称成功。删除页、附件和安全更名仍属 R03.4。

## API

前缀 `/api/portal/v1/repos/:id/wiki/pages`，无 query；GET/HEAD拒绝正文/传输正文标记，响应 `no-store, private`，POST沿用 session/Origin/CSRF/维护守卫、64KiB请求体上限。

`GET /:name/history/:commitSha`：先从既有 `GET /:name/history` 选择完整非零小写40hex SHA。该 SHA 必须属于**这个当前页面**的完整按页历史，不能引用兄弟页、普通仓库、任意对象/表达式或已删除页。自动 HEAD 不返回正文，但执行相同授权和证明。

返回：`{name,title,commitSha,body,currentCommitSha,wikiHeadSha,revision,nonAtomic:true,historyRetained:true}`。正文为所选提交的原始有效 UTF8，保留CRLF/空白，允许空正文，最多32768字节；不解释 Markdown/HTML、不加载资源。不返回作者/邮箱、Git URL、克隆凭据或其它文件内容；用户自己写入正文/提交说明的个人信息并不承诺自动脱敏。

`POST /:name/history/restore`，body 精确为：

```json
{
  "commitSha": "所选40hex历史SHA",
  "expectedRevision": "本人刚读取该历史正文所得64hex revision",
  "confirm": true,
  "nonAtomic": true,
  "confirmHistoryRetained": true
}
```

不接收替换正文、ref/branch/path/URL、name/title/更名、作者或凭据。revision绑定actor/token/精确grant、项目incarnation/当前权限、当前目录/页面/完整历史、所选commit/blob、Wiki HEAD/ref/tree与原文字节，不可跨actor或跨版本借用。相同正文422、过期409；新增提交会超过100条可读历史时写前413拒绝，避免自己写入后立即超出读取范围。

成功：`{name,restoredFrom,baseSha,commitSha,treeSha,nonAtomic:true,historyRetained:true}`，不再复制正文。恢复只改同一 canonical 文件，使用**当前写入者**原生身份创建新提交，不冒充历史作者，不恢复原标题/旧权限/旧文件mode或其它文件。

## 证明与 Git 写入

1. 复用当前 Wiki完整有界目录与按页历史（各最多100项、每轮最多6窗口、到空页并精确核对计数、双轮稳定），当前页必须存在。再次读取页/历史，拒绝不一致/部分集合/兄弟页SHA。
2. URL仅由受信 origin 与当前 owner/repo ID对应名称推导，禁止重定向和外部凭据来源。认证 `ls-remote --symref HEAD` 发现真实 Wiki HEAD 分支，不猜 main/master，不接受调用方 ref。
3. 隔离 bare Git filtered depth1 fetch当前head和已获资格的所选完整SHA；核对fetch结果、tree/blob对象与内容hash。完整递归树含目录少于1000项；对应固定文件为 `encodeURIComponent(logicalName)+'.md'`，不是未经编码的Unicode路径，也不二次decode。目标仅普通100644/100755文件，链接/子模块拒绝。
4. 读取blob前先核对size，严格UTF8/控制字符/32768字节预算；当前文件字节必须等于原生当前正文。所选旧blob只返回该固定路径的字节，不开放遍历。原生复核后再次观察Wiki HEAD/ref，变化丢弃已加载正文。
5. 恢复重新完整推导同一revision，在当前树上只替换该文件blob、保留当前mode，生成唯一父为已证明head的正常child；diff须精确一文件，所有其它tree项不动。实际push前再完整重核并记started审计，只发一次精确旧SHA的lease push。
6. 成功后再次证明原生页面名/原标题/新正文/last commit、Git head/tree/mode、完整按页历史恰好增加新提交且保留原序列；最终授权和审计后才返回。普通仓库Issue/PR/refs不属于写目标。

隔离进程复用既有防外部配置/hooks/attributes/代理/重定向、凭据不进URL/参数、Git进程总60秒及2MiB输出预算，仅删除自身临时目录。不checkout、不执行用户源/钩子/子模块/过滤器；上述预算不是完整传输pack/磁盘配额、整体HTTP deadline或全站限流/生产容量承诺。

## 冲突、未知和安全边界

- 已证实的旧head lease冲突或原生Git拒绝409，无覆盖/自动补偿；由调用方重新只读核对并重新选择。
- push已派发后无法确认、成功push后原生/当前授权/回读/审计失败为 `503 WIKI_RESTORE_UNCERTAIN`。可能已应用，**禁止自动重试、反向恢复、重建目标或补偿提交**。仍有权限者独立核对当前页面、head和提交父链；不能把未知当“肯定没写”。
- 审计 `wiki.restore.started/completed/uncertain` 只有repo/actor ID及 `nameHash/baseSha/selectedSha/commitSha`，attempted child为真正候选SHA，不是旧head；不存页名、正文或凭据。started不是已写入证明。
- 精确lease保护这个Wiki ref，不把原生权限/Wiki单元、HEAD符号指向、API审计和Git变成跨系统原子事务，不阻止其它原生写通道随后继续写。最终观察后仍有窗口，`nonAtomic:true`不应省略。
- 历史正文仍存在Git中，恢复增加历史而不擦除内容。无法读取的页面或缺失对象不以缓存、旧副本或管理员代办绕过。
- 旧基础 Wiki REST编辑/创建/删除仍沿原契约的非CAS策略，不能因本恢复新增lease就声称旧写通道全部原子化。安全更名旧路线NO_GO不因此解除；删除页/跨更名历史、附件、完整大Wiki与新UI仍未交付。需A/C非作者、真实Git/filter/ACL/负载/隐私及生产签收。
