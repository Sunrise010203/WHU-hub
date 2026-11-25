# R04.1 原生完整登录与轮换局部检查点

2026-11-25。已批准设计及接线计划Task2的局部冻结，**不是R04.1完成，不允许据此启用强制会话配置**。

## 实现与冻结

- native `2544096a186f4f717a4649f0113c793a761f46e3`，父 `5632581cfca24fa5b364e2dd929bbb85b4d70410`；12文件，本地提交后clean。
- 完成登录统一入口：实际provider regenerate后登记新family并保存证明，最后交付uid；密码/MFA/WebAuthn/OpenID完整路径共同入口、OAuth完整成功与账户激活及既有可信非交互调用接线。pending MFA不登记。真实各认证仪式尚未验收。
- 已认证普通regenerate共同入口CAS原主体/SID/generation；OAuth source保存传播轮换失败。不在读取、旧uid-only或被撤销轮换时注册新family。
- 有效独立认证可越过旧cookie无效状态创建不同family，但不能恢复旧family；marker/目录故障失败关闭。provider保存与原生目录不是原子事务，错误不盲重放。
- file/db真实provider测试证明轮换旧proof失效、迟到旧store.Release不能认证、检查后CAS前撤销拒绝。ReverseProxy独立认证、同uid不重复登记和marker故障亦有测试；不声称SSPI实际Windows仪式通过。
- 补丁0040 SHA256 `13abfbb6bc2d0880afdae159111aa52f04e1e46c55a748914178dd1bf85ba1fc`；从base6b5abf逐个独立index精确apply全部40patch，tree `31318ceb0f44151413d1961f4399baedf113f5da` 等于HEAD。

## 验证与保留失败

原件 `.runtime/r04-native-session-login-20261125`，包括命令/退出码、有效RED、最终12源码快照、重放回执及run-summary；[57条逐hash索引](r04-native-session-login-20261125-artifacts.csv)。前core/enforcement共112条制品逐hash仍一致，原37patch/0038/0039未改。

| 运行 | 实际结果 |
| --- | --- |
| login-red / web-login-red | 可执行行为失败，退出1：完成登录未登记、共同轮换未CAS，以及生产handleSignInFull未登记；不是编译错误 |
| login-first / web-login-first | 新服务和生产Web共同入口file/db测试通过；不代替实际密码/MFA/WebAuthn仪式 |
| affected-full-first | 退出1；两个新测试夹具失败：故障provider将测试目录移至新SID后错误defer删除旧路径；OAuth夹具未调用真实Init注册gob。仅修夹具清理及初始化，不改产品保护或断言 |
| new-failure-cases-second / proxy-enforcement-first | 均退出0；provider I/O失败不交付uid、目录缺失、轮换中撤销、OAuth错误传播及可信RP新登录/不复活 |
| independent-login-red | 完整登录被旧legacy/revoked cookie错误挡住，两个子测试行为失败，退出1；修正独立登录前核对marker并移除旧uid，保留普通轮换保护 |
| affected-full-independent（最终） | 六完整auth模型/服务、Web auth、OAuth source和迁移包，99顶层/239含子测试pass事件，0fail/skip，退出0；modules/session无测试，不计通过包 |
| native-fmt-independent / native-lint-independent（最终） | 字面make fmt及四受影响包原生Linux lint退出0、0 issues |

setting包15个Windows既有失败的5353f1d基线对照见前enforcement证据，本轮不重写其结论、不称全原生测试全绿。部分本轮命令仍打印临时SQLite file-in-use清理警告，原件保留。

## 剩余边界

remember创建/恢复/退出尚未绑定完整运行链，旧autoSignIn当前仍不能在强制模式使用；Task3紧接处理，不能以本批通过启用flag。Task4本人页面、真实浏览器/多实例/重启/新binary及门户共享目录、完整PAT/MFA/WebAuthn/grant全链均未完成。
45目标仍12 VERIFIED / 2 IN_PROGRESS / 31 TODO；无业务完成数增加，全B active。本地检查点，无push/部署/生产启用或A/C代签；完整阶段验收后正常同步main。
