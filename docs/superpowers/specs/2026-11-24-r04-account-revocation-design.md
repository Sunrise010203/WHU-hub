# R04.1 完整账户与跨实例撤销设计

日期：2026-11-24。**路线与本书面设计均已获用户明确批准；开始分批实施，尚未部署。**
本设计仅细化R04.1，不替代全B目标、原F01–F27或A/C独立签收。

## 1. 需求、选择与完成口径

范围来自[完整优先级计划](../../plans/2026-11-24-b-priority-order.md)顺位1与原F01：
登录、约定资料、SSH/GPG、PAT、TOTP/恢复码、WebAuthn，以及原生grant和多实例会话撤销。
资料/公钥已交付子集复用并回归；只提供安全设置链接、Map注销或接口单测不能结项R04.1。

已讨论的两条路线：

- **采用：原生安全自助 + 门户共享撤销目录 + 必要原生会话扩展。** 敏感凭据不经过门户，原生保留账户权威；需要新增小范围原生会话目录与迁移。
- 不采用门户重写PAT/MFA敏感管理代理。虽然界面统一，但会引入第二套凭据/认证边界和更多原生适配，不符合最小权限与本轮最小实现原则。

不扩大四scope `write:user write:repository write:issue read:organization`，不以admin/sudo或反向代理伪造用户绕过失败。
不做学校SSO、企业身份治理、凭据跨节点漫游、新通用身份平台或未经批准的生产切换。
原生自助创建PAT的隔离验收只使用上述授权的最小子集，不创建管理员/全权限PAT。

## 2. 当前证据和不能假设的能力

[账户现状](../../evidence/2026-11-24-r04-account-discovery.md)与
[原生会话核查](../../evidence/2026-11-24-r04-native-session-review.md)保留成功、失败和限制。
既有19项测试、原生4组和真实OAuth6组通过，只证明旧子集；PAT Bearer/OAuth管理仍401。
原生web确有PAT/TOTP/WebAuthn自助路径；原生grant撤销存在，但浏览器session与remember凭据独立。
原生不能按用户枚举session；仅删除底层session不提供跨provider并发防复活保证。

基线门户提交 `4bf649c085255eaaa9392a625c9f3d15bfc4b4e2`；
原生基线 `a8bf87ad67498fe2950969b0a0cbb335796582c1`，冻结binary SHA256
`335001209abd2e674a1bb6fb8d9620b9ae7b37728ea704de45ce67cabbbb920a`。
在独立候选上扩展，不修改旧源码/37补丁/binary/runner或P0冻结物；新候选重新绑定源码与构建身份。

## 3. 四类撤销的准确语义

| 用户动作 | 必须失效 | 不暗示失效 |
| --- | --- | --- |
| 门户撤销单个/其它/当前会话 | 共享目录中被选中的门户会话；其它门户实例的旧cookie也不能再授权 | 原生登录、remember、grant、PAT、SSH/GPG |
| 原生撤销单个/其它/当前登录会话 | 对应原生会话族的全部旧session cookie及关联remember凭据 | 其它会话族、OAuth grant、PAT、SSH/GPG |
| 原生撤销指定OAuth grant | 该grant的旧access/refresh token，以及依赖它的各门户会话后续鉴权 | 原生登录、其它grant、PAT、SSH/GPG |
| 原生撤销/再生PAT或删除本人key | 对应旧PAT/key的实际协议认证 | 其它长期凭据、浏览器会话或其它账号 |

“其它”选取撤销事务执行时已注册的本人记录，排除发起当前记录；不受分页限制。
在撤销提交后独立完成的新登录可以创建新会话，不算复活；旧会话认证不得自动再登记。
不新增含糊的“一键退出全平台”动作，不将这些独立存储操作伪装成一次原子全账户撤销。
已经通过最终授权并派发的外部写入不能撤回；前后授权变化、丢响应和读回不一致依现有契约返回未知并只读核对。

## 4. 组件与数据流

### 4.1 原生安全自助与门户入口

PAT管理、TOTP/恢复码、WebAuthn注册/登录/删除使用原生可信origin和本人的原生认证。
门户不接收密码、TOTP secret/恢复码、WebAuthn私钥、原生cookie或新PAT；不代理原生表单提交。
现有原生自助路由需实测所有权、同源/CSRF、MFA要求和错误路径，不能仅因已有模板就视为安全验收。
新会话管理拒绝冒用/impersonation；涉及现有敏感自助的同类边界若不满足，做必要局部修复而非扩权。

