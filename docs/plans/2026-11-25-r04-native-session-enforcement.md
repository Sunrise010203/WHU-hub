# R04 原生会话认证接线实施计划

> **For Codex:** 使用 @executing-plans，沿用用户已批准设计和独立r04候选；单代理当前聊天，无需再次确认，不push中间内核。

**Goal:** 将已冻结会话族内核接入真实原生认证，消除仅凭provider uid、旧remember或关闭配置绕过终态的路径。

**Architecture:** 原生DB目录为认证权威，provider仍存opaque session。默认关闭，首次启用持久单调标记；启用后旧session/remember不收养，目录缺失或故障失败关闭。只有完整独立登录可建新family，remember恢复必须原token与family同事务CAS。

**Tech Stack:** 当前Gitea/Go1.27.4、XORM、既有SQLite和provider；不新增依赖/运行资源，不改旧a8bf候选或0038冻结证据。

---

## Task 1：单调启用标记与cookie证明门禁

**Create:** `models/auth/user_session_enforcement.go`及测试、`modelmigration/v29/v369.go`及测试；`services/auth/user_session.go`及测试。
**Modify:** `modelmigration/migrations.go`、`modules/setting/session.go`及测试、`modules/session/key.go`、`services/auth/session.go`、`routers/init.go`。

1. 基线为native5353f1d（DB369）；新独立ignored运行目录 `r04-native-session-enforcement-20261125`，不覆盖既有日志或源码快照。
2. 注册小型singleton标记表，字段ID=1、Version=1、EnabledUnix。先可执行拒绝型stub；测试disabled不落表行、首次enabled持久登记、重启enabled幂等、随后disabled拒绝、未知版本拒绝且不改写。
3. 最小实现迁移369，仅Sync新表不启用、不改旧数据。初始化在DB迁移后、Web开始接请求前验证配置与标记；配置默认false，不能因关闭flag恢复旧认证。
4. `Session.Verify`启用时验证marker、实际认证主体、公开ID/generation及provider SID；旧uid-only会话不自动登记。impersonation使用备份实际主体，畸形备份拒绝，不能借目标uid冒领family。
5. 行为RED：现存Verify对旧session、错误SID/gen、撤销终态、过期、目录异常和impersonation边界必须从失败变绿；合法session/原disabled行为保留。
6. 通过相关完整包和lint；此时仍未允许产品启用，不把测试手写proof当完整登录。记局部检查点后直接Task2。

示例断言（真实SQLite，provider store只作opaque载体）：

```go
require.NoError(t, auth_model.InitUserSessionEnforcement(ctx, true))
require.Error(t, auth_model.InitUserSessionEnforcement(ctx, false))
require.ErrorIs(t, CheckSessionUser(ctx, uidOnlyStore), auth_model.ErrUserSessionInvalid)
u, err := (&Session{}).Verify(req, nil, nil, uidOnlyStore)
require.NoError(t, err) // invalid proof becomes anonymous; DB faults remain errors
require.Nil(t, u)
```

## Task 2：完整登录与轮换

**Modify:** `services/auth/auth.go`、`reverseproxy.go`、`sspi.go`、`routers/web/auth/auth.go`、`oauth.go`、相关测试。

接线检查补充（2026-11-25）：普通轮换共同入口为 `modules/session/store.go`，OAuth source的goth存储也直接调用它；该文件现有session模块已通过db.go依赖auth模型。将小型proof提取/保存和期限计算放入该模块，由服务消费；在共同Regenerate入口做目录CAS，避免漏掉source调用。不增加可选hook或第二认证平台。goth Save必须传播原被忽略的regenerate错误；安装引导遗留uid不能被收养，启用后完整重新登录。Go-chi实际修改同一wrapper的RawStore，调用者仍显式使用返回store，测试采用真实file/db provider而不是固定SID的测试捷径。

1. 梳理所有KeyUID和session.RegenerateSession调用；完整密码/MFA/WebAuthn/OAuth/激活/可信非交互路径分别标记，不在pending MFA登记，不扩大既有认证能力。
2. 统一小型完成登录入口：实际Regenerate后使用新SID创建family、保存管理ID/gen，失败不交付uid；provider保存失败不承诺两库原子。
3. 已认证普通regenerate走旧proof的DB CAS，不在读/撤销/旧证明失败时建新family；退出impersonation保留且重新证明原主体family。
4. 明确SessionStore切换与ctx.Session实际引用，不能错误对旧store保存新SID。日志不得包含SID/hash/token。
5. 测试完整登录成功/部分MFA无注册、旧proof/迟到provider写不能鉴权、轮换竞争、provider失败以及所有覆盖路径。

