# R04.1 remember恢复与退出撤销局部检查点

2026-11-25。已批准设计/接线计划Task3的本地接线冻结，**不是R04.1完成，也不允许产品启用强制会话配置**。

## 实现与身份

- native `912b57bf6d970e059e7129bae504cbf9a76db46c`，父 `2544096a186f4f717a4649f0113c793a761f46e3`；8文件，提交后clean，无新迁移或新运行资源。
- 完整登录先完成真实provider会话登记，再以原生事务创建并绑定remember至当前family；绑定失败不发remember凭据，清空/保存provider会话。不得把provider与原生DB写入称为原子操作；I/O/COMMIT失败不自动重放或补偿。
- 强制模式拒绝旧未绑定remember，Check不收养。legacy token-only旋转同时在服务及SQL拒绝操作已绑定token，避免绕过family事务。
- remember恢复在同一DB事务中CAS token ID/owner/hash/期限/内部绑定及未撤销family/remember期限，更新token hash与新SID摘要、generation和两个期限；允许session已到期但remember仍有效，不创建新family，不恢复终态。
- autoSignIn接入恢复入口。token已消失只读核对后返回Expired；已旋转返回RotationConflict，不发用户身份/新凭据，也不清除赢家remember cookie。其它数据库/marker故障仍返回错误，不当作独立新登录理由。
- 普通logout先以当前proof同事务终结family/删除remember/写撤销审计，再清provider/cookie；失败返回错误，不假报成功。SignOut原有impersonation退出先行返回，不执行普通logout；旧family已撤销时切回仍不能鉴权，前门禁保持。
- 0041 SHA256 `45523a5bc00d373703c4abe4cc1a884bee2f6cc2427ddffd3b9a26a1c9e4dd9a`；从base6b5abf独立index精确apply全部41patch，tree `1b0de30824627726dbb5ca0c5a2a7916c5b52b31` 等于HEAD。旧37patch/0038–0040与旧binary未动。

## 测试与保留的失败

原件 `.runtime/r04-native-session-remember-20261125`，含所有命令/退出码、可执行RED、最终8源码快照、重放与run-summary；[47条逐hash索引](r04-native-session-remember-20261125-artifacts.csv)。前core/enforcement/login共169条制品逐hash一致。

| 运行 | 实际结果 |
| --- | --- |
| remember-model-red | 拒绝stub可执行；到期cookie恢复和双goroutine赢家测试2顶层行为失败，退出1，其余拒绝测试通过 |
| remember-model-first | 4顶层/13含子测试通过，退出0；同family恢复、owner/hash/expiry/binding/溢出拒绝、token UPDATE触发错误回滚整个族更新、并发单赢家及刷新后撤销 |
| remember-service-red | 3顶层失败、1通过，退出1；未绑定旧token仍被接受、旧单独旋转及恢复stub未接线，不用编译错作RED |
| remember-service-first | 退出1，仅“恢复中撤销”错误分类断言失败；模型已确认token被删除，服务只读核对精确返回Expired而非最初通用Invalid。将断言改为精确Expired，保留原日志，未删除匿名/终态/删除断言 |
| remember-web-red | 生产handleSignInFull创建的remember未绑定，file/db均失败，退出1 |
| remember-web-exit-restore-red | 生产logout未终结family、autoSignIn仍走token-only旋转，2顶层行为失败，退出1 |
| remember-wired-first | 11顶层/24含子测试通过，退出0；模型、服务和生产Web接线，包含真实file/db provider |
| affected-full-first（最终源码） | 六完整auth/迁移/OAuth/Web相关包113顶层/266含子测试pass事件，0fail/skip，退出0；modules/session无测试，不计通过包 |
| native-fmt-final / native-lint-first | 字面make fmt与三受影响包原生Linux lint退出0，0 issues |
| router-compile-first | routers依赖编译退出0，无测试文件；不是启动或实际HTTP验收 |

最终完整包还包含绑定触发错误的事务回滚、Web绑定失败不交付uid/remember、实际logout审计失败回滚、迟到provider.Release不能复活、服务恢复中确定性撤销、过期cookie恢复和冲突输家不交付身份/不改赢家。并发使用屏障而非sleep；这些测试不是独立原生进程/多浏览器/重启或所有数据库证明。
部分命令仍打印Windows临时SQLite file-in-use清理警告，原件保留。setting完整包15个既有Windows失败沿用前enforcement基线结论，未宣称整个原生测试全绿。

## 明确未验收项

Task4本人会话页面未实现；尚无新binary、真实浏览器会话管理/CSRF/多实例/进程重启及丢COMMIT确认门禁。当前仅SQLite测试和真实file/db provider夹具，不允许从这些结果推断可生产启用，也不承诺跨provider/DB原子或未知结果自动恢复。
门户共享撤销目录、完整PAT/TOTP/恢复码/WebAuthn实际仪式、grant/多门户access/refresh及真实Git/API联验仍缺；A1–A11完整出口与A12独立签收不代签。
45目标仍12 VERIFIED / 2 IN_PROGRESS / 31 TODO，全B active；本地检查点无push/部署/生产启用。完整阶段验收后按用户授权正常同步GitHub main。
