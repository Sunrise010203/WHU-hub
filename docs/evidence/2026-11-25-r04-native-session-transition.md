# R04.1 file/db 首次启用与旧凭据拒绝局部证据

2026-11-25。Task4延续，**不是完整历史版本升级、A6、R04.1、全B或生产签收**。没有产品源码变更。

## 候选及隔离

- clean原生仍为 `3ed5d29ab19e0e4d3bd95b67caab8adb43781af2`；核对后复制精确冻结binary，SHA256 `aeb5074052bb454ab5f2a9e53c2f7a4dcae9c4f02356757d44c7229df494a586`。只读复用并逐hash复核1718项static，不称重新build或全包测试重跑。
- 两份全新独立SQLite DB370及测试账号，分别使用实际 `VirtualSession → file`（4831/4832）和 `VirtualSession → DBProvider`（4841/4842）；每个case两个独立原生进程、共享各自DB/session，队列/index目录按进程隔离。
- SSH、注册、Actions关闭，仅localhost HTTP/cookie-secure=false。凭据、INI、DB、cookie状态保存在ignored case目录。无学校SSO、scope、生产或额外外部资源变化。
- 关闭配置不写 `ENFORCE_USER_SESSIONS`，实际验证默认false。先用**同一冻结binary在首次启用前**真实密码/remember登录，生成真实uid-only provider会话及未绑定族的remember，不手写proof/目录行。**这不是从历史binary或旧schema升级的证明**。

## 两个provider均实际通过的流程

| 步骤 | 观察与断言 |
| --- | --- |
| 未启用 | 两次真实密码+remember登录，原生保护设置页200；remember-only经原生login恢复303，恢复后的保护页200。会话族0、marker0，原生会话管理页404，保持原disabled行为 |
| 排空再首次启用 | 停止两个disabled进程，再依次启动两个enabled进程；实际生成唯一marker ID1/version1/有效时间，族仍为0 |
| 原凭据不收养 | 在两个端口分别重放旧完整cookie、仅uid-session及仅remember：前两者303登录，后者200登录表单且没有恢复身份。两份实际旧状态共12个HTTP结果/每provider，族始终0；不以删除provider文件代替认证拒绝 |
| 完整重新登录 | 两普通账号完整密码+remember登录，各自新建generation1族，并在两个端口访问管理页200；不把原remember恢复当完整新登录 |
| 禁止关闭恢复旧认证 | 停止两进程，使用未配置强制模式的原配置启动；两个provider的进程均实际退出1、未监听，fatal原因是持久强制状态不兼容。marker未改，不以关闭flag绕过终态 |
| 强制模式重启 | 再启动两个enabled进程，marker连同首次时间完全相同；两账号原新cookie跨两个新进程均200，没有再次登记族或收养旧凭据 |
| 当前撤销及无关账号 | 真实POST撤销owner当前族303；两个端口重放撤销前完整状态均303登录，other仍200。最终每case owner1族revoked、other1族active、审计count1 |

最终每case仍有**2条未绑定的旧remember记录**及1条other绑定remember；旧记录未因迁移暗中删除，但启用模式实际拒绝其认证。不能将残留记录写成仍有效，也不能声称全token表清空。

## 原件及未完成事项

- 总执行退出0。14个web进程生命周期（含两次预期拒绝启动）及6次migrate/建号CLI日志均保留；预期启动失败不计异常成功。
- 20份进程日志扫描密码/密钥、10份私有cookie状态及其片段、provider SID、族SID hash、当前remember token hash未命中。两份DB只读核对终态，四个端口均不监听。全部仅停止本脚本持有的子进程，未操作其它实例。
- 原件 `.runtime/r04-native-session-transition-20261125`；[64条制品索引](r04-native-session-transition-20261125-artifacts.csv)，不包含case内凭据、配置、DB或cookie-state。前九份原生会话索引776条逐hash保全，旧文件未覆盖。
- 原生普通已认证regenerate、file实际竞争/迟到provider写等A6运行覆盖仍未全部收口；历史binary/schema版本迁移、其它provider、真实生产维护窗口及C的HTTPS/ACL/多主机签收未证明。
- 门户共享目录、PAT/MFA/WebAuthn/grant与Git/API/多门户完整联验及独立A/C签收仍在完整范围内。矩阵保持12 VERIFIED / 2 IN_PROGRESS / 31 TODO，全B active；本批为本地检查点，未push main、部署或启用生产，完整阶段验收后才同步main。
