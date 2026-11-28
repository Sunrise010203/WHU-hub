# R04 ec26962候选 PAT / TOTP / grant 最后回归

2026-11-26，门户基线`e6ff435`；[0047 DB只读会话修复](2026-11-26-r04-readonly-release.md)后，新ignored `.runtime/r04-db-final-credentials-20261126`、新DB370及两个普通非admin账号。精确clean native`ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁、binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`和1718static不改；双门户原四scope真实OAuth，不seed认证。

## 本批实际通过

- **A2 / PAT：** 原生普通本人表单创建4个最小子集PAT；REST拒绝缺user/repository/issue scope及他人仓库，真实Git HTTP reader/writer可读、user-only拒读、reader拒推、writer只推隔离分支。错误Origin/cross-site与他人再生/删除均无目标变更。一次再生保留ID/name/scope、旧已预热REST/Git读推失效且新值有效；一次删除后两种旧值均拒绝，控制PAT/原生/双门户不误注销。真实native重启后再次读推拒绝，失败分支没有创建。
- **A3 / TOTP与恢复码：** 错误Origin/码不启用，他人不能操作本人factor；真实启用/一次性恢复码展示。密码阶段不登记会话族/remember，错误码及已用码不完成登录；正确TOTP和恢复码各完成真实登录。恢复码重用拒绝，两次再生使未用旧码失效。真实native重启后新TOTP及最新恢复码各可用，重用仍拒绝且不恢复已消费TOTP。本人停用后旧pending两路404、不新增登录，独立密码和控制账号/门户可用。
- **A9 / grant：** 同owner双门户共用grant，另一账号及同owner独立client控制grant分离；真实REST、Git HTTP读和最新refresh先证明可用。原生他人/错误Origin/cross-site拒绝后，本人只撤销目标一次；旧access的REST/私有repo/Git读401或认证拒绝，旧/latest refresh `400 invalid_grant`，双门户旧cookie丢失保护身份。原生会话、另一账号/门户、独立grant的REST/Git/refresh保持。新同意产生新grant/管理ID，旧凭据不复活；真实native重启后再次拒绝并保留控制组。
- **最终只读：** 准确4→3 PAT与4创建/1删除审计；无MFA、启用/两次再生/停用共4审计；3个grant、目标1撤销审计。早期PAT/TOTP owner门户因**后续有意grant撤销**正确401；other及新授权门户200。控制PAT和7组原生会话仍有效。没有再次撤销、再生或补偿写入。

## 门禁与证据边界

| 回执 | 结果 |
| --- | --- |
| prepare-native / init-native / create-client | 均exit0，精确身份/新库/实际普通client |
| setup-pat-cas / verify-pat-cas / verify-pat-cas-restart | 均exit0，PAT原生/REST/Git及真实重启 |
| verify-totp / verify-totp-restart | 均exit0，真实factor仪式、重放、再生/停用与重启 |
| setup-grant / verify-grant / verify-grant-restart | 均exit0，一次实际撤销、双门户/REST/Git/refresh拒绝与控制组、新授权及重启 |
| verify-final-state | exit0，最终只读状态/审计/控制组，无额外业务写入 |
| native-affected | 5完整包models/auth、services/auth、routers/web/auth、modules/session、routers/api/v1/user，**119顶层/296通过事件**，0失败/skip，exit0 |

所有业务脚本本批首次运行即通过；没有发生新的产品失败或重放已提交写入。Git换行及Windows SQLite临时清理warning仍保留。会话修复的确定性RED见0047，不把本次网络成功视为并发屏障证明。

无产品变化，复用完全相同源码0047批4474标准门户服务/显式类型/build、26相关浏览器、10完整原生包及独立构建/47补丁精确重放；**未声称本批重跑这些门禁**。原OpenSSH ACL及完整浏览器历史失败/条件skip保留。不是SSH通道、实体硬件、真实邮件密码重置、跨事务消费退款或原生审计原子保证。

ignored原件见[SHA索引](r04-db-final-credentials-20261126-artifacts.csv)。25旧索引2361制品、1097产品源和精确clean source/binary/static逐项保全；108个实际私有凭据/TOTP值公开文本与5门户DB零命中，敏感日志公开副本去敏、原件私有留存，不签全部凭据审计/Windows ACL。全部自建4860/4861/4862已停止。

此批补新ec26962候选A2/A3/A9；A4软件协议回归在0047同候选证据中。继续最后完整A1/真实相邻Projects/Issue/PR/文件/组织及A8/A10–A12剩余，不代签A/C；45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**、goal active。不标完整R04.1，不推main，生产部署/启用另需授权。
