# R04.1 file provider 迟到写、remember竞争及普通轮换边界

2026-11-25。延续Task4，**不是完整A6、R04.1或生产签收**。本批没有产品源码变更。

## 独立运行身份

- 原生仍clean `3ed5d29ab19e0e4d3bd95b67caab8adb43781af2`，复制前复核精确冻结binary，SHA256 `aeb5074052bb454ab5f2a9e53c2f7a4dcae9c4f02356757d44c7229df494a586`；只读复用并复核1718项static，不称新build或全包测试重跑。
- 全新独立SQLite DB370、两个普通测试账号、实际 `VirtualSession → FileProvider`、共享DB/session目录、每进程独立queue/index。仅localhost:4851/4852、HTTP/cookie-secure=false；SSH/注册/Actions禁用。没有新身份scope、学校SSO或生产变更。
- 本轮用真实HTTP原生密码+remember登录，不直接插入会话族；运行脚本从冻结DB批次复制后按明确锚点适配新目录/provider/账号/cookie/端口，未改旧脚本或旧DB。初始原生PID68232/54276，重启后PID67060/65184。

## 实际结果与证明范围

| 场景 | 观察与断言 |
| --- | --- |
| file迟到写屏障 | 独立链接当前原生包的Go进程读取真实密码登录产生的file store与proof，打印ready后等待stdin；另一原生进程真实POST撤销目标并确认目录终态，随后才放行实际`store.Release()`。Release成功但前后proof均拒绝；两个原生端口旧完整cookie和remember-only均拒绝，本人只读状态200 revoked/no-store |
| 同remember竞争 | 同一真实remember同时向两原生进程GET login，实际303/200；两个保护页只有一个200，另一个303登录，原族generation只从1到2、没有新增族。原生POST撤销后赢家cookie也拒绝；计数明确是随后撤销后的token0，不冒称竞争刚结束时为0 |
| 撤销/remember顺序 | 分别实际revoke-first、restore-first和同时派发；前者generation1，后者成功恢复到2再撤销，同时派发本次观察到generation1。最终目标均revoked、token0、各1条审计、凭据不能认证。并发派发不是控制DB锁交错的证明 |
| 普通已认证轮换共同入口 | 独立helper以真实密码登录的私有状态为输入，实际SDK Sessioner/VirtualSession/file读取已认证store，调用原生`session.RegenerateSession`，没有seed用户/proof或mock store。保持同managementID/主体，generation1→2、SID改变、族总数不变；旧proof拒绝，新proof由原生`Session.Verify`接受，并真实持久化file store |
| 轮换后的产品消费 | helper生成的新cookie在两个冻结原生Web进程的真实会话管理页均200/no-store，原完整cookie访问保护页均303登录。随后真实原生POST当前撤销303登录，新cookie跨两个端口均拒绝，无关账号保持200 |
| 两进程重启 | 停止两个旧PID再启动两个新PID；两个端口分别重放原cookie、普通轮换后cookie、迟到写目标及remember竞争赢家的完整/remember-only状态均拒绝，无关账号原cookie保持200 |

**边界不混淆：** 迟到写来自独立实际provider进程，不是暂停冻结原生handler；普通轮换发生在链接当前原生包的helper、实际SDK middleware和`httptest` HTTP recorder中，后续消费由冻结原生Web二进制真实HTTP验证。**未声称直接触发原生OAuth source完整仪式或在原生路由内部暂停普通轮换**。原生普通轮换消费者的产品认证仪式仍保留在完整A6/账户联验范围内，不因helper通过宣布完成。

## 终态、材料与继续执行

- 只读DB核对：owner6族全部revoked，other1族active，6条审计各count1，owner remember0、other remember1。所有本批原生/helper进程已停止，4851/4852不监听，无其它实例被关闭。
- 4份原生日志扫描测试密码/密钥、12份私有cookie状态及其片段、provider文件名SID、族SID hash及当前token hash无命中；限这些夹具/日志。
- 保留夹具更正说明：普通轮换验证脚本曾删除猜测的`i_like_gitea` cookie，检查实际源码后确认默认remember名为`gitea_incredible`，所以该步是no-op。故其撤销前旧状态实验实际上是完整cookie请求，不称纯session-only或remember-only；不覆盖原脚本。撤销后及重启的remember-only实验明确删除实际session cookie后调用真实login，范围不受此标签错误影响。
- 原件 `.runtime/r04-native-session-runtime-file-races-20261125`；[54条制品索引](r04-native-session-runtime-file-races-20261125-artifacts.csv)，排除凭据/INI/DB/私有cookie-state。前十份原生会话索引840条逐hash保全，当前native仍clean；helper构建/执行退出0不替代原生全包测试。
- Task4原生基础接线与file/db权威终态已有冻结证据；普通轮换产品消费者完整仪式、其它认证路径及A1–A12仍未全验。可在同一R04.1内继续已批准的门户共享目录小批，**不提前启用、push中间内核或改VERIFIED，也不取消剩余原生联验**。
- 45目标保持12 VERIFIED / 2 IN_PROGRESS / 31 TODO，全B active。没有main push、生产部署/开关或A/C代签。
