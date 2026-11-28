# R04.1 最后候选逐项验收矩阵

2026-11-26，接续`187c9aa`及`494d395`，依据[已批准设计第8节](../superpowers/specs/2026-11-24-r04-account-revocation-design.md)。完整A1–A11现已逐项对照同候选证据，新增[Linux实际替换](2026-11-26-r04-linux-inode-runtime.md)补齐A8缺项；**R04.1 VERIFIED仅指本地B后端/API出口，NOT_DEPLOYED**。全B仍45项：13 VERIFIED / 1 IN_PROGRESS / 31 TODO，goal active；A12未独立签收且仍在R11.2范围内，不代签或重定义原要求。

当前原生精确clean `ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁/tree `235ad87913864fafd7b8d7a485494d4f19e0036c`，binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`及1718 static。门户1097产品文件从最终账户入口修复后逐hash不变，后续本地提交只补验证/文档。表中“本地已证”不等于A/C独立、任意部署或生产签收。

| 项 | 要求逐项对应与当前权威证据 | 判定/剩余边界 |
| --- | --- | --- |
| A1 | [当前完整账户链](2026-11-26-r04-db-account-current.md)：双普通账号真实精确四scope OAuth；六字段全部实际改动及独立原生读回/重启；SSH/GPG public-only创建、本人列表、他人拒绝、陈旧revision、真实挑战签名/验证/删除及删除后拒绝 | 本地约定链已证。SSH仅account访问，拒绝虚构read-only；签名仪式不是Git SSH transport。原生GPG key ID不是完整fingerprint，verify/delete不承诺跨请求原子 |
| A2 | [最后PAT链](2026-11-26-r04-db-final-credentials.md)：普通本人原生创建、scope允许/拒绝、REST/Git HTTP读推、一次再生后旧值拒绝、一次删除及真实重启、独立PAT/账号/原生/门户控制组 | 本地已证，敏感材料private/去敏不入门户或Git；门户四scope管理PAT仍401，不以管理员或宽scope绕过。不是所有长期凭据的统一原子撤销 |
| A3 | [最后TOTP链](2026-11-26-r04-db-final-credentials.md)：真实启用、错误码、密码中间态无族、TOTP/恢复码登录、已用码重用拒绝、两次再生旧码失效、停用与重启 | 本地已证，使用隔离账号，不导出真实用户secret；邮件密码重置不是本条已证能力 |
| A4 | [0047最后WebAuthn](2026-11-26-r04-readonly-release.md)：原生JS注册/二次验证/passkey、错误origin/challenge/签名、精确重放、另一账号、删除、零counter、实际native重启及后台请求保留 | 软件协议本地已证；虚拟authenticator不是实体硬件。旧cookie重放实际missing-session500但不完成登录，不伪称403/完善错误体验；A/C实体设备/入口可用性未签 |
| A5 | [当前双provider链](2026-11-26-r04-final-session-providers.md)：两个独立真实浏览器上下文密码remember、本人单个/其它/当前、跨双native旧full/session-only/remember拒绝、22条分页、他人404/CSRF/impersonation拒绝 | db/file约定本地认证/HTTP链已证。撤销使用实际浏览器cookie的真实HTTP，不冒充按钮点击或A页面可用性签收 |
| A6 | 同上记载真实remember单赢家/三种撤销顺序、显式Set脏provider迟到Release、同事务审计ABORT/实际双重启；[当前OAuth source](2026-11-26-r04-current-source.md)补普通同族轮换/独立登录；[历史升级](2026-11-26-r04-historical-upgrade.md)补实际a8bf87a DB368→370、旧数据保全/首次强制拒绝/防关闭降级；[原生HTTP COMMIT](2026-11-26-r04-native-commit-http.md)补真实rollback/已提交确认错误、只读active/revoked及双冻结进程重启、真实marker故障 | 所列db/file、SQLite本地证据已汇总。COMMIT注入在明确独立的单驱动overlay测试Web，真实冻结Web为控制/重启，不谎称原binary内部断电。迟到写为精确源码provider探针，不是暂停原生handler；不签Redis/其它DB driver/任意升级/混部/灾备 |
| A7 | [最终双门户](2026-11-26-r04-final-portal-runtime.md)：两个独立OS进程/Map/boot共享新私有DB、各真实OAuth；跨进程单个/其它/当前、22条分页、另一账号保持、错节点cookie不恢复凭据 | 本机SQLite拓扑已证。33次OAuth不是33项业务；目录active记录不证明节点在线，无跨主机或NFS承诺 |
| A8 | 同上补真实currentUser200响应确定性屏障、撤销后迟到认证401且仓库派发0、登录事务前后顺序、两次崩溃/新boot、meta/写锁/审计ABORT/硬链接、丢HTTP确认、实际已读meta页损坏503/双启动拒绝；[真实HTTP驱动COMMIT](2026-11-26-r04-portal-commit-ack.md)补真实提交前/后确认故障与只读终态；[Linux实证](2026-11-26-r04-linux-inode-runtime.md)补活跃主文件/父目录实际rename、同字节合法副本新inode拒绝、原inode恢复与旧终态/双重启 | 本地软件约定故障链已证，Windows实际EBUSY/EPERM仍不等于通过。[旧schema缓存损坏仍200](2026-11-25-r04-portal-physical-faults.md)保留；已读meta失败关闭不证明任意缓存/未读页即时bitrot检测。Linux ext4证据不移植为Windows可替换或任意平台承诺 |
| A9 | [最后grant链](2026-11-26-r04-db-final-credentials.md)：普通本人只撤销指定grant一次，双门户旧cookie、旧access的REST/私仓/Git HTTP与最新refresh拒绝；原生/其它grant/账号/PAT保持，新授权不同grant，实际重启后仍拒绝 | 本地已证；新完整授权不是复活；不把grant等同native session/PAT/SSH撤销 |
| A10 | [当前相邻真实业务](2026-11-26-r04-db-adjacent-auth.md)：Projects/Issue/PR/文本分支与非空组织/Owners，协作者同旧cookie增权/降权/移除、门户撤销/原生grant及三进程重启/refs/DB读回；7完整文件107通过。当前7账户文件53含开关/维护/CSRF/错误/固定原生入口 | 本地受影响链已证，不以账户专项代替既有业务。原四scope组织创建403保持，组织写flag关闭；不冒称完整R02.4/组织治理或新增账户UI |
| A11 | [本轮最后门禁](2026-11-26-r04-final-gates.md)：标准npm4474、显式类型/build、3完整相关浏览器文件26；13完整native包含迁移/source/DB、独立build/元数据/47补丁新index精确tree重放；上述当前真实联验均可定位SHA原件 | 所列最终候选门禁已证。默认TEMP的OpenSSH两叶失败保留；只对新临时目录保护ACL后同13完整包191顶层/463通过事件、0失败/skip。不是默认环境/全原生仓库/全浏览器无失败，非C生产ACL证明 |
| A12 | [账户契约](../backend-account.md)已明确native-session/账号核对、四类撤销、401清私有状态、503只读核对、固定入口；运行要求见下表 | **未独立签收**。作者不代签A/C、实体硬件、HTTPS/cookie/黏性路由/DB权限/provider/运行资源；本地软件结果不移除此项，全B在R11.2汇总 |