门户增加只读 `GET /api/portal/v1/account/security`，遵循既有账户读开关、本人鉴权、精确grant和private/no-store。
返回当前门户账号与服务端固定的原生applications/security/sessions URL，以及明确的 `native-session` 认证方式。
不接受用户提供URL、用户ID、returnTo或token；不执行GET写入，不支持Demo模拟。
这些入口不证明原生已登录、两端登录为同一账号或原生功能已启用；A必须提示用户在原生核对账号。
新原生会话页直接显示当前原生账号，所有写入始终以其服务端本人身份为准。
此端点仅交接入口信息，不将“有链接”计为PAT/MFA/WebAuthn完成。

### 4.2 原生会话族目录（权威在原生数据库）

新增小型 `UserSession` 模型：内部主键、独立随机公开managementId、认证主体userId、当前session ID的SHA256、
单调generation、createdAt、sessionExpiresAt、rememberExpiresAt、终态revokedAt。
原始session ID/cookie不进入目录或页面；公开managementId绝不是认证凭据。
remember表增加到会话族的内部绑定；一个remember凭据与当前登录session属于同一可撤销族。
会话族的有效期覆盖仍有效的session或remember；两者均过期后不能靠轮换复活，必须重新完成独立登录。
原生期限按服务端配置在完整登录/有效轮换时计算，只读访问不延长；门户仍为固定8小时。

仅在完整登录成功后登记，不在密码验证一半、TOTP待完成或WebAuthn待挑战时登记已认证会话。
接入交互登录、remember自动登录及已有可生成浏览器session的可信认证路径；不能只覆盖密码登录。
会话轮换在原生DB事务中CAS旧generation/session摘要，登记新摘要；remember轮换同时检查并CAS对应token hash和族状态。
撤销在同一原生DB事务中置族为终态revoked、删除关联remember凭据并记录最小审计；所有权条件进SQL。
旧/晚到轮换不能把revoked改回active。provider中的旧数据即使迟到写回，也不能通过目录证明。
原生每次session认证校验主体、摘要、generation、期限与未撤销状态；目录异常时拒绝认证，不回退只查uid。

目录绑定实际认证主体而非临时impersonation目标；退出impersonation也不能恢复已撤销的原始会话族。
新本人账户管理不把管理员impersonation当本人凭据，不支持代办他人会话。
不读取/遍历所有provider blob反序列化查用户；file/db/redis等provider仍只承担opaque session数据存储。
跨provider不承诺底层写入与DB目录原子；目录先成立、失败关闭，provider写失败后只留下不能冒领的记录。
不为本轮新建Redis等资源；所有实际配置要使用的provider须有相应真实门禁，未验证组合不允许启用。

原生web扩展位于 `/user/settings/security/sessions`：本人列表、撤销单个、撤销其它；单个可选择当前。
写操作只接受POST、CSRF、明确确认及公开managementId，不接受任意uid、raw session ID或token。
用户还可只读查看本人记录的active/revoked/expired状态以核对未知结果；他人/不存在ID统一404。
页面不显示cookie/hash、remember token、IP或UA；记录状态不等同设备实时在线。

### 4.3 门户共享目录（不共享OAuth凭据）

新增独立 `PortalSessionStore`，使用现有Node SQLite能力，不引入依赖，不复用会在启动时恢复扫描任务的SecurityStore。
以明确绝对路径 `PORTAL_SESSION_DB_PATH` 配置，同一门户集群的多个进程共享同一私有本机文件。
目录绑定规范Gitea origin和OAuth clientId；绑定冲突、格式/版本不支持、路径不安全或不可读写时启动失败。
拒绝静态目录、链接/硬链接身份混淆、其它业务DB及其sidecar重叠；沿用已验证路径保护，不改宽P0规则。
不把本机SQLite文件放NFS作为跨主机方案；跨主机生产拓扑若需要其它存储，由C确认后补设计/真实验证，不能声称本设计已覆盖。

每条仅保存独立随机managementId、userId、随机进程bootId、createdAt/expiresAt和revokedAt。
不存cookie或其摘要、CSRF、OAuth token、密码、PKCE verifier、用户资料、IP或UA。
认证凭据继续只在该进程Map；cookie没有跨节点漫游能力，实际部署需黏性路由。
Map没有凭据的节点不能只凭目录恢复登录；重启后必须重新OAuth登录，不把持久撤销目录称为持久登录。
旧进程遗留目录记录可保留至原到期，列表称为“未过期会话记录”，不声称所属节点在线。

