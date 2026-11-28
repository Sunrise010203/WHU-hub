# R04.1 新候选构建与 file provider 真实运行局部证据

2026-11-25。Task4 继续执行，**不是 A5/A6 全部签收，也不是 R04.1、全 B 或生产验收**。

## 新制品与隔离条件

- 原生源码仍为 clean `3ed5d29ab19e0e4d3bd95b67caab8adb43781af2`，未为运行夹具改产品代码；43 patch 身份沿用错误去敏检查点。
- 独立 `go build -trimpath`，Go 1.27.4、`sqlite sqlite_unlock_notify`；新 binary SHA256 `aeb5074052bb454ab5f2a9e53c2f7a4dcae9c4f02356757d44c7229df494a586`，实际 `--version` 为 `28.2.0+dev-r04-3ed5d29`。
- pnpm 12.6.0 从已有本机 store 执行 `install --offline --frozen-lockfile --ignore-scripts`，随后真实 Vite build；均退出 0。package/lockfile 未修改，不复用旧 binary 或旧前端输出。
- 本地非 bindata 构建：从精确 HEAD 导出 templates/options/public，再复制本次前端构建结果到独立 static 目录；1718 个文件逐 hash 固定并在运行后复核一致。static-source ZIP SHA256 `a756881890ad5bc09c002bedd54c2ddca3b66d2803c4d887b9ee5e80fb60d58f`；完整运行静态清单 SHA256 `38c632830bf0b1f8745d4439694a07af3b33807587c324007dc4b849eddfd459`。不是单文件生产发行包。
- 全新隔离 SQLite/本地仓库与两个非管理员测试账号；仅 127.0.0.1:4811/4812，禁用 SSH、注册、Actions，真实 `VirtualSession → file`。共享原生 DB、session 文件和密钥，各进程独立队列/issue 索引目录；没有学校 SSO、scope 或生产变更。
- 只在此隔离目录开启强制模式；真实迁移到 DB370，持久 marker 为 ID1/version1。HTTP/cookie-secure=false 仅用于 localhost 验证，不能作为 HTTPS/cookie/ACL/多主机或 NFS 的 C 签收。

## 浏览器与原生持久状态

通过既有缓存的 Playwright CLI 驱动三个独立 Chrome 上下文，按实际页面 snapshot 定位控件；密码输入的命令输出/快照已去敏，保存的 cookie 状态、凭据、INI 与 DB 仅留 ignored runtime，不写进 Git。

| 场景 | 实际观察/断言 |
| --- | --- |
| 完整登录与实际页面 | 同一普通账号分别向两个独立进程提交密码及 remember，生成不同会话族；真实 DOM/新 CSS/JS 页面显示本人、current、两个期限与撤销表单，保存 viewport 截图并由本代理作视觉检查；不代签人工、移动/i18n/键盘验收 |
| 跨源/确认拒绝 | 对实际撤销路由发送 cross-site/不同 Origin 得 403；同源缺少 confirm 得 400；随后只读目标仍 active。原生机制为 `http.CrossOriginProtection`，不是本次新增 CSRF token |
| 本人单个撤销 | 进程1页面表单撤销进程2登录族，原生返回303并读回 revoked；进程2旧 cookie/remember 再访问转登录页 |
| 本人其它撤销 | 进程2独立重新完整登录并保存原 cookie 状态；进程1实际“其它”表单撤销新族；恢复原状态、只删除 session cookie、仅用旧 remember 仍转登录页；未证明分页外实际记录场景 |
| 本人当前撤销 | 当前表单提交后转登录；重新装载撤销前完整状态后仍不能访问保护页，不因旧 cookie/remember 复活 |
| 他人/不存在 | 第二个非管理员账号读他人记录、不存在管理ID及同源写他人记录均404；自身页面200，无关账号在另一个账号撤销后仍有效 |
| 只读状态与私有响应 | 本人状态页200显示 revoked，`Cache-Control: private, no-store`；真实 HTML 未包含浏览器所持 HttpOnly 认证值。不是以 DB 删除代替认证验证 |
| 独立进程终止/重启 | 停止两份本批进程后启动两份新 PID；重放旧当前 remember-only 及旧其它完整 cookie 均转登录；无关账号原 cookie 在两个新进程都200。不称优雅停止、生产滚动升级或所有故障恢复通过 |
| 最终只读 DB 核对 | 本人3族均终态撤销，无关账号1族仍 active；3条同事务 revoked 审计各 count1，remember 表剩0；没有为核对修改 DB 或重建旧族 |

八份实际进程日志扫描测试密码、密钥、保存的认证 cookie 及其材料片段、provider SID 文件名和目录 SID hash，未命中；该结论限这些日志及本次夹具，不扩大为全站或显式 SQL debug 日志安全证明。

## 保留的运行失败及制品

- 首次第二进程因默认共享 LevelDB `notification-service` 队列文件锁退出；保留两个 first 日志及初次浏览器 connection-refused。未修改产品源码或关闭认证保护掩盖失败。
- 仅将测试配置的队列/issue索引改为每进程目录后，两进程实际启动；第一次 helper 无 PTY，stdin EOF 导致就绪后退出，该轮不计浏览器验收。随后显式 PTY 保持服务，完成上述真实请求和重启。
- 所有本批服务、三个本批浏览器上下文已停止/关闭；4811/4812 不再监听。未关闭其它实例，未改旧 runner/binary/制品。
- 原件 `.runtime/r04-native-session-runtime-20261125`；[182条制品索引](r04-native-session-runtime-file-20261125-artifacts.csv) 保留构建命令/退出码、静态指纹、原生日志、页面快照/截图及逐步浏览器命令。包含构建/运行脚本源码，不能当作无人值守全门禁 runner。
- 前七份 R04 制品索引共355条逐 hash 保全；本次索引排除私有配置、凭据、DB和 cookie-state。完整静态逐文件指纹仅存 runtime，不在 Git 重复展开。

## 继续执行

Task4 未完：DB provider 的独立真实运行、多实例竞态/remember竞争与迟到写、遗留凭据、DB故障、impersonation、分页外撤销及 COMMIT 未知/丢响应只读核对仍须补齐；模型/httptest 结果不替代这些门禁。

门户共享撤销目录及 A1–A12 剩余 PAT/MFA/WebAuthn/grant/Git/API/多门户与独立 A/C 签收未完成。45目标仍12 VERIFIED / 2 IN_PROGRESS / 31 TODO，全 B active。本次仅本地检查点，未 push main、生产部署或启用生产；完整阶段验收后才按用户授权正常同步 main。
