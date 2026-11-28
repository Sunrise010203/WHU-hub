# R04 A1 当前账户与原生 GPG 错误终止检查点

2026-11-26；接续门户`21b102a`。这是批准设计 A1 的本地后端/API检查点，**不是完整 R04.1、main 更新或生产签收**。45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active。

## 最小产品变化

- 批准的`GET /api/portal/v1/account/security`原先真实404；3项行为RED后接入当前本人、固定原生设置URL、private/no-store及原账户读flag。拒绝query/body/目标账号/URL/token，独立于写flag和维护写门禁，Demo拒绝。无UI、scope或生产开关变化。
- 返回`authentication:"native-session"`只表示原生独立认证，**不证明原生已登录、两端账号相同或相关功能启用**。A必须提示原生账号核对，尚无A独立签收。见[账户契约](../backend-account.md)、[门户测试](../../server/account-security.test.ts)。
- 真实原生GPG他人验证返回500后继续全局读取并追加key元数据；删除/不存在key的行为RED另复现空数组panic。0046只修复错误后立即返回、不可用owner key404、最终本人过滤与空集合处理，不改模型事务/schema/依赖/路由。没有新增跨请求验证/删除原子性承诺。

## 精确原生身份

| 项目 | 值 |
| --- | --- |
| 冻结父候选 | `37a5bab8d2fbc6970cc3c1408b93e1da902ba449`，原45补丁/source/binary不改 |
| 新clean候选 | `61e5f31cfbb60958297bc0d7c5305d97a3e23c29` |
| 补丁重放 | 0001–0046，从`6b5abfce8e722329ceb1411e39f06158e8a95efd`新index逐份check/apply |
| 精确tree | `e00885ab35eaa868853def05b36ceef7656cc32e` |
| 新binary SHA256 | `63e5666e05502342a8be36c0d812c16458004b8c14d988b3a61db44831633678` |
| 构建 | `-trimpath`、sqlite/sqlite_unlock_notify、CGO=0，metadata确认上述revision及`vcs.modified=false` |
| static | 原1718文件逐项SHA不变 |

新binary只用于自建隔离端口4860；不替换旧binary/实例。补丁与说明见[0046](../../ops/gitea-extensions/review-isolation/0046-native-gpg-verification-owner.patch)、[原生说明](../../ops/gitea-extensions/review-isolation/README.md)。

## 最后真实链

新SQLite原生DB、普通owner/other、真实双门户4861/4862，共享会话目录；原四scope精确`write:user write:repository write:issue read:organization`，真实PKCE/authorize/grant/code exchange/currentUser，不seed登录或模拟上游。所有私钥、签名、challenge、code/state和access/refresh只在ignored private。

1. 最后61e5f31候选重新完成双身份真实OAuth，固定入口只含本人ID/login及配置origin；旧版本入口404保留。原四scope不能列/创建PAT，原生返回401。
2. 六字段全部真正改变，原生独立`/user/settings`逐项读回；另一账号不变。陈旧revision409、禁止email400、错误CSRF403，最终资料不被这些失败改变。
3. 新SSH公钥经门户创建201/本人列表、他人删除404/陈旧409；实际原生Chromium表单读取challenge，用本地OpenSSH私钥签真实`sshsig`。无效签名保持unverified、有效签名原生303且verified；本人删除一次，原生集合无此key。
4. 修复前已创建/验证的GPG先只读核对后续行，不重放成功创建；新binary下有效200/无效422、他人404且响应无key元数据，删除一次后旧有效签名404。
5. 另在最后候选显式创建**新的GPG管理ID**，完整门户public-only创建/本人列表/他人404/陈旧409、原生真实challenge签名有效200/无效422/他人404、本人删除与删除后旧签名404全部通过。私钥只在受检自建临时GPG home使用；准确停止本home agent、私有封存后，仅删除核对canonical父路径/prefix的自建临时目录。
6. 真实重启最后native和两个portal：四条重启前门户cookie401；原生原会话和旧access token控制组仍有效，六字段/另一账号与空key集合保持，删除后验证仍404。双门户重新真实OAuth后资料/入口/key读回通过。没有借重启重建数据库或恢复已删key。

这证明原生所有权签名仪式，**不是 SSH Git transport、实体硬件、并发网络屏障或 PGP密钥数学撤销**。个人SSH仅`access:account`，read-only请求400；GPG key ID不当完整fingerprint。协议/真实运行及独立签收边界保持。