## Task 3：remember同事务恢复与退出

**Modify:** `models/auth/user_session.go`、`models/auth/auth_token.go`、`services/auth/auth_token.go`、`routers/web/auth/auth.go`及测试。

1. 完整登录remember凭据仅绑定当前family；旧未绑定remember在启用时拒绝，不在Check时收养。
2. 增加最小模型事务：token ID/owner/hash/期限/绑定匹配与family未撤销/remember期限共同锁定，CAS token与新SID/generation/期限同事务；即使cookie期限已过但remember有效也可恢复同family，不新建。
3. 撤销先提交则remember刷新失败；刷新先提交则撤销使新cookie与token都失效。过期/错误owner/hash和双并发单赢家有真实DB断言，审计/COMMIT未知不盲重放。
4. 普通logout终结当前family并删关联remember；impersonation退出不冒充注销原账号。无关family/PAT/grant/key不受影响。

## Task 4：本人页面与真实provider

**Create:** `routers/web/user/setting/security/sessions.go`、`templates/user/settings/security/sessions.tmpl`和相关测试。
**Modify:** 既有web路由、英文locale及必要入口。

1. 本人分页列表/只读状态、POST单个/其它撤销；同源CSRF/确认/管理ID，禁止impersonation代办，他人/不存在统一404。
2. 实际file与db provider迟到写/轮换/重启、旧会话强制登录和未知结果只读核对；无额外provider资源，不宣称所有组合通过。
3. 原生完整相关包、fmt/lint/模板、独立构建和连续补丁精确重放；冻结原件和失败，交接下一门户共享目录小批。

## 验证命令与出口

从门户根用新runner保存原命令/退出码，不force-add runtime；工具网络不可达时可使用已有本机module cache的file GOPROXY，不跳过lint。

```text
go test -json -tags "sqlite sqlite_unlock_notify" ./models/auth ./services/auth ./modelmigration/v29 ./modelmigration ./modules/setting -count=1
make fmt
go run ./tools/lint-go-all.go ./models/auth ./services/auth ./modelmigration/v29 ./modelmigration ./modules/setting
```

每任务先有效可执行RED再最小实现；完整真实A5/A6门禁不能由模型/服务测试代替。补丁每局部提交按顺序导出，保全0038和原37patch。
本计划仅R04.1原生小批，不取消门户共享/PAT/MFA/WebAuthn/grant联验及A1–A12。45目标仍12 VERIFIED/2 IN_PROGRESS/31 TODO，全B active；完整阶段验收后才正常同步main，生产另批。

## 执行状态

