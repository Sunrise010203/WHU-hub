# R04 原生会话族持久内核实施计划

> **For Codex:** 使用 @executing-plans 逐步执行；沿用当前专用门户工作区，单代理、当前会话，不创建新聊天或并行代理。

**Goal:** 实现已获批准R04.1设计的原生会话族数据库内核，为原生session/remember真实撤销提供所有权、CAS、终态和事务审计基础；本批不冒充完整R04.1。

**Architecture:** 从冻结原生a8bf87a独立复制候选，新增UserSession与最小事件表，AuthToken仅增加会话族绑定；原生数据库事务中的证明/更新是权威，旧provider迟到写不能改变revoked终态。先编译可执行的拒绝型stub与真实SQLite行为RED，再最小实现与迁移。

**Tech Stack:** 当前Gitea 28.2.0候选、Go1.27.4、XORM、既有modernc SQLite与原生测试/迁移工具；不新增依赖或运行资源。

---

## 授权与不变量

- 用户已经明确确认完整路线并回复“通过”批准[书面设计](../superpowers/specs/2026-11-24-r04-account-revocation-design.md)。无需再次设计确认。
- 不修改冻结r02原生、37patch、binary/runner；新候选为 `.runtime/native-gitea-source/r04-account-revocation`。
- 日志/退出码/测试快照置于 `.runtime/r04-native-session-core-20261124`，不覆盖失败，不force-add raw logs/DB/凭据。
- userId/公开managementId/sidHash/generation/期限/未撤销共同证明；任何条件不符不更新。
- 事务内锁定发起会话并再次证明，避免验证后该会话被撤销却继续管理其它会话；锁定仅增mutationVersion，不轮换认证generation。
- 撤销、remember删除和最小审计在同一原生事务中；审计失败必须回滚；COMMIT失败不能承诺未提交，不自动重试。
- 只有私有SID摘要入库，公开managementId独立随机；不储存明文cookie，不返回sidHash/remember hash。

## Task 1：独立候选与基线

**Files:** 仅新候选目录、ignored运行记录；门户源码不改。

1. 核对原生HEAD为a8bf87ad67498fe2950969b0a0cbb335796582c1且clean；25条发现证据hash保全。
2. `git clone --no-hardlinks --no-checkout <r02-source> <r04-source>` 后detach在精确基线；已有目标时先核对，不覆盖或reset。
3. 在新候选读AGENTS、docs/development.md、docs/testing.md、docs/guidelines-backend.md，并运行 `make help`。
4. 显式设置本地Go工具链、GOPATH/GOMODCACHE/GOCACHE，`CGO_ENABLED=0`、`GOTOOLCHAIN=local`。
5. 运行 `go test -json -tags "sqlite sqlite_unlock_notify" ./models/auth -count=1`，保存完整日志和退出码；基线失败先分类，不删除断言。

## Task 2：编译可执行的有效RED

**Create:** `models/auth/user_session.go`、`models/auth/user_session_test.go`。
**Modify:** `models/auth/auth_token.go`增加UserSessionID；不接入运行时。

1. 新模型字段：ID、ManagementID、UserID、SIDHash(json排除)、Generation、MutationVersion、CreatedUnix、SessionExpiresUnix、RememberExpiresUnix、RevokedUnix；事件仅owner/managementId/action/count/time。
2. 创建下列函数的fail-closed stub；模型注册可建表，但不实现成功行为，以免把编译错误当功能RED：
   - `CreateUserSession(ctx, userID, sid, expires)`
   - `CheckUserSession(ctx, proof)`，proof含owner/公开ID/generation/原始SID（只在内存，json排除）。
   - `RotateUserSession(ctx, proof, nextSID, expires)`
   - `BindUserSessionRemember(ctx, proof, tokenID)`
   - `RevokeUserSessions(ctx, proof, targetManagementID, others)`
   - `GetUserSessionForUser(ctx, userID, managementID)`；`ListUserSessions(ctx, userID, page)`。
3. 针对真实SQLite编写测试：独立随机ID/无明文SID、正确证明、owner/SID/gen/期限拒绝、一次CAS轮换和旧证明拒绝、他人不可管理。
4. 针对remember原生表写测试：仅本人未绑定/未过期token可绑定；重复绑定拒绝；撤销仅删除目标族token、保留其它族和他人token。
5. 针对事务写测试：审计表INSERT触发器抛错导致全部回滚；当前/其它选择及分页外记录；重复/过期/缺失证明拒绝；已撤销族不能轮换/重新绑定。
6. `go test -json -tags "sqlite sqlite_unlock_notify" ./models/auth -run '^TestUserSession' -count=1`；确认失败来自断言而非编译/夹具异常，原始日志和stub/test快照保留。

示例目标断言（正式测试补齐初始化及错误检查）：