OAuth成功后、向客户端交付可认证会话前，先登记目录；失败则不交付已登录身份。
匿名/PKCE中间状态不登记为本人会话；已有记录不会在GET鉴权、重启或目录缺失时自动重建。
每次requireUser在上游currentUser调用前后都同时证明本地Map与共享行仍匹配、未过期/撤销；不缓存未撤销判断。
账户单个/其它撤销在BEGIN IMMEDIATE事务内核对发起当前行仍有效、本人条件、被选集合与审计，再提交。
同事务成功后才可报告撤销成功；其它进程不依赖消息或本地缓存失效便能看到终态。
本地Map清理只是优化，不是撤销权威；关掉账户CRUD开关不停止已经启用的认证撤销检查。

继续保留现有列表/DELETE单个/POST revoke-others路径和独立32字符管理ID。
增加 `GET /api/portal/v1/account/sessions/:id`，仅本人可读active/revoked/expired、时间和current，用于未知结果只读核对。
撤销记录至少保留到原expiresAt；不在本轮另造全站留存政策或清理队列。到期记录可清理，但不得以记录缺失重建旧认证。
当前会话撤销后旧cookie立即不可授权；清客户端私有状态，由新的独立登录再读取本人撤销状态。

### 4.4 grant撤销的传播

复用原生本人grant自助撤销，验证当前实现的所有权与原生审计，不新增猜测的RFC7009路由。
同一grant签发的多实例门户token在原生后续currentUser验证时失效；门户清除对应本地身份。
若原生返回暂时错误而非已证明无效，门户拒绝当前请求，不把网络故障伪报成“已完成吊销”。
必须实测旧access、refresh、相关API/Git及无关grant/账号；不能仅检查数据库删除或源码查询。

## 5. 错误、并发与审计

- 未提交的字段/身份/CSRF/feature/维护模式拒绝不派发写入。门户沿用既有账户错误契约，新增只读状态不泄露他人存在性。
- 共享目录忙、丢失、替换、损坏或运行时读失败均拒绝认证，不静默退回Map。授权读取的5xx不能包装成401后自动创建登录。
- 已知事务回滚报确定失败；COMMIT结果无法证明、提交后读回/审计链断裂或响应丢失按UNKNOWN处理，不盲重试、回滚或新建同类凭据。
- 门户revocation审计与撤销行在同一新DB事务；原生审计与族状态在同一原生DB事务。既有SecurityStore可继续记录外围事件，但不承诺两库原子。
- 审计仅记录actor、操作、公开管理ID/计数、时间和确定/未知状态；不记录认证材料或新PAT明文。无结果证明时不能记成确定成功。
- 每次会话轮换、remember刷新、跨进程撤销和重启都要验证终态不可复活；使用确定性屏障测试，不以sleep碰运气。
- 原生/门户不承诺撤销已进入授权事务或已派发的外部I/O。撤销提交后的新认证必须失败；受影响业务继续保留既有最终授权/未知结果边界。

## 6. 迁移、启用和回退

原生新增迁移不破坏既有token/session表数据；未绑定目录的旧session和remember在首次启用强制失效，要求完整重新登录。
不在认证时静默收养旧session；其它PAT/SSH/GPG与grant不被该迁移暗中删除。
首次启用需要维护窗口，排空旧原生和门户进程，防止旧binary绕过目录；本轮不执行真实切换。
原生新配置 `[session] ENFORCE_USER_SESSIONS=false` 默认不启用；启用与数据登记使用原生DB中的单调标记。
启用后配置关闭或候选不兼容标记时必须拒绝启动，不能恢复旧认证；回退只允许仍强制检查目录的版本。
门户共享模式新flag `WEB_ACCOUNT_SHARED_SESSIONS_ENABLED` 严格true/false、默认false，启用要求Gitea和持久文件；
已打开绑定过共享模式的文件不能以关闭flag静默降级。漏配路径的旧进程无法由DB自证，故C必须核对全部实例并排空旧版本。
既有 `WEB_ACCOUNT_ENABLED/WEB_ACCOUNT_WRITE_ENABLED` 仍默认关闭，只控制账户读写，不充当目录强制检查开关。

回退只允许到能理解并强制执行相同撤销标记的版本；不允许恢复旧session目录、旧remember/token或旧DB以复活已撤销认证。
备份恢复/跨主机存储与部署ACL由C核定，缺实际证明不签对应运行条件；不预先假定灾备已完成。

## 7. 最小改动边界

