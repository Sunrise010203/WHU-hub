# R04.1 原生会话族内核局部检查点

2026-11-25记录；批次目录日期沿用20261124。**仅内核，不是完整R04.1验收，不部署、不启用、不push。**

用户已回复“通过”批准[设计](../superpowers/specs/2026-11-24-r04-account-revocation-design.md)，依[实施计划](../plans/2026-11-24-r04-native-session-core.md)单代理实施。

## 候选与改动

- 原生独立候选 `.runtime/native-gitea-source/r04-account-revocation`，父提交 `a8bf87ad67498fe2950969b0a0cbb335796582c1`；本地提交 `5353f1dfd3fbc82dc1d19197848b1f38fd036f4b`，提交后clean。
- UserSession仅存独立公开管理ID、owner、SID摘要/generation、期限与撤销终态；SID/proof不作JSON输出。条件SQL检查owner、ID、摘要、generation、期限、未撤销。
- 轮换CAS；管理事务重新证明/锁定发起者；remember仅绑定本人未过期未绑定token；撤销、关联remember删除和最小审计同事务。审计失败整体回滚，旧证明不复活；分页不限制“其它”选集。
- 迁移368（DB368→369）仅新增目录/事件表和auth_token绑定默认0，保全旧opaque session、token ID/hash/期限，幂等；本批无运行时认证接线。
- 新增0038补丁；从 `6b5abfce8e722329ceb1411e39f06158e8a95efd` 顺序apply全部38补丁，独立index精确tree为 `5b5f175ad52972bb4a5322bcd99dca59fff70134`，等于原生HEAD。0038 SHA256 `0cb7a82345cafa0a9685ded380e9396414128a5ec3024fbcf277bfd0bcb54cd8`。
- 原25条R04发现制品逐hash仍一致，旧a8bf原生clean；旧37补丁无Git差异。无旧binary/runner改动或服务启动。

## 验证与保留失败

完整原件、命令/退出码、stub/测试/最终源码快照与重放回执均在 `.runtime/r04-native-session-core-20261124`；逐hash索引见 [CSV](r04-native-session-core-20261124-artifacts.csv)。

| 运行 | 实际结果 |
| --- | --- |
| baseline-auth | 原账户模型包退出0 |
| core-red | RegisterModel误用第二参数导致编译失败；不计行为RED |
| core-red-executable | 可执行拒绝stub，7个SQLite顶层测试断言失败，退出1 |
| core-first / core-second | 首实现5通过/2失败：取消的测试上下文导致清理trigger失败；仅修清理上下文后7/7，退出0 |
| migration-red / migration-first | 可执行空迁移缺表失败；实现后旧数据保全/默认0/幂等测试通过 |
| affected-full-first / affected-full-final | 两次四完整包 models/auth、services/auth、modelmigration/v29、modelmigration 均退出0；每次73顶层/194含子测试pass事件，0失败/跳过 |
| native-lint-first | 2项测试规范问题（JSON依赖/appendAssign），退出1；未关闭规则 |
| native-fmt-second / native-fmt-final / native-lint-final | Go工具包远端443不可达，未运行成功，保留原件 |
| native-fmt-offline / native-lint-offline | GOPROXY=off仍需deprecation元数据，失败保留 |
| native-fmt-cache / native-lint-cache | 使用已有本机模块cache作为file GOPROXY，同一版本工具；字面make fmt退出0、原生lint脚本相关三包Linux tags 0 issues退出0；非Windows/CI全平台lint |

最终9项UserSession顶层测试包含12轮双goroutine轮换单赢家、撤销后迟到轮换拒绝、他人/过期/重复remember绑定拒绝、审计rollback、26本人记录分页与撤销其它25。迁移专项为1顶层。
最后完整包退出0仍打印services/auth临时SQLite文件占用清理警告；不删除日志、不把清理成功列为已验证。初次Windows长路径检出失败也保留；只在新候选开启core.longpaths并恢复其缺失fixture后才开始开发。

## 未完成边界与下一步

尚未接入Session.Verify、完整登录、remember刷新、持久强制标记或本人页面；未构建新binary，未跑本批真实原生/OAuth/门户全量，不能声明旧cookie已可撤销。
继续原生认证/remember同事务CAS、持久启用防降级、实际provider与页面，再门户共享目录及完整PAT/MFA/WebAuthn/grant多实例联验。
R04.1仅IN_PROGRESS；45目标12 VERIFIED / 2 IN_PROGRESS / 31 TODO，R02.4保留进行中。完整A1–A11和A12交接要求不变，内核不新增完成数。
用户授权完整阶段验收后正常同步main；本检查点不是阶段完成，未push，未代签A/C，未生产启用。
