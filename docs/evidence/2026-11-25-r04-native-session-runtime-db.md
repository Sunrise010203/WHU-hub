# R04.1 DB provider 双实例真实运行局部证据

2026-11-25。继续 Task4，**不是 R04.1、A5/A6、全 B 或生产验收**。本批没有产品源码改动，不将运行夹具或请求数计为业务目标完成。

## 身份与隔离

- 原生仍为 clean `3ed5d29ab19e0e4d3bd95b67caab8adb43781af2`，0038–0043 补丁序列不变。本次没有重新构建或替换旧制品；逐 hash 核实后复制上一批精确 binary，新目录 binary SHA256 仍为 `aeb5074052bb454ab5f2a9e53c2f7a4dcae9c4f02356757d44c7229df494a586`。
- 只读复用上一批 frozen static，并逐文件核对全部1718项。不是新 build 或另一版本的前端；原生产品测试沿用该 clean 提交的已冻结结果，本批不宣称重新跑过全原生/门户测试。
- 全新隔离 SQLite DB370、真实 `VirtualSession → DBProvider`，持久 marker ID1/version1；共享 DB/session、每进程独立队列及 issue-index，127.0.0.1:4821/4822。SSH、注册、Actions 禁用，仅此夹具启用强制模式；HTTP/cookie-secure=false，不代表 C 的 HTTPS、ACL、多主机或生产签收。
- 两个普通测试账号及一个仅用于真实 impersonation 边界的管理员；没有学校 SSO、外部资源、身份 scope 或生产变更。迁移及三次原生 CLI 建号均退出0，密码/密钥、INI、DB、cookie 状态仅留 ignored runtime。
- 两个原生进程 PID59700/59676，停止后以新 PID54036/64924 启动。四个独立 Chrome 上下文经缓存 Playwright CLI 使用实际 snapshot refs；故障注入与请求竞争使用 CLI run-code 或真实 HTTP，未用 mock 登录。

## 真实运行结果

| 场景 | 实际结果与范围 |
| --- | --- |
| 密码与 remember | owner 向两进程分别完整密码登录，获得不同族；另经真实原生 HTTP 密码+remember 创建21个分页目标，不直接插入族或伪造认证证明 |
| 丢 HTTP 确认 | 实际 owner 撤销 POST 只派发1次，`route.fetch` 收到原生303后丢弃给浏览器的响应，观察 `net::ERR_CONNECTION_RESET`；随后 GET 状态200读回 revoked、private/no-store，无写重放。**这不是丢 DB COMMIT 确认** |
| 实际迟到 provider 写 | 独立 Go helper 从当前原生包初始化实际 DBProvider，读取撤销前真实 cookie 的 store/proof并等待 stdin barrier；撤销提交后调用该 store 的真实 `Release()` 成功。前后目录 proof 均拒绝，浏览器旧完整凭据访问进程2仍转登录；不是手写 SQL 更新，也不称暂停了原生 handler 内部 |
| 分页外其它撤销 | 页面1实际显示20族，页面2显示两个（含当前族及一个其它族）。从页面1真实确认并提交“其它”，撤销全部21个其它 active 族，当前族虽不在页面1仍保持。单条审计 count21，owner remember 仅剩当前1条；页面2目标恢复原状态后，remember-only和完整cookie均被拒绝；本人状态200 revoked/no-store |
| impersonation | 管理员实际 POST `/-/admin/users/1/impersonate`200；列本人会话、撤销owner具体族及“其它”均403。原生 GET logout303退出代入后，管理员原族仍200 active；普通other读/写owner均404，自身200 |
| 同 token 双实例竞争 | 同一真实 remember 同时向两个运行进程 GET login，实际响应303/200；保护页只有一个200，另一个303登录。原族 generation 只从1到2、没有新建族；随后撤销原族后赢家 cookie 也被拒绝。不是数据库调度全覆盖证明 |
| remember 与撤销 | 分别执行 revoke-first、restore-first和同时派发。前者generation1、后者成功恢复到2后再撤销、同时派发本次观察到generation1；三者最终 revoked、关联token0、各审计1条，旧/轮换cookie均不能访问保护页。不将同时派发冒称控制了事务锁的交错顺序 |
| 实际写事务失败 | SQLite `BEFORE INSERT user_session_event` 触发器在真实撤销事务末尾 ABORT，原生POST500/no-store；族终态、remember删除、审计及actor mutation全部回滚。移除夹具触发器后只读状态仍active，目标可认证；原失败POST未自动重放 |
| 权威 marker 读失败 | 在此独立 DB 临时 rename marker 表，实际 cookie 认证401、remember-only login500，均拒绝认证，无新族收养；finally恢复原表，持久marker未变，原cookie只读恢复200。不是把目录故障当匿名成功 |
| 丢 DB COMMIT 确认 | **独立链接当前原生包的 helper** 包装真实 modernc 驱动，仅在底层 `Tx.Commit()` 确实成功后返回注入错误；实际调用 `RevokeUserSessions` 一次，模型返回error/非成功count，随后只读目录已revoked、proof拒绝。真实冻结 Web 二进制的状态页200也读回revoked，旧目标cookie被拒绝。未改产品/依赖缓存，未盲重放；**不宣称在冻结Web二进制内部注入过驱动COMMIT错误** |
| 当前撤销 | 实际当前页面确认提交后转登录；重新装载撤销前完整状态访问进程2仍转登录。撤销前实际viewport截图由本代理检查，显示本人/current/期限/确认表单；不是 A 的独立页面/i18n/移动/键盘签收 |
| 双进程终止/重启 | 两个旧PID停止后启动两个新PID；在两个端口分别验证旧当前完整/remember-only、分页外、迟到写和COMMIT目标凭据均拒绝，other及admin原cookie均200。共14项HTTP核对和浏览器复核；不称优雅停止、生产滚动升级或所有故障恢复通过 |