- Task1局部完成：5632581/0039、39补丁精确tree重放；持久标记、默认关闭配置、启动hook和Session.Verify证明消费端已实现。四完整auth/迁移包81顶层/202通过事件、fmt/七相关包Linux lint与router编译通过；扩展setting完整包15失败与5353f1d包源/测试overlay基线完全相同，命令退出1保留，非全绿。见[局部证据](../evidence/2026-11-25-r04-native-session-enforcement.md)。
- Task2局部完成：2544096/0040、40补丁精确tree重放；完整登录共同入口与普通轮换CAS接线，真实file/db及六完整相关包99顶层/239含子测试pass事件、fmt/Linux lint通过。完整认证仪式仍未验收，旧remember尚待；见[局部证据](../evidence/2026-11-25-r04-native-session-login.md)。
- Task3接线局部完成：912b57b/0041、41补丁精确tree重放；remember绑定/同事务恢复及普通logout终态接线，六完整相关包113顶层/266含子测试pass事件、fmt/Linux lint/router编译通过，失败保留。见[局部证据](../evidence/2026-11-25-r04-native-session-remember.md)。
- Task4页面局部完成：f759ad6/0042、42补丁精确tree重放；本人页面/路由/状态核对及同请求轮换后Destroy选旧SID修复，九完整相关包147顶层/364含子测试pass事件、fmt/Linux lint/djlint/原生模板编译/router依赖编译通过。有效RED、首轮500与type assertion lint失败保留。见[局部证据](../evidence/2026-11-25-r04-native-session-pages.md)。
- Task4错误边界局部完成：3ed5d29/0043、43补丁精确tree重放；既有VirtualSession边界保护底层错误及SDK自动Start/Release日志，强制模式file GC与原生DB GC不记录原始SID。真实文件故障/Windows删除句柄/SQLite触发失败与baseline overlay有效RED保留；十完整包154顶层/387含子测试pass事件，fmt及Linux/Windows lint通过。见[局部证据](../evidence/2026-11-25-r04-native-session-errors.md)。
- Task4真实file运行局部完成：同一clean3ed5d29独立新binary/前端构建、1718静态文件冻结；两独立进程/三Chrome上下文完成密码/remember、本人单个/其它/当前撤销、旧凭据拒绝、无关账号保持、他人404、跨源403/缺确认400、只读no-store与双进程重启终态。默认共享LevelDB队列锁和helper stdin EOF失败保留，改用每进程队列/索引目录及PTY后实测。见[局部证据](../evidence/2026-11-25-r04-native-session-runtime-file.md)。
- Task4真实DB运行局部完成：复用精确冻结binary/1718静态文件，全新DB、两进程/四Chrome上下文；实际分页外21族撤销、impersonation403、独立provider迟到Release、丢HTTP确认、双实例remember单赢家及撤销竞态、SQLite审计失败回滚、marker读失败关闭、当前撤销及双进程重启通过。独立链接helper在真实SQLite COMMIT后注入确认错误，模型返回错误后只读核对终态，不冒称冻结Web binary内的COMMIT注入。28个owner族终态、2无关族保持、8审计count合计28、token0；前537条制品保全及本批239条索引，失败保留。见[局部证据](../evidence/2026-11-25-r04-native-session-runtime-db.md)。
- Task4首次启用转换局部完成：同一冻结binary的默认disabled模式先实际密码/remember登录，file/db两份新DB及各两进程均验证旧uid-only/未绑定remember在首次启用后拒绝且不收养；完整新登录可用、关闭配置实际拒绝启动exit1、重新启用的marker/登录保持及当前撤销通过。每case旧未绑定token2条保留但认证拒绝，other绑定token1条可用；20日志去敏扫描、前776条制品保全及本批64条索引。不是历史binary/schema升级证明。见[局部证据](../evidence/2026-11-25-r04-native-session-transition.md)。
- Task4 file竞争/迟到写及普通轮换边界局部完成：新独立file两进程，真实密码登录与provider进程stdin屏障证明撤销提交后实际Release成功也不能恢复认证；remember同token单赢家、撤销前后两顺序及同时派发、重启拒绝通过。普通已认证轮换由独立helper调用实际SDK/native共同入口（httptest recorder，非原生路由仪式），同族generation1→2、旧proof拒绝，新cookie由两个冻结Web进程实际接受并可终态撤销。6个owner族撤销/1无关族保持，前840条保全及本批54条索引；夹具cookie名误猜的精确范围更正保留。见[局部证据](../evidence/2026-11-25-r04-native-session-file-races.md)。
- Task4基础原生接线与file/db终态证据已冻结；普通轮换产品消费者（尤其OAuth source）的完整认证仪式及完整A6/账户联验仍未全验。继续同一R04.1内已批准的门户共享目录小批，不提前启用或改VERIFIED，剩余原生联验保留。localhost HTTP不等于C的HTTPS/cookie/ACL/多主机签收；不以局部通过或独立helper替代R04.1或生产启用。
- 后续真实消费者补验：clean37a5bab/45补丁同一冻结binary，在全新db/file各双进程实测OAuth source Callout的同族generation1→2轮换、旧cookie拒绝、真实授权/交换/绑定、独立source登录、跨进程撤销与重启。此项不再仅有helper；4完整包99顶层/263通过事件，首轮观测列名错误保留。见[真实消费者证据](../evidence/2026-11-25-r04-oauth-source-runtime.md)。不覆盖全部A6/独立企业IdP/历史binary升级或A12，旧限制不抹除。
