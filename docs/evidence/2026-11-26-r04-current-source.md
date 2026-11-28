# R04 当前 ec26962：OAuth source 普通轮换与完整登录

2026-11-26，门户基线`4c7a8a4`；新ignored `.runtime/r04-current-source-20261126`。精确clean native`ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁、binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`及1718 static，不改产品。旧[`37a5bab`source检查点](2026-11-25-r04-oauth-source-runtime.md)保持历史，不重标为当前结果。

## 两种provider的当前真实链

db/file各全新DB370、两个普通非admin账号和两个native OS进程；共享各自实际provider存储，队列/索引按进程隔离。顺序使用4911–4912；localhost HTTP，仅隔离测试配置，SSH/Actions/注册关闭。

- 两个独立真实Chromium上下文在原生页面完成密码登录，两个native均接受。此仪式**不勾remember**，remember真实竞争/撤销另见[当前双provider证据](2026-11-26-r04-final-session-providers.md)。
- 普通owner通过原生应用表单HTTP创建confidential app；CLI仅配置隔离Gitea source。严格scope `write:user write:repository write:issue read:organization`，使用自身真实原生authorize/grant/token/profile/callback服务；不是mock IdP、管理员代理本人、学校身份或独立企业IdP治理。
- 实际`/user/oauth2/r04local`调用gothic Save→RegenerateSession，同一family/managementID的generation 1→2、SID cookie更换，族数保持2。轮换前完整cookie跨两个native均303→login；轮换后身份及另一账号跨两个native均200。
- 完整授权、同意、服务端code exchange/profile与callback完成一条本人external link；族数仍2。没有手写proof、seed目录或仅运行独立helper。
- 新独立浏览器上下文看到source入口，其独立HTTP cookie jar发起callout，授权由已登录owner批准；完整callback只新建一个本人generation1族。明确将真实完成的cookie state加载回该独立浏览器，实际原生会话页通过；不是把HTTP客户端操作说成全UI点击仪式。
- 该新source身份通过第二native只撤销原轮换族一次，原轮换前后cookie跨两个native均拒绝；source新族及另一账号保持。每provider恰3族/1终态、1条user_id=1/count1撤销审计。
- 两个native均实际停止再以不同PID启动；原轮换前后cookie仍拒绝、新source登录及另一账号跨两个native均200，目录/link/审计与重启前逐字段一致。最终本批native及三浏览器上下文全部停止，4911–4912均不监听。

## 门禁与原件

| 检查 | 结果 |
| --- | --- |
| verify-db-current / verify-file | exit0，各6组真实当前链；绑定/授权/成功撤销均未重放 |
| native-source-related | 4个完整包models/auth、services/auth、modules/session、services/auth/source/oauth2，**104顶层/270通过事件、0 fail/skip，exit0** |
| 构建身份与保全 | clean当前native、精确binary及1718 static；30旧索引3077制品、1097产品源逐hash不变 |
| 实际凭据扫描 | 42个捕获cookie/password/code/state/client secret/native external token/SID hash私有值；公开副本零命中 |

初始`verify-db` exit1：复用浏览器helper错误假定第三个admin夹具存在，实际只有两个普通账号，在浏览器启动前失败。原脚本/私有错误/回执及空会话目录保留；续行复用同一已建库/账号，仅移除验证器admin引用并独立启动新进程，不增加admin、不重复建号或应用/绑定/撤销。手动定位该helper的一次相同TypeError亦未计通过；不是产品有效RED。CLI遵循新快照ref，不使用Playwright库或测试框架替代真实页面。

冻结器首轮误期望审计operation为`single`，实际产品契约为`revoked`，exit1及原件保留；仅修正验证器精确值，不改审计实现。第二次扫描从已去敏日志重建值集合时仅计40个，原回执保留；修正扫描器同时解析private原始日志后恢复42个实际捕获值并重新零命中，未删除或覆盖原始敏感日志。两者均不是产品有效RED，也未为验证器重放成功业务。

实际扫描发现本批`db-current-1.log`、`file-current-1.log`含OAuth code/state，原字节保存在ignored private，公开副本遮盖实际敏感值；**不声称原生全站日志无敏感信息**。私有DB、INI、external tokens、cookie及provider文件不进入公开SHA索引，私有路径只输出摘要，防止文件名SID泄漏。不是全部凭据、Windows ACL或HTTPS证明。

[本批SHA索引](r04-current-source-20261126-artifacts.csv)定位ignored原件。本批未重跑门户4474/类型/build/26相关浏览器、完整native build/47补丁重放；精确同候选已冻结证据保留，不计为本批重跑，旧完整浏览器8失败/5条件跳过及Windows SSH ACL失败不抹除。

## 未完成边界

本批补A6当前普通source消费者，不签完整A6/R04.1。首次强制启用、历史binary/schema升级、原生COMMIT未知及只读核对仍需最终候选逐项核定；门户A7/A8故障、A11最终汇总和A12独立硬件/入口/HTTPS/cookie/路由/DB权限/实际provider签收继续。自托管同一native兼作RP/provider不证明非学校企业身份/停用治理。

45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active；本地检查点，不push main、不替换现网或启用生产，不代签A/C。
