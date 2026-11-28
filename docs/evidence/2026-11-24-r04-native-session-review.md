# R04.1 原生登录会话撤销边界补充核查（2026-11-24）

## 状态与结论

**SOURCE_REVIEW_ONLY / NOT_IMPLEMENTED / NOT_DEPLOYED**。
本轮不运行新业务流程、不新增产品/测试代码、不修改原生或冻结制品，不改变45目标状态。
承接[账户现状核查](2026-11-24-r04-account-discovery.md)，补足安全设计的关键前置，未代替真实HTTP/Git或多实例验收。

发现：**原生安全自助 + 门户共享撤销目录本身不足以证明原生登录会话可跨设备撤销**。
推荐路线必须把原生浏览器会话、remember凭据、OAuth grant与门户会话分别设计、验证，
若现有原生没有满足范围的自助入口，则需要必要原生扩展，不能只提供链接后把R04.1结项。
此为对上一步推荐路线的明确补充，不是新建或缩小验收目标。

## 四个独立认证面

| 认证面 | 当前源码事实 | 不可混淆的边界 |
| --- | --- | --- |
| 门户cookie/Map | `server/app.ts`仍将OAuth凭据和身份保留于进程内 | 清Map不删除原生grant、PAT、原生会话或remember凭据 |
| 原生OAuth grant | `services/auth/oauth2.go`认证时读grant | 删除grant不等于销毁原生浏览器会话，也不等于撤销其它grant、PAT或SSH key |
| 原生浏览器session | `services/auth/session.go`从session读uid并查询用户；明文注释说明不能按用户枚举session | 不能以删除grant或临时停用账号替代用户自己的会话管理 |
| 原生remember凭据 | `models/auth/auth_token.go`有UserID、独立ID/hash、过期及删除；`services/auth/auth_token.go`检查并轮换 | 仅销毁浏览器session不足以证明remember不能再次自动登录；需独立撤销证据 |

PAT和SSH key是另两类长期凭据，保留原有R04.1账户生命周期验收，不将“注销会话”解释为擅自销毁全部密钥。
撤销特定grant不能波及其它账号；面向单设备/其它设备/全部会话的语义需在设计中明确列出。

## 原生web退出与并发边界

- `routers/web/web.go`当前`/user/logout`调用`auth.SignOut`；
  `routers/web/auth/auth.go`中的`HandleSignOut` Flush/Destroy当前session并删除响应中的remember cookie。
  本轮只读源码，未验证旧remember副本重放结果，不据此声明已复现在线漏洞。
- `models/auth/session.go`只含key/data/expiry，没有独立的UserID会话目录；不建议门户扫描/反序列化原生session blob实现管理。
- `modules/session/virtual.go`在Release时读取底层store并保存内存数据；Redis Release使用SET；
  DB Release走UpdateSession。不同provider对删除后的迟到写语义不同。
  因此不能把“删除一条底层session记录”直接当作并发下永不复活的证明；设计与测试须覆盖已加载请求晚到、轮换及重启。
- `modules/setting/session.go`支持file/memory/db/redis等provider，默认file。
  本轮不连接或新建Redis等未获准资源，也不承诺未联验provider/跨主机生产拓扑已合格。
- 当前原生已有`TestRevokeOAuth2GrantOfOtherUser`拒绝他人grant的集成测试源码；本轮未运行该Go测试，不能记为新通过。

## 下一份设计的必要约束（待用户确认，不是实施计划）

1. 密码、TOTP、WebAuthn私钥仪式保留在原生可信origin；门户不接收密码/管理员凭据，不扩四scope。
2. 原生会话撤销须使用本人认证、同源/CSRF与独立非认证管理标识；不把cookie、session ID、remember hash返回客户端。
3. 原生会话若需扩展，明确provider中立的目录/撤销证明和旧会话升级策略；不承诺无依据的跨存储原子性，不复活旧会话。
4. 门户共享目录不存bearer/CSRF/cookie，明确实例归属、无凭据漫游、注册/撤销事务、失败关闭及崩溃恢复；生产拓扑仍由C核定。
5. 分别定义门户单个/其它/当前会话、原生登录/remember、指定OAuth grant、PAT/密钥的操作影响；不把grant撤销写成全账户凭据撤销。
6. 真实隔离多实例验收包含本人允许/他人拒绝、旧cookie/access/refresh token、Git/API、并发晚到及重启；已派发写入不能声称被撤回，未知结果只读核对、不盲重放。
7. TOTP/恢复码、WebAuthn注册/登录/删除、PAT创建/限制/再生/撤销仍逐项真实验证；虚拟WebAuthn协议测试不代签实体硬件/A/C生产验收。

## 可复核源与证据

当前原生commit `a8bf87ad67498fe2950969b0a0cbb335796582c1`，本轮核对工作树clean。
[独立索引](r04-native-session-review-20261124-artifacts.csv)记录13个原生源码/测试源和1个只读摘录日志的SHA256/长度。
摘录保留在ignored `.runtime/r04-account-discovery-20261124/native-session-source-review.log`；
未修改前一轮11条索引、P0冻结证据或原生候选。以上是设计前置证据，不构成阶段完成或main交付声明。