## 运行门禁与保留失败

原件：ignored `.runtime/r04-account-current-20261126`，见[SHA制品索引](r04-account-current-20261126-artifacts.csv)。

| receipt前缀 | 结果及边界 |
| --- | --- |
| account-entry-red / security-tests-red | 真实404及3行为测试失败，exit1；不是缺模块RED |
| security-tests-green / security-typecheck / portal-build | 3/3、类型与标准build均exit0 |
| full-service | 标准`npm test`，4474通过/0失败/0skip，exit0 |
| gpg-route-behavior-red | 父产品2顶层行为测试失败：他人500/响应含key、缺失/删除key panic，exit1 |
| gpg-route-green | 最小修复后2顶层/6通过事件，exit0；完整当前handler包 |
| native-gpg-full | 11完整相关包：10包通过，171顶层/425通过事件，0skip；asymkey包的`TestFromOpenSSH/rsa`和`ed25519`因Windows私钥ACL失败（父测试亦fail），整体exit1，**不称全绿** |
| native-asymkey-parent-baseline | 未改clean37a5bab完整asymkey包，同名失败与相同`UNPROTECTED PRIVATE KEY FILE`/未知SID原因，exit1；未删除/跳过测试或修改系统ACL |
| native-fmt / native-gpg-lint | 全fmt、当前handler完整包Linux lint，exit0/0issues |
| native-gpg-build / native-gpg-binary-metadata / native-gpg-export | 新clean独立构建、metadata及46补丁精确tree重放，均exit0 |
| verify-account-gpg-final / verify-account-gpg-lifecycle / verify-account-final-restart | 上述最后候选真实链及重启均exit0 |
| browser-related | 原portal/security/management-writes三完整浏览器文件26通过/0失败/0skip，exit0；隔离5494/Demo，不代替真实OAuth或全浏览器 |

首个SSH HTTP夹具漏实际原生隐藏title/content，200表单报错而未验证；保留原exit1，改用真实浏览器完整表单后才通过。一次续行脚本重复const语法失败发生于执行前，原文件/exit1保留。首个native runner准备因已有文件EEXIST失败，随后误用父runner所得`gpg-route-red`是“no test files”/exit0，**不作为RED或行为通过**；新独立runner的`gpg-route-behavior-red`才是有效RED。一次非PTY native启动因stdin结束自行停止，单独receipt保留；正式live/restart均为后续自建PTY实例。

历史完整浏览器311通过/9失败/5条件skip及纠正夹具后的基线8项相同失败仍在[共享会话检查点](2026-11-25-r04-portal-shared-sessions.md)，本批26通过不覆盖或抹除它们。父Windows SQLite临时文件清理警告也保留，不混同业务断言。

## 保全与剩余出口

- 21个旧索引/1823旧制品逐份bytes/SHA保全。1096旧产品文件中仅3个账户源文件有意改动，另新增账户安全入口测试；**不写1096全部未改**。没有改A UI、环境或旧冻结runtime。
- 实际捕获的118个私有值（含SSH/GPG私钥材料、签名/challenge、cookies、OAuth/PAT相关值）对公开文本与5个门户DB零命中。3个native日志公开副本实际值去敏，原件私有保留；这不是完整凭据审计或Windows ACL签收。
- 扩展扫描首轮误把日志去敏占位符`[redacted]`再次当实际secret，8个公开文件误报/exit1已保留；没有删文件或抹掉实际值。最终collector排除该固定占位符、重新从私有原始日志采集真实值，118值对172顶层公开文本、浏览器文本、5个门户DB及本批10个交付源码/文档零命中，`credential-scan-complete` exit0。原始零命中扫描与这次夹具失败并存。
- 自建4860/4861/4862/5494最终均不监听，原生/门户业务状态和私有材料哈希保留；不提交DB、原始认证响应或secret。
- 继续对**最后61e5f31候选**重跑A2/PAT、A3/TOTP、A4/WebAuthn及A9 grant；Projects/Issue/PR/文件/组织真实相邻链、A10/A11最后完整门禁仍需完成。A8 Windows replacement/缓存bitrot与COMMIT证明边界保持，不能把本批当全A8。
- A12页面/账号提示/私有状态清理、HTTPS/cookie/路由/ACL/provider及运行资源须A/C独立确认，作者不代签。完整R04.1阶段出口前不推main；生产部署/启用另需授权。其余全B目标没有取消或改成完成。
