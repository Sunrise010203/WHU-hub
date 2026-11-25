# R04 最后原生候选 PAT / TOTP / grant 回归

2026-11-26，门户源码基线`f1abf52`。此批不改产品；接续[A1与0046检查点](2026-11-26-r04-account-current.md)，复用精确clean原生`61e5f31cfbb60958297bc0d7c5305d97a3e23c29`、46补丁、新binary SHA256 `63e5666e05502342a8be36c0d812c16458004b8c14d988b3a61db44831633678`与1718冻结static文件。

新独立DB370、普通owner/other（非admin），原生4860、独立门户4861/4862；精确原四scope `write:user write:repository write:issue read:organization`、实际PKCE/授权/交换/当前用户，不seed认证。仅自建隔离环境；非生产部署。

## A2：PAT真实最小权限与生命周期

- 原生普通本人表单创建4个PAT：owner的`read:user + write:repository`、`read:repository`、`read:user`，另一账号`read:user`。实际native一次性展示凭据，只存private。
- 真实私有仓库由本人Web创建。REST分别拒绝缺user/repository/issue scope、他人仓库及read-only分支写；实际Git HTTP writer/reader均可读，user-only拒读、reader拒推、writer推指定隔离分支成功，失败目标分支未生成。不执行项目代码。
- 再生/撤销表单拒绝错误Origin和浏览器cross-site Fetch Metadata，他人不能再生/删除目标。原生他人再生404，删除返回200+error flash；核对凭据/集合/审计不变，不伪称删除404。
- 一次实际再生保留ID/name/scope、只显示新值一次；已预热旧PAT的REST/Git读/推均失效，新值REST/Git读/推有效，scope仍不足以读Issue。
- 一次实际删除后旧值和再生值均不能REST/Git读/推；3个控制PAT、原生会话及两个门户当时仍有效。实际native重启后相同拒绝与控制组再次通过。
- 新DB准确4→3个PAT、4创建/1删除审计；没有照抄旧runtime7→6或额外历史事件计数。此为网络协议生命周期回归，迟到usage模型CAS的旧确定性RED仍保留；不冒充SSH通道或网络竞态屏障。

## A3：TOTP与恢复码真实仪式

- 原生启用拒绝cross-origin/错误码，不提前创建凭据；正确码启用并真实一次性展示恢复码。
- 他人传owner ID不能操作；再生/停用的浏览器Origin/Fetch Metadata拒绝不变更owner凭据。
- 密码阶段不登记会话族/remember；错误TOTP/已用TOTP不能完成登录，正确码才登记实际登录。原恢复码完成一次登录，重用拒绝；两次再生使未用的旧恢复码也失效。
- 实际native重启：保持MFA启用、旧/轮换旧恢复码拒绝、新TOTP可用；最新恢复码一次可用/再次拒绝，恢复登录不清空已消费TOTP标记。
- 实际停用后旧pending TOTP/恢复路由404且不能生成登录；新的独立密码登录成功，另一账号及双门户保持。4个原生MFA审计为enable/两次regenerate/disable，最终无MFA行。
- 不包含真实邮件密码重置、实体硬件或并发网络屏障；消费提交先于后续密码/会话完成，不保证跨事务原子或失败退款。

## A9：指定原生grant撤销传播

- 同owner分别在双门户完成真实OAuth，共同grant；另一账号不同grant；owner另建独立client、真实consent/PKCE/token形成控制grant。4组原生REST及owner/独立grant真实Git HTTP读均有效。
- 先证明最新refresh确实可用，再执行撤销。原生他人404、错误Origin403、无Origin但明确cross-site Fetch Metadata403，均不改变目标/审计。未重跑历史“所有无Origin非浏览器请求都须403”的错误预期。
- 原生本人仅撤销目标一次，目标行删除、仅一条本人revoke审计。A/B及最新已用access的REST/private repo/Git HTTP均拒绝；A/B及最新refresh均`400 invalid_grant`。
- 双门户旧cookie的profile/sessions401，me不再含用户。原生本人会话、另一账号会话/门户、独立client与其它账号的REST/Git/refresh继续有效。
- 重新同意形成新grant及新门户管理ID；旧grant/token/cookie不复活。实际native重启后全部旧REST/Git/refresh与双门户旧cookie仍拒绝，新授权与其它账号门户、独立grant和原生会话仍有效。
- 最后只读核对：3个控制PAT仍有效，旧/再生已撤销PAT仍拒绝；早期PAT/TOTP owner门户因**后来的有意grant撤销**正确401，三个other门户及新owner门户200。不是承诺早期owner门户跨撤销存活。最终3个grant（其中新授权替代已删目标）和一条revoke审计。
- Git为实际HTTP`ls-remote`，A9不冒充SSH/push撤销；原生audit为既有best-effort独立写，不承诺撤销与审计原子。

## 门禁、保全与出口

| 回执/检查 | 结果 |
| --- | --- |
| prepare-native / init-native / create-client | 均exit0，新库迁移/普通账号与实际原生client创建 |
| setup-pat-cas / verify-pat-cas / verify-pat-cas-restart | 均exit0，上述PAT允许/拒绝/再生/撤销与实际重启 |
| verify-totp / verify-totp-restart | 均exit0，上述TOTP/恢复码/再生/停用与实际重启 |
| setup-grant / verify-grant / verify-grant-restart | 均exit0，上述目标一次撤销、双门户/API/Git/refresh拒绝与实际重启 |
| verify-final-state | exit0，最终凭据/控制组/审计只读核对，无额外业务写入 |
| native-affected | 5完整包`models/auth`、`services/auth`、`routers/web/auth`、`modules/session`、`routers/api/v1/user`：114顶层/289通过事件、0失败/skip，exit0 |
| freeze | exit0，22旧索引/2012制品、1097产品源、精确clean native/binary/static逐项SHA保全；所有自建4860/4861/4862停止 |

原件在ignored `.runtime/r04-final-credentials-20261126`，[SHA索引](r04-final-credentials-20261126-artifacts.csv)。本批全部业务脚本首次执行即通过，无补偿或成功写盲重放。原生Windows SQLite临时清理warning仍保留，exit0不表示warning不存在。

没有产品源变化，故复用相同源码A1检查点的4474标准服务/类型/build、26相关浏览器与精确native构建/46补丁重放证据，**未称本批又重跑这些门禁**。同候选先前11完整native包的父版本OpenSSH ACL失败与历史完整浏览器8项基线失败/条件skip仍在，5包通过不抹掉它们。

108个实际捕获私有值（PAT、OAuth、TOTP secret/已用码/恢复码、cookie/CSRF/密码等）对公开文本与5个门户DB零命中；敏感native日志公开副本去敏、原件私有保留。DB、私有认证响应和凭据不入Git，扫描不是全部凭据审计或运行ACL签收。

此批补最后61e5f31候选A2/A3/A9回归，**不标R04.1 VERIFIED**。继续最后候选A4/WebAuthn、Projects/Issue/PR/文件/组织真实相邻链、A10/A11完整门禁与A8实际运行证明边界；A12须A/C独立确认。45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active；阶段完整验收前不推main，生产部署/启用另需授权，原全B范围不缩减。
