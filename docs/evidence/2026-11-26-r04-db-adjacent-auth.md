# R04 ec26962当前相邻业务鉴权链

2026-11-26，门户基线`180840d`。新ignored `.runtime/r04-db-adjacent-auth-20261126`、新DB370、两个普通非admin账号；原生4870/双门户4871–4872。复用精确clean native`ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁、binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`及1718static，不改产品/旧冻结物。承接[账户链](2026-11-26-r04-db-account-current.md)与[凭据链](2026-11-26-r04-db-final-credentials.md)。

## 真实业务与当前权限

- 双门户本人及另一普通账号经过真实原生密码/remember、PKCE、consent/交换/currentUser，严格原四scope。仅在新隔离实例开启既有Projects读写、原生Issue正文CAS、文件写、组织只读开关；组织写关闭，无PAT/admin/sudo或scope扩展。
- 本人真实创建初始化私仓、Issue并CAS修改标题正文、网页文本分支提交并按commit读回、固定base/head SHA创建同仓PR并CAS修改、Project创建/更新。原生独立读回一致；Project看板真实包含Issue和PR卡片，卡片由原四scope原生API加入，不冒称门户新增了卡片写接口。
- 错误CSRF、旧Issue/Project revision和未授权他人均拒绝，无业务状态变化。本人原生Web创建私有组织；门户原四scope读取非空本人组织与Owners团队，另一账号列表为空；同scope原生组织创建实际403，不以空mock或扩大组织scope代替。
- 同一个另一账号旧cookie，获得真实write协作权限后可读私仓并修改Project/Issue/PR及提交文本分支。降为read后仍可读，四类写均403；成员删除后私仓读写均404，本人账户身份仍有效。所有已成功创建/编辑/权限变更只执行一次，不重放。

## 撤销与实际重启

- 门户A真实撤销门户B本人管理ID，B旧cookie在Projects/Issue/PR/文件/组织的保护读取及四类写均401；A只读核对revoked并可继续访问，原生会话及B原OAuth access仍有效。不是全平台注销。
- B独立重新OAuth后，原生本人只撤销目标grant一次。A与新B旧cookie的上述读写均401，三个同grant旧access实际401；另一账号门户/原生access与本人原生登录保持。新独立OAuth产生不同grant和管理ID，恢复正常读取而不复活任何旧cookie。
- 实际native和两个门户进程全部停止再启动，各有不同PID。旧门户cookie保护读取401，携旧CSRF的写在全局前置门禁返回**403/CSRF_REJECTED**，不是伪称所有重启拒绝均401；目录不收养凭据。原生会话/另一账号access控制有效，已撤销grant的access保持401。
- 新双账号真实原四scopeOAuth后，Issue/PR/Project、文本内容、非空组织/Owners精确读回。原生实际heads恰为main及两条已确认业务分支，SHA逐项相符，无denied-branch。业务DB快照在拒绝、撤销及重启前后相同；原生grant撤销审计恰1条且actor正确。不是跨Git/SQL或grant/门户目录原子承诺。

## 运行回执、失败与门禁

| 回执 | 结果 |
| --- | --- |
| prepare-native / init-native / create-client | exit0，新库/普通双账号/本人原生应用 |
| verify-setup-continued / verify-permissions-continued | exit0，继续原有成功业务，不重建资源或重放写入 |
| verify-revocation | 首次exit0，跨进程门户撤销与一次原生grant撤销及控制组 |
| verify-restart-continued / verify-final-readback | exit0，真实三进程重启、旧身份拒绝及原生refs/DB/审计核对 |
| adjacent-service | 7个完整collaboration/projects-read/projects-management/native-issue-content/web-changes/organizations/management-auth测试文件，**107/107**，0 fail/skip，exit0 |

三个初始验证器失败均保留原脚本、日志、状态与exit1：组织scope拒绝误期望401、实际403；DELETE验证器发JSON Content-Type却没有正文，被Fastify以400/INVALID_REQUEST提前拒绝，确认协作行未删后仅为该未派发请求补`{}`再继续；重启后旧CSRF写误期望401、实际403/CSRF_REJECTED，续行严格断言固定code及状态不变。不是产品有效RED，不放宽权限/CSRF、修改产品错误或把原脚本记为通过。首次无PTY就绪后因stdin EOF停止亦保留，未计业务验收。

复用同产品/同native精确候选已冻结4474标准服务、类型/build、26相关浏览器及10完整原生包/独立构建/47补丁重放；本批没有重跑这些门禁。原完整浏览器8项失败/5项条件跳过及OpenSSH Windows ACL失败保留，不称全浏览器/全原生全绿。

27旧索引2566制品、1097产品源、clean native/binary/static逐hash保全；[本批SHA索引](r04-db-adjacent-auth-20261126-artifacts.csv)定位ignored原件，排除私有材料及DB。63个实际捕获cookie/CSRF/OAuth/password/配置私有值在公开材料、文档及5门户DB零命中，native两份敏感日志原字节留private，非所有凭据或Windows ACL证明。全部自建4870/4871/4872已停止。

本批补A10当前真实相邻鉴权链，不等于R02.4/组织治理或完整R04.1；A5–A8证据仍需按原矩阵逐条最终核定，Windows活跃路径/inode替换及缓存损坏的未通过边界、A12独立签收不抹掉。45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active；完整阶段验收前不推main，生产部署/启用另需批准。