```go
first, err := auth_model.CreateUserSession(ctx, 1, oldSID, expires)
require.NoError(t, err)
proof := auth_model.UserSessionProof{UserID: 1, ManagementID: first.ManagementID, Generation: 1, SID: oldSID}
next, err := auth_model.RotateUserSession(ctx, proof, newSID, expires)
require.NoError(t, err)
assert.EqualValues(t, 2, next.Generation)
assert.ErrorIs(t, auth_model.CheckUserSession(ctx, proof), auth_model.ErrUserSessionInvalid)
_, err = auth_model.RotateUserSession(ctx, proof, otherSID, expires)
assert.ErrorIs(t, err, auth_model.ErrUserSessionInvalid)
```

## Task 3：最小事务实现

**Files:** 仅Task2模型、测试和AuthToken绑定列。

1. Create只接收合法owner、非空随机SID和未来期限；数据库只存SHA256和独立24随机字节base64url公开ID，generation=1。
2. Check查询全部证明条件和当前服务端时间；过期/撤销/他人统一无效，不在Check创建/延长记录。
3. Rotate使用条件UPDATE：owner、managementId、旧sidHash/generation、revoked=0、sessionExpires>now；受影响行必须1，generation+1；不重试CAS失败。
4. Bind在事务内对完整发起证明条件增mutationVersion加锁，精确匹配本人且无绑定的token；token有效期与族到期同时更新，失败整体回滚。
5. Revoke在同一事务锁定发起证明，选本人一个/其它有效族（session或remember仍有效）；置终态，删除关联本人remember，再写审计，提交后才返回数量。
6. Get/List只返回本人记录；固定20+1排序(created desc,managementId asc)，列表不含revoked或双过期，分页合法性失败拒绝，不在读时变更身份。
7. 重跑Task2专项至绿；加确定性并发轮换/撤销竞争：单赢家或明确数据库失败，不出现撤销后复活。

## Task 4：非破坏迁移

**Create:** `modelmigration/v29/v368.go`、`v368_test.go`。
**Modify:** `modelmigration/migrations.go`追加368；现基线最后为367、DB version368，不能按过时摘要366推算。

1. 测试从旧session/auth_token表迁移：原ID/hash/期限/data不变，新绑定默认0，新表空；重跑幂等；原PAT/grant/key表不触碰。
2. 保存有效失败，再最小Sync新增UserSession/事件及AuthToken绑定列；新模型字段和迁移定义一致，所有权/终态算法不放迁移。
3. `go test -json -tags "sqlite sqlite_unlock_notify" ./modelmigration/v29 -run '^TestAddUserSession' -count=1`通过；完整相关迁移包通过。
4. 本批只建schema，不启用强制认证；持久启用标记/旧会话拒绝/实际登录路径接入属于紧接着的下一小批，不将本批签成可撤权产品。

## Task 5：检查、局部冻结及后续

1. `make fmt`后只保留本任务改动；不格式化/重构不相关文件，不改go.mod，非API改动不生成Swagger。
2. `go test -json -tags "sqlite sqlite_unlock_notify" ./models/auth ./services/auth ./modelmigration/v29 -count=1`；记录所有通过/失败和退出码。
3. 运行改动包的原生lint；格式化/工具失败保留原因，不能当通过。新功能接线前还需完整包/真实原生/门户链/迁移与构建。
4. 对照有效RED快照、最终源码diff、审计/并发保护自审；独立候选本地Conventional Commit，带 `Assisted-by: Codex:GPT-6`。
5. 导出下一编号0038补丁并精确重放比对tree，简短内核证据+hash索引入门户Git；旧37patch不变，不将ignored原件强制入Git。
6. 紧接着原生认证/remember轮换/强制启用标记和原生会话页，再门户共享目录及完整PAT/MFA/WebAuthn/OAuth多实例联验。R04.1仅在完整A1–A11出口达成后才VERIFIED；A12按原计划交接/最终独立签收。
7. 本内核不是阶段目标完成，不push或启生产；完整阶段验收后依用户授权正常集成同步main，不force push。

## 执行状态

- Task1完成：独立候选已clean，make help和原生账户模型基线通过；Windows长路径首检缺失及修正原件保留。
- Task2完成：首次stub注册参数编译错误保留；纠正后7项真实SQLite断言RED均已执行，不将编译错误算功能RED。
- Task3完成：最终9项核心测试与12轮并发通过；首次cleanup上下文失败保留，仅修测试清理，不放宽终态/CAS。
- Task4完成：空迁移stub真实缺表RED保留；旧session/token保全、默认0、幂等及完整迁移包通过。
- Task5完成：最终四完整包73顶层/194含子测试pass事件、make fmt、相关三包Linux lint通过；lint首轮2问题及网络/离线工具失败保留。原生5353f1d本地提交、0038及38补丁精确tree重放通过；最终完整包仍有Windows临时SQLite清理占用警告，不隐瞒。
- 局部证据见[内核检查点](../evidence/2026-11-24-r04-native-session-core.md)，仅本地提交，不push内核片段；紧接原生真实认证集成。
- 原生登录/remember/grant/门户真实联验、完整构建和A/C签收尚未由本批证明。
