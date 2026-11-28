# R04 门户共享会话真实运行检查点

2026-11-25。门户候选 `4e08c31cb5685d13b673ca890c2ae092f1d51e04`；原生仍 clean `3ed5d29ab19e0e4d3bd95b67caab8adb43781af2` / 43 补丁，复用精确冻结 binary SHA256 `aeb5074052bb454ab5f2a9e53c2f7a4dcae9c4f02356757d44c7229df494a586`。

这是 R04.1 门户计划 Task4 的局部真实联验，**不是完整 R04.1、A11/A12 或生产签收**。未改产品源码、原生补丁、生产配置或 scope，没有 push 中间检查点。

## 真实运行与证明范围

新建隔离原生 DB、普通非管理员双账号和本人原生 Web OAuth 应用；原生实际 db session provider、两个独立 OS 门户进程共享本机私有 SQLite。材料仅在 ignored `.runtime/r04-portal-session-runtime-20261125`。门户使用未修改的 createApp 和真实原生 token/currentUser；不是 Demo、seed 目录记录或受控身份响应。

每次实际 OAuth 请求均精确 `write:user write:repository write:issue read:organization` 与 PKCE S256，经过本人原生密码/remember、真实 authorize/grant/callback/token/introspect。共 36 次门户登录产生 36 行目录记录；只核对夹具，不增加业务目标数。最终 owner 34 行（30 revoked、4 未过期记录）、other 2 行保持；崩溃前 active 行不代表节点在线或凭据可恢复。

| 证据 / 最后退出 | 实际结果 |
| --- | --- |
| initial-oauth / 0 | 双门户同账号及无关账号真实登录；跨 boot 列表一致，错节点 cookie 不能恢复凭据 |
| cross-revoke-continued / 0 | 单个远端撤销使受保护 profile/sessions 拒绝；重复终态不新增成功审计；他人/不存在 404，缺确认 400、跨 origin/错误 CSRF 403 |
| 同上 | 另做 21 次真实 OAuth，使 owner 22 条 active 分页 20+2；发起记录在第二页，revoke-others 实际选中 21 条，全部旧 cookie 拒绝，无关账号不变 |
| 同上 | 当前撤销清 cookie，旧身份拒绝；另一真实本人 witness 只读看到原 ID revoked |
| runtime-faults / **1** | 审计 INSERT 实际 ABORT、另一 SQLite 连接持 BEGIN IMMEDIATE 锁、格式 version=2、元表实际缺失四项拒绝/回滚通过；随后 Windows EBUSY 阻止 rename 活跃 DB，脚本停止，非全绿 |
| lost-response / 0 | 延续原有效会话；一次性 loopback 传输门收到真实撤销响应后，在向客户端发送响应之前断开。客户端实际网络失败，仅一次派发/一个新审计；另一会话只读核对终态，目标旧身份拒绝 |
| gated-race-second / 0 | 同一冻结原生临时监听 4864、origin 仍 4860；透明代理只暂扣真实 currentUser 的实际 200 响应，不生成/改写身份。等待中另一门户撤销提交，释放后目标 401，未派发仓库读取，只读核对 revoked |
| 同上 | revoke-others 事务前完成的真实登录被终结；提交后独立完整 OAuth 可建新 ID，不算复活 |
| crash-restart / 0 | 逐个强制终止已核对归属的门户进程、启动新 boot；即使目录原行 active，旧 cookie 仍 401，未崩溃节点凭据保持。两账号新 OAuth 正常，原 revoked 记录跨双重启保留 |

目录故障 503 不清本地凭据或签发替代 cookie；恢复后原有效凭据可用。审计 ABORT/忙时目标未撤销、成功审计数不变。实际丢 HTTP 确认是传输故障，**不是冻结 HTTP 驱动内部 COMMIT 确认注入**；内部 COMMIT 未知仍只由前批内核/受控 HTTP 测试证明。

## 失败与夹具修正（原件不覆盖）

1. cross-revoke-native exit1：脚本误要求匿名 `/me` 也返回 401；既有契约为 200、user:null，受保护资源必须 401。保留原断言/输出，新 continuation 先核对原目标终态、本人/无关身份和匿名语义再继续；未改产品或重放原成功撤销。
2. runtime-faults exit1：Windows/Node SQLite 打开的主文件被 OS 以 EBUSY 阻止 rename；原文件未变、未绕过锁，**未签 live missing-path/inode replacement 门禁**。后续 lost-response 单独继续，不把四项先行通过写成整脚本成功。
3. gated-race 首轮 exit1：撤销和迟到身份拒绝断言已执行，但随后只读 body.status 为 undefined；当次缺完整状态/响应，不能断言唯一根因或称无害抖动。原写不重放，恢复原生后对原 ID 只读得到 200/revoked。第二次用全新会话重做确定性屏障、增加完整只读结果记录，最终通过；两轮保留。
4. 元表缺失故障用 ALTER TABLE 往返，SQLite 在 sqlite_master 给元表名加引号，已非精确原 schema；独立 reopen 实际 exit1。仅在隔离 DB 事务内恢复权威 CREATE TABLE 字符串与全部原 meta 值；不改产品验证器/绑定/终态/审计。再次 reopen exit0、随后真实双进程重启通过，保留清理前后 SQL/退出结果。
5. 早先应用创建断言误把五份 built-in app 算作本人创建失败仍保留；只读核对一份本人应用和五份 built-in，更正未重复 POST。

## 保全、隐私与进程终态

- 14 份既有 R04 索引共 1135 个唯一路径重新核对，零缺失/变化；原生 clean，门户 server/shared/src/tests/scripts/public/package/lock 对 4e08c31 diff exit0。本批未重新构建/跑 Go 或标准服务/浏览器套件，复用上一接线门禁，不伪报新 A11。
- 目录与实际可用 sidecar 对 147 个唯一真实 cookie/CSRF/client-secret 字面值扫描零命中；schema 仅身份证明/时间/终态/最小审计。未保留的内存 access token 不能声称做了字面值扫描；不替代 Windows ACL/跨主机能力。
- 私有材料 hash 清单仅在 ignored；公开索引只冻结其 hash。DB、native credentials、private OAuth/cookie、原始日志/HTML不入 Git。见[制品索引](r04-portal-session-runtime-20261125-artifacts.csv)。
- 新门户与第二轮门控原生正常 exit0；两个原门户为有意 crash，旧原生为有意重启。核对两个空闲旧 supervisor 的精确命令/无子进程后仅清理它们。最终 4860/4861/4862/4864 无监听，不影响其它实例。

## 仍需完成 / 接续

A7 在上述隔离本机拓扑的真实双进程/OAuth/分页出口已验证；A8 仅覆盖本批列出的真实故障、屏障与崩溃子集。真实字节损坏、Windows 活跃路径替换受锁限制、完整 COMMIT 未知等剩余边界不由本批代签。

继续同一 R04.1：先原生指定 grant 撤销的两门户/旧 access+refresh/REST+Git 与无关 grant/账号保持（A9）；再原生普通轮换产品消费者、完整账户 A1–A4、其余 A6/A8/A10 与最后 A11。PAT/TOTP/WebAuthn 仪式不能用安全链接或 helper 代替。浏览器既有 8 项失败/5 项条件跳过保留。A12 真实页面/HTTPS/cookie/黏性路由/ACL/provider/灾备由 A/C 独立签收，非作者代签。

45 目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全 B goal active。完整验收阶段才按用户授权正常集成、同步 GitHub main；本检查点仅本地，不部署/启用生产，不扩大学校 SSO、scope 或资源授权。