| 组件 | 目标文件/目录与责任 |
| --- | --- |
| 门户认证与管理 | `server/app.ts`、`server/account-session-routes.ts`、`server/account-routes.ts`、`shared/account.ts`：接入共享证明、只读核对和入口契约 |
| 门户新持久边界 | `server/account-session-store.ts`及对应路径校验/测试：私有文件、绑定、终态撤销和事务审计；不抽象通用分布式存储 |
| 原生权威模型 | 新`models/auth/user_session.go`及原生迁移、现有auth_token模型：会话族/remember绑定与数据库CAS |
| 原生认证集成 | `services/auth/session.go`、`services/auth/auth_token.go`、`services/auth/auth.go`、web auth登录/轮换和impersonation边界 |
| 原生本人页面 | 新`routers/web/user/setting/security/sessions.go`与`templates/user/settings/security/sessions.tmpl`，既有web路由和必要locale |
| 门禁与交接 | 门户专项/现有链、独立原生候选构建与补丁、真实隔离验证脚本、账户契约/证据；不修改冻结旧runner/制品 |

这是一个R04.1业务目标内的三个实施小批：原生会话族 → 门户共享撤销 → 原生自助完整真实联验。
小批内核通过不新增业务完成计数。每批计划仅细化当前批文件、有效RED、最小实现和验证命令，不并行开发其它主目标。

## 8. 验收矩阵与出口

| 编号 | 必须提供的权威证据 |
| --- | --- |
| A1 | 当前候选真实OAuth精确四scope；六字段/SSH/GPG生命周期及他人拒绝回归。原生SSH不支持只读的限制不抹除 |
| A2 | 原生本人PAT创建、最小scope允许/拒绝、再生旧值失效、撤销与实际REST/Git认证；token不进入门户/日志/Git |
| A3 | TOTP完整启用/登录/错误码/恢复码一次性与再次使用拒绝/再生旧恢复码失效/停用；不导出真实用户secret |
| A4 | WebAuthn原生注册/断言登录/删除、错误origin/challenge/签名及重放拒绝；虚拟authenticator协议结果与实体硬件签收分开 |
| A5 | 原生至少两个独立浏览器上下文：本人单个/其它/当前撤销，旧session与remember拒绝；他人记录404、CSRF拒绝、impersonation不能代办 |
| A6 | 原生轮换/remember竞态、撤销中迟到provider写、进程重启、遗留session/remember强制重新登录、DB故障、未知提交只读核对；实际所用provider真实验证 |
| A7 | 至少两个独立门户进程共享私有DB，分别完成真实OAuth；跨进程单个/其它/当前撤销、其它账号不变、分页之外记录仍被正确选取 |
| A8 | 门户鉴权中途撤销、新登录与撤销事务顺序、进程崩溃/重启、目录替换/损坏/忙、审计失败、COMMIT未知/丢响应；无凭据持久化或旧会话复活 |
| A9 | 原生撤销指定grant后两门户旧cookie、旧access/refresh与API/Git失效；原生登录、其它grant/账号不被错误注销；重新授权明确算新登录 |
| A10 | 新旧接口feature/维护/CSRF/错误和入口安全；共享边界触及的既有Projects/Issue/PR/文件/组织等当前身份与授权链回归，不只跑账户专项 |
| A11 | 最后候选`npm test`、`npx tsc --noEmit`、`npm run build`及浏览器相关测试；原生相关完整包、迁移、独立构建/补丁身份与真实联验，历史失败保留 |
| A12 | A确认入口/账号核对/撤销后私有状态清理与可用性，C确认HTTPS/cookie/黏性路由/DB权限/实际provider及运行资源，签收主体不是作者代签 |

A1–A11为R04.1本地B后端/API完整验收出口，不因某一小批通过先改VERIFIED；必须记录A12的交接契约及实际资源条件。
A12独立产品/运行签收按原计划逐批协作、最终在R11.2汇总，不能提前代签，也不将其静默移出全B范围。
缺硬件、协议、C实际资源或独立签收时分别保留未完成/未签收项；本地B验收不等于完整产品或生产验收，不以mock/源码/链接/接口数或测试数代替。
每个验收完成的阶段正常集成并同步GitHub main（用户已授权），遇到远端新提交先审查集成并重跑受影响门禁，不force push。
main同步、实际部署和启用分别记录；生产部署/开关仍须另外明确授权。完整B目标始终保留。

## 9. 设计流程记录

- 已完成：现状与原需求检查；无视觉设计问题，故不启用视觉伴侣；替代路线比较；用户确认完整推荐路线。
- 自审已完成：范围、凭据边界、会话终态、跨存储非原子、旧版本启用/回退、验收逐项对应及链接/占位检查。
- 自审纠正：明确会话有效期及默认关闭配置；分开R04.1本地B验收与R11.2最终A/C签收，不新增错误的跨阶段阻塞，也不取消最终签收。
- 书面门禁已通过：用户回复“通过”；第一小批按 `docs/plans/2026-11-24-r04-native-session-core.md` 执行，不再重复请求设计确认。
- 本文不是实施/生产签收；未将原生自助存在或共享目录设计写成已完成能力。
