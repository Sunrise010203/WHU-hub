# R04 真实历史binary/schema升级与首次强制启用

2026-11-26，门户基线`daf18d9`。新ignored `.runtime/r04-historical-upgrade-20261126`；旧`a8bf87ad67498fe2950969b0a0cbb335796582c1` binary SHA256 `335001209abd2e674a1bb6fb8d9620b9ae7b37728ea704de45ce67cabbbb920a`实际创建DB368、生成旧认证。排空后换用当前clean `ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁、binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`迁移至DB370。不是用同一binary关闭模式冒充历史升级，不改旧候选/冻结binary或产品源码。

## db/file各自实际通过

两种provider各新独立库和普通非admin双账号；两个native OS进程共用本provider实际存储、队列/索引按进程与模式隔离，顺序使用4921–4922，SSH/Actions/注册关闭。

1. 历史binary实际迁移建DB368、两个密码+remember原生HTTP登录，以及旧remember-only恢复，保护设置页200；数据库中没有user_session/event/enforcement三张新表。停止两个历史进程后保存私有精确快照。
2. 当前binary实际执行迁移至DB370，随后再执行一次迁移。旧user完整行、原auth_token四列、session key/原BLOB字节/expiry以及file-provider文件名与内容逐项不变；没有删除旧凭据或伪造旧表。三张新增表均空，旧remember的user_session_id默认0；重跑迁移同样保持快照。
3. 当前默认disabled双进程仍接受真实旧完整session和remember恢复，证明升级本身没有静默启用认证目录；另一账号在当前disabled完整密码登录，产生第三条未绑定remember。此时仍零family/marker。
4. 排空两进程后首次强制启用，唯一marker ID1/version1/时间成立。历史原始cookie、升级后旧remember恢复的cookie、当前disabled登录cookie三组，各以完整/session-only/remember-only跨两个native拒绝，共18组保护访问拒绝，零family收养。随后本人及另一账号完整重新密码+remember登录，恰两个generation1族，跨两个native均200。
5. 排空后，两个默认disabled配置分别实际退出1、不监听；fatal原因精确为持久enforcement不兼容，不将任意启动错误算通过。再启动两个enabled进程，PID不同、marker含首次时间不变，新双账号旧完整登录仍有效，不重复建族。
6. 通过第二native自助撤销当前本人族一次；旧完整/session/remember跨两个native拒绝，另一账号保持。再实际停止并重启两个native，原三类遗留凭据和本人撤销前凭据仍拒绝，另一账号200；恰本人1终态、另一账号1active、1条user_id1/operation=revoked/count1审计。三条旧未绑定remember仍保留但认证拒绝，另一账号1条绑定remember可用，不谎称token表清空。

每provider12个native生命周期，其中10个成功启动、2个预期拒绝；合计24个进程均有退出记录，4921–4922最终无监听。10个CLI迁移/建号执行及两种provider六组真实链均首次exit0，无成功登录/迁移之外的成功业务写盲重放。

## 门禁、资源与保全

- `verify-db/verify-file`均exit0；5个完整Go包modelmigration/v29、modelmigration、models/auth、modules/session、services/auth，**117顶层/280通过事件、0 fail/skip，exit0**。原生Windows临时SQLite清理file-in-use警告保留，不伪称没有警告。
- 旧binary使用其精确clean旧source的1423份options/templates/public文件；当前binary使用已冻结1718 static，未把未来模板给旧binary。旧source没有构建frontend manifest，历史HTTP响应日志实际包含asset-not-found错误；本批只验证原生HTTP认证与迁移，**不签旧版本完整浏览器UI/静态资源健康**，不隐瞒错误或将其当产品修复。
- 两份binary均是冻结制品逐hash复制，不宣称本批重新build/全补丁重放；当前相关完整包已重跑。门户4474/类型/build/26相关浏览器及完整native构建身份复用精确同候选旧证据，不计为本批重跑。历史完整浏览器8失败/5条件跳过、Windows SSH ACL失败继续保留。
- 31旧SHA索引3299制品、1097产品源、旧source1423和当前1718 static逐hash保全。126个实际捕获旧/新密码cookie、remember hash、user密码hash/salt、provider SID/原BLOB及INI私有值公开扫描零命中；原件仅在ignored private/db-case，私有路径只出摘要，避免文件名SID进入索引。不是完整凭据或Windows权限证明。
- [本批SHA索引](r04-historical-upgrade-20261126-artifacts.csv)定位ignored回执、原命令、快照摘要与日志；旧证据无覆盖，生产/现网实例未操作。

## 边界与继续

这补充A6指定历史`a8bf87a`→`ec26962`、SQLite DB368→370、实际db/file provider的认证数据升级/首次强制启用/重启，不是所有历史版本/数据库、完整业务迁移/灾备、生产滚动混部或任意binary降级证明。旧binary不理解新marker，**不能据本批保证降级binary仍执行新认证策略**；实际发布/维护与禁止不安全降级需C独立核定。

原生COMMIT确认未知及只读核对、门户A7/A8剩余故障、A11最终汇总和A12硬件/HTTPS/cookie/黏性路由/DB权限/实际资源独立签收继续。45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active；未签完整A6/R04.1，不push main、不启用生产、不代签A/C。
