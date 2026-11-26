# R04 DB会话迟到只读保存修复与真实WebAuthn回归

2026-11-26，门户基线`407365d`；承接[父候选真实500与networkidle超时](2026-11-26-r04-final-webauthn.md)。单代理、独立源码/新库，不改旧冻结候选，也不禁用浏览器后台流量。

## 有效RED与最小修复

父原生`61e5f31`上新增真实SQLite测试：同SID先读旧快照A与写快照B，B保存WebAuthn名称/挑战，再让A Get后迟到Release。纯Get及Delete不存在键两种情况均把新值覆盖成nil；已成功保存过的旧对象再次Release也覆盖后写值。`db-readonly-red`为有效行为exit1，旧产品源与测试、日志及SHA留存，不把编译失败当RED。

独立测试先证实本SQLite/XORM `auth.UpdateSession(..., nil)`保留data原字节且更新expiry。0047只改DBStore：Set、有值Delete、Flush记录修改；Release加锁；未修改的非空快照只续期，不写旧data；成功保存后清dirty，写失败仍返回错误。正常Set/Delete保持，销毁后迟到只读和写Release都不upsert。

另有回归证明迟到只读快照不能恢复已消费挑战。**保留原空map Release跳过持久化的行为**；不声称Flush空map已新增持久清空能力。没有schema/dependency/route/scope扩展；file/Redis不改。不合并两个真正并发写请求、不保证provider与会话族DB原子；运行验证限SQLite，不签所有数据库driver。

## 精确候选与门禁

- clean native **`ec26962358c0472fc31d22f5d5e5bbb82974d6e4`**，父`61e5f31`。
- 0001–0047从原始base`6b5abfce8e722329ceb1411e39f06158e8a95efd`逐个check/apply，精确tree **`235ad87913864fafd7b8d7a485494d4f19e0036c`**。
- 新独立`gitea-r04-db-readonly.exe`，114624000字节，SHA256 **`b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`**；VCS modified=false。旧binary/source及1718个static文件不变。

| 最后运行/检查 | 结果 |
| --- | --- |
| `db-readonly-green` | 原有效RED同测试变绿 |
| `native-affected-final` | 10完整包，160顶层/383通过事件，0失败/skip，exit0；含最终5项DBStore顶层测试 |
| `native-affected-corrected` | 11完整相关包保留TestFromOpenSSH rsa/ed25519 Windows ACL失败；与先前未改父源码的失败一致，不称native全绿 |
| `native-fmt-final` / `native-lint-final` | make fmt及modules/session限定Linux lint均exit0 |
| `export-native` / `native-build` / metadata-final | 47补丁精确重放、独立构建与clean身份均exit0 |
| `full-service` | 标准npm test **4474/4474**，0失败/skip，exit0 |
| `portal-typecheck` / `portal-build` | 显式tsc --noEmit与npm run build均exit0 |
| `browser-related` | 原有portal/security/management-writes 26通过，exit0；不是完整浏览器套件或A12签收 |

10完整包为models/auth、services/auth、routers/api/v1/user、routers/web/user/setting、其security包、routers/web/auth、modules/session、modelmigration/v29、modelmigration及services/user。Windows SQLite临时清理warning及既有审计日志仍保留。

## 新候选真实WebAuthn/双门户

新DB370、两个普通非admin账号，实际双门户原四scopeOAuth，不seed认证。所有业务脚本首次运行均通过：

1. 实际原生JS注册/二次验证，另一账号删除无效果；错误注册origin/challenge和两条登录路径五类坏断言均拒绝，合法重签隔离检查。正确新断言/原生JS passkey登录及精确重放边界通过。
2. 实际native进程重启，原生JS再次登录、可见modal确认删除；删除前签名断言与删除后新挑战403，原生/其它账号会话保持，独立密码登录可用。
3. 同样标准none-attestation零counter注册真实**201**；二次验证与passkey各成功一次、DB counter仍0，旧pending/匿名cookie携原完整签名重放均不能新增登录或改变原生状态，已完成context303。**旧cookie重放的实际拒绝是既有missing-session 500，不伪称403或4xx**；本补丁不改这些错误映射。
4. 只读最终核对：主链key与零counter key均已本人删除，恰好2创建/2删除审计。两个原生账号及双门户profile/sessions/security仍200/private-no-store；入口返回account而非user，不能据链接推定两端账号一致。
5. 原生两次运行分别观察到7/4个notifications与7/4个stopwatches后台响应，没有`no webauthnName`；未加sleep/networkidle或阻断后台路由。确定性覆盖证明来自SQLite交错测试，不把一次浏览器成功称网络竞态屏障。

## 失败保留、制品与出口

另三项观测/命令错误均原样保留：第一次相关包命令误指不存在的models/migrations/v1_28、metadata相对路径按source cwd解析失败、只读最终检查误读AccountSecurity.user而非account。改正命令/只读verifier后通过，不改产品契约、不重放已成功业务写入。这些不是有效RED，也不抹掉父候选的真实注册500和idle超时。

原生源码/文档空白检查通过；仓库整体`git diff --cached --check`仅报告导出0047 format-patch的常规末尾空行，与既有0046相同。保留原生导出字节及精确patch SHA，不通过裁剪冻结补丁掩盖该提示。

原件在ignored `.runtime/r04-readonly-release-20261126`，[SHA索引](r04-readonly-release-20261126-artifacts.csv)。23旧索引2140制品、1097产品源不变；父WebAuthn未索引的168原文件逐项保全，需去敏日志以私有raw字节核对。139个实际私有值（含base64/解码WebAuthn私钥、签名及完整认证字段）公开文本、浏览器文本和5门户DB零命中，敏感日志原件私有保留；扫描不等于ACL/所有凭据审计。自建4860/4861/4862及浏览器5494均停止。

新native候选意味着最后完整A1/A2/A3/A9、Projects/Issue/PR/文件/组织相邻链与A8/A10–A12剩余仍需受影响回归/实际资源与独立签收；历史OpenSSH ACL及完整浏览器失败不被本批26通过掩盖。全B **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，goal active；不标R04.1 VERIFIED，不推main，生产另需授权。
