# R04 最终候选双门户真实联验

2026-11-26，门户基线`b93995b`，新ignored `.runtime/r04-final-portal-runtime-20261126`。1097产品源不变；原生仍精确clean `ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁，冻结binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`、1718 static逐hash复用。无产品/旧证据/原生修改、无驱动hook；本批不是A8全覆盖、A11/A12或完整R04.1签收。

## 真实拓扑和结果

全新DB370、实际native db session provider、两个普通非admin账号、本人原生Web OAuth app；两个独立OS门户进程/Map/boot共享新本机私有SQLite。native实际监听4943，origin4940透明代理转发真实请求/响应，仅屏障时暂扣实际currentUser的200；门户4941/4942使用未改createApp及真实token/currentUser。worker只旁观复制token响应到private，不改内容/状态。localhost HTTP/non-Secure为夹具，不证明生产HTTPS/ACL/跨主机能力；SSH/注册/Actions关闭。

| 检查 | 实际结果 |
| --- | --- |
| 原四scope真实OAuth | 33次原生密码remember→authorize/grant→PKCE S256→callback/token/currentUser；每次精确`write:user write:repository write:issue read:organization`，未seed门户目录或mock身份 |
| 跨进程单个撤销 | 另一worker目标旧cookie保护读401；`/me`为200/user:null。本人只读revoked；重复撤销revoked0，无新增审计。错节点cookie不能从共享目录恢复凭据 |
| 所有权/输入/CSRF | 他人/不存在ID404；缺确认400、错误CSRF/跨Origin403；目录及审计不变 |
| 分页/其它撤销 | 21次新增真实OAuth使本人22条active，分页20+2，actor在第二页；revoke-others选中全部21条，旧cookie全部401，actor及另一账号保持 |
| 当前撤销 | 清cookie，旧身份401；独立本人witness只读原管理ID为revoked |
| 鉴权中途撤销 | 确定性屏障收到真实native currentUser200后暂停交付；另一门户先提交目标撤销，释放后迟到认证401，仓库读取派发0次 |
| 登录/撤销顺序 | 撤销前已完成登录被终结；事务提交后独立完整OAuth创建不同active ID，不算旧身份复活 |
| 同事务审计/锁 | 实际INSERT审计ABORT、另一SQLite连接持BEGIN IMMEDIATE写锁，实际撤销均503/SESSION_DIRECTORY_UNAVAILABLE，无新cookie；完整目录/审计逐字段不变，原凭据仍有效 |
| meta/硬链接故障 | 实际meta version2、活跃主文件硬链接nlink2，使两门户及另一账号失败关闭503、无新cookie/成功撤销。恢复原version/移除自建别名后原身份可用，无新登录掩盖凭据丢失 |
| 活跃主文件替换 | 实际rename返回**EBUSY**，未移动、未绕过句柄保护，原身份/终态保持；**不是路径/inode替换通过** |
| 丢HTTP确认 | 一次性loopback传输门接收实际成功撤销200后断开客户端；客户端网络失败，派发1次、成功审计新增1条。另一身份GET原ID核对revoked，目标401，无成功写重放；不是内部COMMIT注入 |
| 崩溃/重启 | 直接持有worker句柄，分别突然终止A/B并用不同PID/boot重启。持久active记录不能恢复旧cookie；未崩溃节点有效，新OAuth正常，既有终态跨双重启保持 |
| 真实证明页损坏 | 外部无业务变化COMMIT/checkpoint后，真实meta rootpage/page-size确定offset，仅将btree类型字节改0，其余字节相同。两个门户、另一账号和一次实际撤销均503，无新cookie；独立SQLite读取errcode11/SQLITE_CORRUPT |
| 损坏后启动 | 正常停止门户，两个实际worker分别启动均ready前exit1/SESSION_DIRECTORY_UNAVAILABLE，不listen、不重建/恢复目录。最终损坏主文件hash保持 |

14组联验通过；健康终态33行，27 revoked、6未过期active记录，6条成功撤销审计计数合计27。active记录包括崩溃前遗留行，不代表节点在线或凭据仍有效。最终故障目录保持损坏，健康快照仅private只读核对，不覆盖回去掩盖结果。

## 命令、失败和保全

- `prepare-native`、`init-native`、`create-client-current`、`verify-current`均exit0。7个完整门户账户/会话测试文件`account-service`：53通过、0 fail/skip、exit0。未在本批重跑全服务/类型/build/浏览器或Go/build/47补丁重放；同产品旧门禁可复用但不重标本批A11。
- 首轮验证器在同一事件循环承载透明代理却同步等待create-client子进程，阻塞代理处理；未创建本人app/会话（续行前实际SQL核对均0）。核对精确路径/父PID后只终止该自建create-client子进程，原验证器exit1并通过finally停止所持native；原子进程退出4294967295/停止记录/脚本保留。改异步等待的新脚本续行，不改产品、不重放成功写入。初版潜在局部变量遮蔽同时在新脚本修正，不称产品RED。
- 本批8个native/portal生命周期（首轮native1、最终native1、门户初始/重启/损坏拒绝共6）均停止；崩溃2次和预期拒绝启动2次分别记录，最终4940–4943无监听。没有操作其它本地部署。
- 33旧SHA索引3539制品、1097产品源与1718 static逐hash保全。271个实际捕获cookie/CSRF/client-secret/password/INI/code/state/access/refresh私有值，对公开材料及实际门户DB/健康private门户快照零命中；native日志code/state原件private保留、公开副本去敏。不冒称产品原日志无敏感值、全凭据扫描或Windows ACL证明。
- 原生DB、配置、凭据、门户DB和私有快照不入公开索引；私有路径仅摘要，防止文件名泄漏。[本批SHA索引](r04-final-portal-runtime-20261126-artifacts.csv)定位ignored脚本、回执、去敏日志及构建身份。

## 未关闭的边界

当前候选A7本机双进程/真实OAuth/分页与本批列出的A8场景成立；内部COMMIT确认错误另见[真实驱动HTTP证据](2026-11-26-r04-portal-commit-ack.md)，不是本批丢响应的同一故障。Windows活跃路径/inode替换仍未通过；旧sqlite_schema缓存下损坏仍200的历史结果见[物理故障证据](2026-11-25-r04-portal-physical-faults.md)。本批只证明被实际读取发现的meta损坏失败关闭，不证明即时任意页bitrot检测。

继续A6/A8逐项汇总、A11最终门禁及A12入口/账号核对/私有状态清理、硬件/HTTPS/cookie/黏性路由/DB权限/provider/资源独立签收。历史完整浏览器8失败/5条件跳过及Windows原生SSH ACL失败保留，未因专项通过消失。45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active，仅本地检查点，不推main/启生产、不代签A/C。