## A/C 交接与需要的实证（不是作者签名）

| 主体 | 必须实际核对 | 当前状态 |
| --- | --- | --- |
| A | 入口展示当前门户账号；跳转提示原生独立登录并核对账号，不称两端相同；固定URL不可被用户覆盖 | 后端契约/门禁已交付，账户UI与独立确认未完成 |
| A | 清楚区分门户会话/native族/grant/PAT-key；确认单个/其它/当前，不称一键全平台原子退出；分页之外也可撤销 | 后端真实链已证，按钮/文案/键盘/移动/i18n未独立签收 |
| A | 401/当前撤销清除私有缓存；503未知锁住原操作、不自动重试/回滚，只读原管理ID；另一有效本人会话核对已注销当前记录 | 旧相关浏览器26通过不是新账户UI签收；历史全浏览器8失败/5条件skip仍存在 |
| A/C | 实体WebAuthn安全设备、真实可信origin及设备操作/恢复/删除；SSH实际协议资源按原计划单独核对 | 仅软件虚拟authenticator/sshsig与Git HTTP实证，不冒充实体或SSH transport |
| C | 原生db/file实际部署选择、所有节点版本和单调enforcement；首次启用维护窗口排空旧binary，回退不能恢复旧目录/token/session | 本地db/file/历史升级实证，实际运维步骤及生产资源未签 |
| C | HTTPS、Secure/HttpOnly/SameSite、可信origin/proxy、固定OAuth redirect/scope、黏性路由；凭据仅进程内，重启重新OAuth | 本批localhost HTTP/non-Secure仅夹具；不复制隔离DB到服务、不自动开启flag |
| C | 本机私有目录/主DB及wal/shm/journal ACL、独立业务DB路径、备份恢复不会复活旧认证；跨主机需另设计真实存储 | 新临时目录单用户ACL只解决Go夹具，并非部署DB/sidecar或灾备验收 |
| C | 目录替换/损坏/忙的实际目标平台、存储故障观察窗口/完整性要求、容量与资源预算；实际部署平台仍须独立核对，不能“OS拒绝故安全”代替 | Linux ext4本机实际替换已补证；Windows活跃替换未通过，任意bitrot即时检测未证明；未批准或启用生产资源 |

## 下一步与发布边界

1. A8活跃替换缺项现已在实际Linux门户补证：找到原有非PATH Node24.18.0，独立平台交叉binary和未改createApp CJS制品明确分开；没有下载/安装运行时/依赖或创建常驻服务。Windows限制与历史失败不抹除。
2. 完成审计时，A1/A2/A3/A4/A5/A6/A7/A9/A10已有最后ec26962候选真实链，A8本地软件故障链已齐；A11最后4474/类型/build/26相关浏览器、完整13原生包/独立构建/47补丁通过，1097产品源至本批逐hash不变。不是把旧split候选结果直接拼为当前通过；Linux验证器纠正未改产品，故无需无差别重放成功业务。以后改共享边界仍须重跑受影响门禁。
3. A12按上表交接独立主体，未签收保留；本地B出口与最终R11.2独立汇总分开，不把A12当作取消后续全部B工作的理由。
4. 按已批准设计第8节，完整A1–A11及A12交接条件已记录，R04.1本地B出口改VERIFIED/NOT_DEPLOYED；不等于完整产品/生产签收，本批不推main/生产启用。下一主目标R04.2；完整P1阶段验收后仍按既有授权正常审查集成远端更新、重跑门禁、非force同步main。main同步、实际部署、生产启用是三种不同状态。

此矩阵不取消R04.2/R04.3、数据/治理/仓库、R02.4及后续P2–P5等31 TODO，也不把测试、证据文件或小批次数算成完成业务目标。全量范围仍以[优先级计划](../plans/2026-11-24-b-priority-order.md)及原F01–F27为准。
