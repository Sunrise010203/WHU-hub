# R04 ec26962候选完整账户链与重启回归

2026-11-26，门户基线`1f30036`。新ignored `.runtime/r04-db-account-current-20261126`、独立DB370及两个普通非admin账号；原生4860/双门户4861–4862，精确clean native`ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁/binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`与1718static不改。此批不改产品，接续[0047修复](2026-11-26-r04-readonly-release.md)及[新候选PAT/TOTP/grant回归](2026-11-26-r04-db-final-credentials.md)。

## A1实际链

- 双普通账号真实密码/remember、PKCE/原生consent/交换/currentUser，严格原四scope。安全入口返回各自account和服务端固定三个URL/private-no-store，query中的用户/URL/returnTo/token均400；不将链接等同原生已登录或两端账号相同。原四scope原生PAT list/create仍401，没有新PAT或scope绕过。
- 六个字段fullName/description/location/website/hideEmail/hideActivity全部实际改变；每项与独立原生settings读回一致，另一账号不变。旧revision409、禁止email400、错误CSRF403，失败后资料保持已证明值。
- 新SSH public-only账户key导入、列表，明确拒绝虚构只读access；他人删除404、旧revision409。实际原生页面输入错误signature后未验证，使用新生成私钥对页面挑战执行真实sshsig，原生UI接受且DB verified=1；本人只删除一次，原生集合确认缺失。不是Git SSH服务认证或只读SSH权限。
- 新生成GPG公钥导入/列表，私钥正文输入400、他人删除404、旧revision409。实际私钥签原生挑战：错误signature422、本人200 verified、他人404且不追加key元数据。本人只删除一次后原生集合缺失，旧正确signature验证404、无panic。不承诺PGP全局密码学撤销或verify/delete跨请求原子。

## 实际进程重启与审计

- native及两门户均有不同的新PID。旧owner/other门户cookie在profile/sessions/security共6个保护请求401，不从持久目录收养旧凭据。
- 原生owner会话、两账号旧OAuth access仍有效，已删SSH/GPG集合为空；两账号携旧正确GPG签名验证已删key均404。新双门户真实原四scopeOAuth成功，六字段、另一账号控制、固定入口及空key集合读回保持。
- owner门户SecurityStore恰好5条成功账户审计：profile.updated、SSH added/removed、GPG added/removed；只有字段名、类型/ID及actor，不含资料正文/公钥/凭据。另一门户没有成功账户写审计，拒绝请求没有新增成功记录。另保存原生action计数；**原生API本身不保证每项profile/key动作都有native审计**，不以门户5条冒充原生全覆盖/跨库原子。
- GPG agent已停止，校验真实绝对临时目录的父目录与专属前缀后私有复制并删除；冻结副本保留，没有删除其它临时目录。

## 门禁、保全与限制

| 回执 | 结果 |
| --- | --- |
| prepare-native / init-native / create-client | 均exit0，精确候选与全新普通账号/client |
| verify-account / verify-restart / verify-audit | 均首次exit0，上述完整真实链、三进程重启及最小成功审计 |
| account-service | 7个完整account*.test.ts文件，**53/53**通过，0失败/skip，exit0；含开关/维护/CSRF/共享目录及未知结果边界，不仅账户入口3项 |

复用精确同候选0047批4474标准服务/类型/build、26相关浏览器、10完整原生包、独立构建和47补丁精确重放；没有声称本批重跑这些门禁，原OpenSSH Windows ACL及完整浏览器历史失败保留。此批所有业务脚本首次通过，无新的失败或已提交写入重放；故意的错误签名/他人/旧revision拒绝不是夹具失败。

ignored原件及[SHA索引](r04-db-account-current-20261126-artifacts.csv)保留26旧索引2486制品、1097产品源与clean source/binary/static逐项保全。65个实际捕获私有值（SSH/GPG私钥、完整/armor行签名、挑战、cookie、OAuth等）公开文本、5门户DB及存在的wal/shm零命中；native敏感日志原始字节留private。不是所有凭据、实体SSH通道或Windows ACL审计。全部自建4860/4861/4862已停止。

本批补最后ec26962候选A1，不等于完整R04.1。继续A10真实Projects/Issue/PR/文件/组织相邻链与A8/A10–A12剩余，A/C独立签收不代办；45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active。完整阶段验收前不推main，生产部署/启用另需批准。
