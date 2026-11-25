# R04 WebAuthn真实浏览器与软件协议验收

2026-11-25。门户基线 `2fbc4a631545c19244287313c5db7d1d298ec9a6`，复用冻结原生clean `37a5bab8d2fbc6970cc3c1408b93e1da902ba449`/45补丁及精确binary SHA256 `d089bcb63722d3c6af7afd41b062882d72aee41f72b6e5742e921aaeca5eec76`。静态资源复核冻结指纹，未修改门户/Go/原生JS/模板/补丁/binary或生产配置。

本批为A4本地B软件虚拟认证器/实际原生HTTP证明，**非实体硬件、跨浏览器兼容、并发重放或A12独立签收**，不是完整R04.1。原件位于ignored `.runtime/r04-webauthn-runtime-20261125`；[SHA256索引](r04-webauthn-runtime-20261125-artifacts.csv)保存脚本、公开状态/回执、日志及私有材料摘要，不跟踪密码、cookie、软件私钥和完整协议载荷。

## 环境和真实仪式

- 全新隔离原生DB、db session provider，ROOT_URL显式为`http://localhost:4860/`、RP ID为localhost，本机可信origin；不把HTTP本机例外当HTTPS生产签收。
- 已安装Playwright1.64.1库、既有Chromium headless shell1243，实际浏览器版本见`setup-webauthn-current-summary.json`。未下载/安装CLI、浏览器、依赖或新资源；使用独立验证脚本，不改项目e2e测试或伪造native成功响应。
- Chromium CDP软件认证器为CTAP2/internal、resident key、user verification及自动presence。原生页面实际JS调用`navigator.credentials.create/get`完成注册、密码后的二次验证及已启用discoverable passkey登录。
- 三个普通非管理员测试账号：首次账号的注册成功但后续观测夹具失败，原记录保留；另一个普通账号独立续行，第三普通账号作权限对照。未重放第一次已成功注册或用管理员绕过MFA。
- 负向断言从真实原生challenge和浏览器认证器生成；测试软件私钥仅在private/，重签错误origin/challenge/RP hash/counter，明确保持签名本身有效，从而分别验证服务端边界。另独立损坏签名。不是mock认证，也不声称这些修改由浏览器正常API产生。

## 最终证明

| 验证 | 权威结果 |
| --- | --- |
| 原生页面注册 | 实际201，resident UV软件key与原生存储公钥/ID对应；另一普通浏览器账号删除目标返回既有JSON200但目标/审计未变，不称成功撤销或统一404 |
| 二次验证登录 | 独立浏览器密码阶段进入pending WebAuthn；原生页面JS签名POST200，counter递增，完成后才增加一条已认证会话族，protected安全页200 |
| passkey登录 | 原生页面`.signin-passkey`实际无密码discoverable断言成功，当前用户由凭据/handle和原生权威解析，不用客户端user ID冒领 |
| 浏览器来源防护 | request_register/register/delete各自错误Origin和cross-site Fetch Metadata403，凭据/审计无变更 |
| 注册协议拒绝 | 浏览器生成的注册对象改为错误client origin/challenge后拒绝，未创建credential；该已用注册challenge不能再提交原正确对象 |
| 两种登录协议拒绝 | second-factor和passkey均拒绝错误origin/challenge/RP hash/克隆counter及损坏签名403；拒绝时counter、会话族、凭据和审计不变 |
| 成功后的普通断言重放 | 完成上下文重放由reqSignOut跳转303、不新增会话；另一pending上下文用旧签名403、不登记登录 |
| 实际原生重启 | PID28132停止、PID19136新启，凭据/原生会话持久状态保持；新的原生页面JS二次验证签名登录成功，不把重启清掉Map当撤销证明 |
| 原生确认删除 | 点击真实key删除按钮及可见确认modal，实际200，恰好目标行删除/本人remove审计；事先生成的真实有效签名在删除后403，未登记登录 |
| 删除后的passkey | 用已删软件私钥对新真实challenge签名仍403；另一原生账号、既有原生登录保持，删除该唯一factor后新的本人密码登录可成功 |

## 零计数器重放补充

`verify-counterless` / 0：另一个普通账号在原生当前注册挑战中使用浏览器生成的实际密钥、user handle、RP hash及clientData；仅将软件none-attestation的authenticator counter编码为标准允许的0。以同一软件私钥对实际登录挑战产生counter=0的有效签名，原生真实验证成功且存储counter仍0。

