# R04 当前原生HTTP：真实COMMIT确认故障与目录读失败

2026-11-26，门户基线`6470da3`；新ignored `.runtime/r04-native-commit-http-20261126`。产品仍精确clean native`ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁、冻结binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`及1718 static。无产品/旧源码/补丁/原冻结binary修改；旧`3ed5d29`独立helper结果保持历史。

## 测试制品与真实HTTP边界

Go `-overlay`仅替换当前`models/db/driver_sqlite_modernc.go`这一文件的驱动注册/验证包装；原文件不写入，连接、SQL和事务仍是实际modernc SQLite。独立构建为明确标记的`gitea-r04-commit-verifier.exe`，版本`28.2.0+dev-r04-verifier-commit-overlay`，**不是原冻结产品binary**。`overlay-identity.json`记录原文件/overlay/映射/测试binary独立SHA；Go元数据即使显示`vcs.modified=false`也不能证明未使用overlay，本批显式记录该差异。

验证包装只在本测试进程设置私有arm路径；未armed时真实驱动正常。仅当选定目标的撤销终态已写入当前真实事务时消费一次arm：rollback模式实际`Tx.Rollback()`后返回固定确认错误；unknown模式实际`Tx.Commit()`成功后返回固定确认错误。没有包装HTTP响应、手写撤销SQL、模型直调或修改第三方缓存。

db/file各全新独立DB370、两个普通非admin账号、实际provider存储，队列/index按进程隔离；顺序使用4931–4932。初始4931是上述测试Web binary，4932是精确冻结控制binary；重启后两者都用冻结产品binary。SSH/Actions/注册关闭，localhost HTTP/non-Secure仅夹具条件。

## 两种provider均首次通过

1. 真实原生HTTP密码+remember登录生成actor、rollback目标、unknown目标和另一账号共四族；未seed目录或手写proof。
2. actor通过4931真实原生撤销路由对rollback目标POST一次：HTTP **500/private,no-store**、无成功redirect；真实驱动回执恰一次rollback、未COMMIT。包含SID hash/remember hash的完整family/token/event私有快照逐字段不变，actor mutation未增加。两个Web的只读状态均active，原目标完整cookie有效；其remember独立真实恢复成功、同族generation1→2，没有增加族。
3. 对不同unknown目标POST一次：真实SQLite COMMIT已成功，随后测试驱动返回确认错误，实际原生路由同样 **500/private,no-store**。两个Web状态页均200读回revoked；target remember已删，恰一条user_id1/operation=revoked/count1审计，actor mutation仅增加1，其余字段/族不变。旧完整/session-only/remember-only跨两个进程全部拒绝；actor、rollback恢复身份及另一账号保持200。不把500解释成已回滚，不重放成功撤销。
4. 两个native实际停止，再以不同PID且**两者均为冻结binary**重启。unknown旧凭据仍拒绝、只读终态保持；rollback目标active，actor/rollback恢复/另一账号各跨两个native均200。目录/token/审计快照与重启前完全一致。
5. 另启动两个冻结binary进程，对本批SQLite实际临时rename权威marker表。两个进程各自旧完整session访问401、remember-only登录500，无新family/token收养或成功撤销审计；不是故障时当匿名成功。finally恢复同一表，marker ID/version/首次时间完全相同，三个控制身份共六次保护访问恢复200，unknown旧目标仍拒绝，目录/token/审计保持。临时表已移除。

每provider四组COMMIT/重启链及一组marker故障；合计四次选定事务注入（每provider rollback/unknown各一次），成功业务撤销不重放。每provider最终4族/1终态/3active，3条remember，1条count1审计。12个自建native生命周期均结束，4931–4932最终无监听。

## 门禁、失败和保全

| 检查 | 实际结果 |
| --- | --- |
| overlay-fmt-current / overlay-build / overlay-metadata | exit0；只有外部overlay副本gofmt，产品源码clean；独立测试Web构建及元数据保留 |
| standard-affected | 当前标准源码7个完整包：141顶层/340通过事件、0 fail/skip，exit0 |
| overlay-affected | 同样7个完整包以该overlay、未armed真实驱动运行：141顶层/340通过事件、0 fail/skip，exit0；不把两次计为680个独立测试 |
| verify-db / verify-file / marker-db / marker-file | 均exit0，真实HTTP/SQLite/进程重启；不是helper代替路由 |

初次overlay-fmt因为runner工作目录在原生source，传入门户相对gofmt路径，spawn ENOENT/exit-4058；原命令/日志保留，仅改绝对工具路径续行，不是产品有效RED。两轮Go包仍有Windows临时SQLite清理file-in-use警告，原件保留。初次复用扫描器的文档路径/泛用字段名随后更正，最终扫描含本批报告；原回执不重标为最终扫描。

32旧SHA索引3432制品、1097产品源及1718 static逐hash保全；89个实际捕获cookie/password/INI/SID/remember/provider缓存及原生证明私有值公开材料零命中。私有DB、原始凭据和敏感快照不入公开索引，私有路径仅记录摘要，防止file-provider SID文件名泄漏；不是所有凭据或Windows ACL证明。[本批SHA索引](r04-native-commit-http-20261126-artifacts.csv)定位ignored原件、命令/退出码和overlay差异。

本批没有重跑门户4474/类型/build/26相关浏览器、完整native产品build/47补丁重放；精确同产品/同native旧证据可复用，不计为本批重跑。原完整浏览器8失败/5条件跳过及Windows SSH ACL失败仍保留。

## 范围与继续

这是当前原生**测试Web进程中的真实驱动/HTTP路由**故障及冻结Web只读/认证/重启联验，比旧独立模型helper多一层真实HTTP证明；仍不宣称在原冻结binary内部注入、生产磁盘断电、任意驱动/数据库、原子跨provider或完全覆盖全部故障。HTTP500本身不能判定提交与否，应按公开managementID只读核对，不盲重放。marker表rename是实际目录读取故障，不是任意文件/inode替换或物理磁盘损坏证明。

A6须最终逐项汇总；门户A7/A8的最终候选/物理故障和Windows未通过边界、A11最终全量及A12独立硬件/入口/HTTPS/cookie/DB权限/运行资源签收继续。45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active，不签完整R04.1，不push main或启用生产、不代签A/C。
