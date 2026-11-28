# R04 PAT 生命周期与迟到更新修复

2026-11-25。门户基线 `95c727e472dbcce44191d27209c4b30c20b93c92`，新原生 clean `28b866fc26e74af0fae0a7de38b49a113e1bef0a`，44 补丁精确顺序重放 tree `a51b21a204e94ab231af38898ce51f097fe1cf57`。
独立 binary SHA256 `43b808f4f34484d2f73feb42421c3bba115cd9f86f40f3bd8a4eb9ad69f041ad`（114620928 bytes，Go1.27.4，sqlite/sqlite_unlock_notify，CGO0，VCS modified=false）。旧原生 `3ed5d29`、43 补丁及冻结制品未改。

本批完成 A2 的原生本人 PAT 顺序生命周期/实际 REST 与 Git HTTP 读写及重启验证，并修复真实发现的迟到模型更新缺陷；不签完整 R04.1、A10/A11 最后候选回归或生产拓扑。原件仅在 ignored `.runtime/r04-pat-runtime-20261125`；[SHA256 索引](r04-pat-runtime-20261125-artifacts.csv)保存源码、命令、日志、失败、构建与私有材料摘要清单，不跟踪凭据/DB。

## 缺陷、最小修复与证明边界

原 `UpdateAccessToken` 仅按 ID `.AllCols().Update(t)`。真实 SQLite 模型交错：先读旧认证快照→再生提交→迟到使用时间更新，恢复旧 hash/salt，旧 PAT 又可查询而新 PAT 失败。有效 RED `late-usage-red` exit1 保留，不用顺序 HTTP 成功掩盖。

补丁0044只增加 `uid=? AND token_hash=?` 更新条件，保留原正常 Name/更新时间契约；旧快照不能覆盖轮换后的凭据，也不插入被删除记录。增加再生/删除后迟到更新及当前所有权测试。零匹配不是新的授权证明；已经完成授权并派发的 I/O 仍遵守既有边界。本证明为确定性模型交错，**不是网络屏障并发验证**。

| 命令 / 最后退出 | 结果 |
| --- | --- |
| late-usage-green / 0 | 同一再生 RED 转绿，删除不复活、错误 owner 不更新，正常更新及无关 PAT 保留 |
| native-related-full / 0 | 8 个完整受影响包，134 顶层/332 通过事件，0 失败；第9包 routers/api/v1/user 编译但无测试，不计为测试通过包 |
| native-fmt / **2**；native-fmt-cached / 0 | 首次 GOPROXY=off 缺 formatter 的失败保留；改用既有本机缓存文件代理后 fmt 通过，无新增依赖 |
| native-lint / 0；native-build / 0；native-binary-metadata / 0 | Linux 受影响 model/auth lint 0 issues；独立新 binary，绑定 clean 28b866f；Windows SQLite 临时文件清理告警保留 |
| export-pat-cas | 全44补丁从基线6b5abfce顺序 check/apply，精确 tree；0044 SHA256 `4b6575b67c1c1608818d94e901c67b9111bef9e186416c79694e2f9f6cbdc68a` |

## 真实协议验证

使用新隔离原生 DB、普通双账号、本人原生 Web 创建 PAT；不经门户代理敏感表单。writer=`read:user,write:repository`、reader=`read:repository`、user-reader=`read:user`，另一账号独立 user-reader。未创建管理员/全权限 token。两门户真实原四scope OAuth 登录作为对照。

- REST 最小权限允许/拒绝、repo reader 分支写403、user-reader 不得创建更广 token403；本人 Web 创建私有惰性文本仓库，不运行项目代码。
- 真正 `git ls-remote`/clone 接受 repository PAT，user-only 拒绝；实际 reader push 拒绝、writer push 成功，拒绝分支不存在。
- 原生再生保留 ID/name/scope，只显示一次新值；旧 REST401、Git read/push 拒绝，新 REST/Git read/push 成功，未扩 issue scope。
- 本人撤销后，旧值与再生值 REST401、Git read/push 均拒绝，无拒绝分支；其它 PAT、另一账号、原生登录及两门户 protected profile200，grant 元数据不变。
- 错误 Origin / cross-site Fetch Metadata403；他人再生与不存在均404，他人删除维持既有 JSON200+error flash，凭据/状态/审计不变，不把该200称为成功删除。
- `verify-pat-cas` / 0；实际停进程并新 PID 重启后 `verify-pat-cas-restart` / 0，旧/新已撤销值仍拒绝真实 REST/Git读写，对照仍可用；未重复再生或撤销。

## 保留的夹具失败与连续性

| 运行 / 退出 | 失败及续行 |
| --- | --- |
| setup-pat / **1** | 原 API 创建仓库还要求 write:user，正确403；不扩 scope，改本人原生 Web 创建 |
| setup-pat-continued / **1**；setup-pat-final / 0 | Web 实际成功303而非猜测302；只读核对后继续，不重放创建 |
| verify-pat / **1**；verify-pat-continued / 0 | 表层 ServerError 被共同 mapper 转404，纠正猜测500；使用已拒绝请求原件，不重复实际变更 |
| setup-pat-cas / **1** | 新候选四 PAT/仓库已成功创建，继承 empty-hooks 目录触发 EEXIST；续行复用既有结果 |
| setup-pat-cas-continued / **1**；setup-pat-cas-final / 0 | 实际 Git writer push 已成功；保存 child receipt 与旧文件重名 EEXIST。最终仅只读核对既有 native log403、无扩权token、已写/拒绝分支、门户状态，未重复 push/创建 |
| pat-cas-restart | 首次非交互 runner stdin EOF 自动退出，启动/停止回执保留；另以交互 runner 启动后才执行并通过重启联验 |

原生再生无独立既有审计事件；删除审计仍是现有 best-effort，不承诺 PAT 写入/审计原子，也不等同会话族同事务审计。

## 保全与剩余出口

- 最终复核16旧索引/1343唯一冻结制品长度摘要不变，1096产品源不变，旧/新原生工作树均clean。
- 41实际私有值（含PAT、cookie、OAuth、密码与原生配置密钥）对143公开材料及门户DB/sidecar扫描零命中；私有文件/原生DB/config只存摘要。Web页面响应含一次性token的原件仅在private/。
- 自建4860/4861/4862监听全停；不操作其它实例，不修改旧冻结runtime，不push/main合并/生产部署或开关。
- A3 TOTP/恢复码、A4 WebAuthn、A1/A5/A6/A8剩余边界、A10相邻业务链、A11最终标准门禁及A12独立交接继续保留。共享原生认证已变更，A9旧候选证据不冒称新候选回归，最终须重跑。
- 本批未改门户产品源，不冒称重跑最后标准npm/type/build/浏览器；历史原生及浏览器失败不消除。45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，R04.1保持IN_PROGRESS。完整阶段通过后才审查集成并正常同步main，生产启用另需授权。