二次验证、discoverable passkey各自：成功一次后，保留**成功前**pending/匿名cookie的独立上下文重放同一完整签名均拒绝，完成上下文重放303，两者均不增加会话族；证明不依赖counter递增碰巧挡重放。该补充是明确的软件协议仿真，不冒称物理零计数器或浏览器自身输出固定0。补充key最终由本人删除，首次失败夹具的无关key仍保留。

这仍是**顺序重放**，不是两个同时读取challenge的确定性网络屏障证明；并发/迟到最终授权边界继续随A6/A10收口，不据此签整个并发面。

## 失败历史及只读续行

| 运行 / 退出 | 保留的原因和处理 |
| --- | --- |
| setup-webauthn / **1** | 现有Playwright默认查找1248，而本机只有1243等缓存；未开始登录/注册。明确使用已有1243，保留版本限制，不下载安装 |
| setup-webauthn-installed / **1** | 原生页面已实际注册201并刷新，随后Playwright `response.json()`观测阻塞；只关闭经PID/父命令核实的自建Chrome18804使脚本退出。已提交key/审计原样保留，未重复注册；更换普通测试owner并只观测状态/事件，不读取页面刷新后失效的响应体 |
| setup-webauthn-current / 0 | 另一普通owner实际UI注册及独立二次验证通过，第三普通账号删除拒绝；私有key/cookie及时保存以可恢复，不沿用丢失的第一次软件key |
| verify-webauthn / **1** | 二次验证五类拒绝和注册负向已通过；夹具额外假定passkey失败后必须清challenge，实际错误origin403后原有效签名可继续200登录。该有效写入不重放；不把合法重试误报漏洞，也不声称passkey失败会消耗挑战 |
| verify-webauthn-continued / **1** | 续行误指向尚不存在的新progress文件ENOENT；未执行业务写入，保留原件 |
| verify-webauthn-final / 0 | 先只读核对既有成功登录counter，继续其它passkey拒绝/有效重试、普通断言成功/重放、原生UI passkey登录，未重放之前的意外成功 |
| verify-webauthn-restart / **1** | JSON快照的普通对象与Node SQLite null-prototype对象深比较失败，值完全相同；仅归一化测试序列化原型，不删字段/放宽值断言 |
| verify-webauthn-restart-continued / **1** | 重启登录已成功；原生modal机制复制模板并移除id，夹具点到隐藏原模板，15秒超时，尚未派发删除。保留成功登录/未删除状态，不重复该登录 |
| verify-webauthn-restart-final / 0 | 只读确认已成功重启登录、改选实际可见clone modal，再完成原生UI删除和旧签名/新挑战拒绝及对照 |

`verify-counterless`及`native-webauthn-related`均exit0。后者实际4个完整包、89顶层/249通过事件、0失败，包含models/auth、modules/auth/webauthn、Web auth及安全设置。Windows SQLite临时文件清理告警保留。本批复用clean构建/补丁身份，未冒称重新fmt/lint/build或最后候选全量npm/type/浏览器标准门禁。

## 保全与剩余出口

- 18旧索引/1571唯一冻结制品的长度摘要、1096产品文件不变；3ed5d29/28b866f/37a5bab原生均clean。
- 17个已捕获实际私有值（含软件PKCS8私钥、cookie、密码及原生密钥）对90份公开材料扫描零命中；本批无门户DB，不冒称进行了新门户落盘验证。私有响应/原生DB/config只列摘要。未导出真实用户或实体认证器私钥。
- 所有自建验证浏览器已退出，原生两次运行有退出回执；4860/4861/4862均未监听，未关闭无关进程。首次观测阻塞的自建Chrome退出方式明确保留。
- A1/A5/A6/A8剩余，A10相邻业务链、A11最后候选标准门禁，以及A12独立产品/运行交接仍未全验收。A2/A3/A9旧候选/早期时点不得冒称最终候选回归，仍须最后重跑；实体硬件与生产origin/cookie/provider/黏性路由不代签。
- 45目标保持 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，R04.1仍IN_PROGRESS，全B goal active。本批不push/main合并/生产部署或启用，完整阶段出口后再按已有授权审查集成同步main。
