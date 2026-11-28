# R04 最终 ec26962：db/file 会话撤销与竞争

2026-11-26，承接门户`afd8235`；产品源码不改。新ignored `.runtime/r04-final-session-providers-20261126`，精确clean native`ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁、binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`、1718 static。db/file分别新建DB370，两个普通账号及一个仅测试impersonation拒绝的隔离admin；各两个真实native OS进程、独立队列/索引、共享本provider的数据库及实际session存储。顺序使用4891–4892、4901–4902，SSH/Actions关闭。

## 当前候选结果

两种provider各自首次成功执行以下八组检查，不重放已成功写入：

1. 本人两个独立真实Chromium上下文经密码+remember登录，显示原生会话页。HTTP自助撤销使用实际浏览器cookie；不是浏览器点击撤销按钮的UI签收。跨实例单个撤销后目标浏览器实际跳转登录；当前撤销后发起浏览器同样失去登录。
2. 他人单条读取/撤销404、伪造ID404、无确认400、错误Origin及跨站Fetch-Metadata403；真实admin impersonation不能列举/单条/其它撤销，退出后admin本人保持有效。逐项核对目录、remember及审计无变化。
3. 另建21次真实密码+remember登录，20+2两页；发起当前记录位于第二页。一次“其它撤销”精确撤销21条，保留本人当前及另一账号/admin。所有旧完整cookie、session-only、remember-only在两个进程均拒绝，不新增会话族。
4. 同remember凭据同时向两个进程恢复，恰一个赢家、同族generation 1→2；随后只撤销一次仍拒绝赢家。另按revoke-first、restore-first、simultaneous三种实际HTTP顺序验证终态和remember删除；不声称控制了数据库调度屏障。
5. 独立Go探针从精确当前源码构建，读取真实密码登录的实际provider store，先`Set`非敏感夹具值，再等待native HTTP撤销已提交后才`Release`。db/file都实际持久化脏快照并读回，旧proof仍无效，旧完整/session/remember凭据跨两个原生进程拒绝。不是把0047下只读TTL续期误当迟到数据写；探针不是暂停原生router handler。
6. 原生审计表真实SQLite `RAISE(ABORT)`触发器使撤销HTTP500/private,no-store；终态、remember删除、发起mutation及审计全部回滚，目标仍可登录。删除触发器，不对该目标重放撤销。
7. 当前会话自撤销、独立witness读回终态；本人剩余故障目标/witness、另一账号和admin保持有效。每provider最终28条本人终态、2条本人active及2个本人remember，8条撤销审计合计28。
8. 两个native进程实际停止并以不同PID重启。每provider的32组实际旧凭据（含轮换前/后cookie）再次分别以完整/session-only/remember-only跨两个进程拒绝；28条终态可读回，四类控制身份各在两进程仍200。目录/token/审计快照与重启前完全一致。最后全部自建native及本批浏览器停止。

## 门禁、失败与证据边界

- `main-db/main-file`及`restart-db/restart-file`均exit0；两种provider各八组当前链。`ui-db-continued/ui-file`均exit0，db复用已成功登录的浏览器/同一会话族，不为修正断言重放密码登录。
- 当前源码重新运行10个相关完整Go包：**160顶层、383通过事件、0 fail/skip，exit0**；包含auth/session/原生路由/迁移/user。独立late-provider构建exit0。本批未重跑门户4474/类型/build/26相关浏览器、整套浏览器或完整native build/47补丁重放；同产品/同native精确候选既有冻结证据可复用，不记为本批重跑。原完整浏览器8失败/5条件跳过及Windows SSH ACL失败仍保留。
- 八个失败回执原样保留：初始prepare-db引用错误制品路径；初始浏览器解析只支持文件快照、复用过期ref、误断言可访问性快照含form action；本轮续行因PowerShell转义失败未生成helper导致模块缺失；重复准备已存在file隔离库被EEXIST保护拒绝；冻结器对SQLite null-prototype行与JSON普通对象直接deepStrictEqual失败，确认字段一致后仅在验证器按JSON规范化再严格比较。另一次冻结器未规范化原生重写INI后的CRLF，严格字段核对前仅规范化换行。最终修正仅验证器，未改产品/放宽断言，均不是产品有效RED。额外PowerShell脚本生成/停止记录命令错误未计测试通过，实际重启PID及最终停机回执另有核对。
- 原db live进程回执的port元数据错误沿用4821/4822，原件不改；实际HTTP/config为4891/4892，重启回执已使用正确端口。旧stdin wrapper单独核对身份后停止，不操作其它实例。
- 29旧SHA索引/2768制品及1097产品源逐hash保全；公开材料、凭据/配置、SID及原生hash分离，622个实际捕获私有值扫描零命中。私有DB、provider文件及原始凭据不入公开索引；私有路径仅出具摘要，避免file-provider文件名泄漏SID。不是所有凭据或Windows ACL证明。[本批SHA索引](r04-final-session-providers-20261126-artifacts.csv)定位ignored原件，保留全部失败。

本批覆盖A5及A6的当前db/file撤销、remember竞争、显式脏迟到写、审计故障和重启边界。**不替代A6普通source轮换仪式、首次启用/历史升级、原生COMMIT未知确认，或A7/A8门户边界的最终逐项核定**。A11最终汇总、A12实体硬件/HTTPS/cookie/黏性路由/DB权限及实际provider资源独立签收继续，不由作者代签。

45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active；不签完整R04.1，不推main、替换现网实例或生产启用。下一步按原A1–A12矩阵收敛上述剩余边界，而非把旧候选证据重标为当前结果。
