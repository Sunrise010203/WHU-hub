# R04 A8 门户HTTP实际SQLite驱动确认故障注入

2026-11-26，门户基线`36f0739`，新ignored `.runtime/r04-portal-commit-ack-20261126`。仅验证既有A8子项，无产品源码变更；native仍clean `ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁、binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`、1718static。新DB370、两个普通非admin账号、原生4880及双门户4881–4882；只开既有账户/共享目录功能，不扩大原四scope。

## 实际HTTP与驱动边界

四次真实原生密码/remember、PKCE、consent/交换/currentUser产生owner三条及other一条门户目录记录。不是seed身份、手工目录行、Demo或mock上游。

仅actor门户的验证worker导入`driver-hook.ts`；另一OS门户按port条件不修改驱动。hook严格匹配`DatabaseSync.exec('COMMIT')`、`PRAGMA database_list`中的本批会话DB绝对路径、一次性arm及事务内指定目标已写revoked，然后才注入。其它SQL/DB/未armed调用走原方法。worker相对未注入副本只有一条hook import；产品createApp/PortalSessionStore源码不变。

| 一次实际DELETE | 注入及真实结果 |
| --- | --- |
| rollback目标 | 在底层COMMIT调用前抛错，真实事务随后ROLLBACK。HTTP **503/SESSION_DIRECTORY_UNAVAILABLE**，无Set-Cookie；前后目录和审计逐项相同，两门户只读active、目标旧cookie仍可认证 |
| unknown独立目标 | 确认原始SQLite COMMIT真实返回后才抛确认错误。HTTP **503/WRITE_OUTCOME_UNKNOWN**，无Set-Cookie；另一未注入门户和actor只读revoked，真实目录同事务成功审计新增1条/actor及目标正确，旧cookie在保护profile/sessions均401 |

每个模式只注入一次、各只派发一次DELETE；unknown成功写入没有重放或补偿。actor、rollback目标、其它账号门户及原生本人会话控制保持。最终仍4行、恰1行revoked和1条成功撤销审计，没有补登记或新OAuth掩盖故障。

这是**实际HTTP请求中的测试worker Node SQLite驱动注入**，不是仅包装`revoke()`返回、伪造HTTP响应或把客户端断线当DB确认丢失；也不是生产磁盘/网络故障、真实设备丢确认、原生冻结Web binary内部注入或全driver保证。此前[真实HTTP丢响应](2026-11-25-r04-portal-session-runtime.md)、内核包装与本批是不同证据，不能互相冒充。

## 门禁与保全

- prepare-native / init-native / create-client / verify-commit-ack / account-service / credential-scan均首次exit0；两个模式均首次通过，无本批新失败或产品有效RED，不为通过测试改产品。
- 7个完整`account*.test.ts`服务文件 **53/53**，0 fail/skip，exit0；复用同产品/同native已冻结4474标准服务、类型/build、26相关浏览器、10完整原生包及独立构建/47补丁精确重放，没有声称本批重跑。原完整浏览器8失败/5条件跳过和OpenSSH Windows ACL失败仍保留。
- 28旧索引2700制品、1097产品源、native clean/binary/static逐hash保全。[本批SHA索引](r04-portal-commit-ack-20261126-artifacts.csv)含hook/worker/验证器及回执，排除私有材料与DB；39个实际捕获cookie/CSRF/OAuth/password/配置私有值扫描公开材料、文档和5门户DB零命中，原生日志原字节留private。非所有凭据或Windows ACL证明。
- 全部自建4880/4881/4882已停止。未改旧冻结runtime、main、生产部署/开关、学校SSO、scope或执行项目代码。

本批补A8 HTTP驱动COMMIT注入缺口，**不签完整A8/R04.1**。实际Windows活跃路径/inode替换仍被OS以EBUSY/EPERM阻止；schema缓存页损坏仍可能在原读中200，不冒称任意页即时完整性检测，见[物理故障与未通过边界](2026-11-25-r04-portal-physical-faults.md)。继续A5–A8逐条核定及A11/A12剩余，A/C独立验收不代签。45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active，完整阶段验收前不推main，生产另需批准。