## 只读终态、失败保留与制品

- 终态 owner28族全部撤销；other/admin各1族仍active。8条同事务revoked审计，count依次为 `[1,21,1,1,1,1,1,1]`，合计28；remember表剩0。失败夹具触发器及临时marker表已移除，原持久marker保留。
- 4份实际原生日志对测试密码/密钥、34份私有状态中认证值及其片段、provider SID和目录SID hash扫描无命中。只限此夹具与这些日志，不扩大为全站/显式SQL debug日志证明。
- 初次 impersonation 使用错误 `/admin` 路由404，以及成功代入后错误 POST logout405均保留，不计通过；完整正确循环另存。原生退出代入是GET，不为测试猜测修改产品。
- 早期 CLI run-code `### Error` 可伴进程退出0；本批 wrapper 后续明确解析 `toolError` 并失败退出，先前两份错误receipt不能按exit0计通过。旧file wrapper及已冻结材料未改。
- 初版只读核对误用 `auth_token.uid`，按实际模型修正为 `user_id`；首次旧状态误选pagination-01，只证明另一已撤销族，随后按receipt选择实际页面2的pagination-05独立重做。保留更正记录，未改变产品或DB终态以满足断言。
- marker故障初版误期望cookie500而失败（实际401）；核对既有`newWebAuthMiddleware`和原生日志后，精确断言cookie401固定错误正文及remember500，另存corrected材料，原HTML不覆盖。这是预期认证中间件行为，不是放宽为任意非200。
- 所有本批服务及四个指定浏览器上下文已停止/关闭，4821/4822均不监听；未 close-all 或影响其它实例。
- 原件在 `.runtime/r04-native-session-runtime-db-20261125`；[239条公开制品索引](r04-native-session-runtime-db-20261125-artifacts.csv)记录hash/路径/字节，排除私有凭据、配置、DB和cookie-state。包含运行脚本源码，不是无人值守全门禁runner。
- 前八份原生会话制品索引共537条全部逐hash保全；上一批file运行目录、旧runner/37patch、旧候选均未修改。新helper构建和执行退出0，不以helper编译替代原生全包测试或完整认证仪式。

## 未完成出口

Task4仍进行中：强制启用前真实遗留凭据升级/拒绝、普通已认证regenerate及file provider实际竞争/迟到写等运行覆盖仍需补齐；独立helper边界与冻结Web二进制故障注入的区别保留。当前仅两个provider/单机SQLite，不宣称其它组合通过。

门户共享撤销、PAT/TOTP/恢复码/WebAuthn/grant、Git/API与多门户、A1–A12及独立 A/C 签收仍未完成。45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B active；此处只是本地证据检查点，未push main、部署或启用生产。完整阶段验收后才按用户授权正常同步main。
