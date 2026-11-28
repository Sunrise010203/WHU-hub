# R04 最后候选 WebAuthn 回归

承接407365d。单代理，不改产品或旧冻结runtime；精确native61e5f31/46补丁/binary与static，新ignored `.runtime/r04-final-webauthn-20261126`、新DB普通双账号，localhost RP与真实Chromium软件认证器。完整全B goal保持active。

1. 新基线、构建/static身份、新原生库与双门户原四scopeOAuth。→ 23旧索引/2140制品、1097产品文件逐项SHA，非admin/实际进程与登录回执。
2. 当前owner实际原生JS注册、独立原生JS二次验证登录，他人删除无效果。→ 原生credential/真实浏览器请求及native会话族，不读导航后被丢弃的response body，不重放已提交注册。
3. 完整注册错误origin/challenge及二次验证/passkey错误origin/challenge/签名/RP/counter。→ 实际浏览器签名对象、必要时fixture私钥重签以隔离服务端检查；错误不变更原生状态。二次验证错误后挑战消费与passkey允许有效重试按既有真实契约分别断言，成功后的精确重放必须拒绝。
4. 实际native重启、再次JS登录、原生可见modal确认删除；删除前签好的pending断言/删除后新passkey挑战均拒绝，控制账号及原生会话不误注销。另用标准零counter软件凭据验证成功后旧cookie精确重放不能新建登录，不依赖counter。
5. 相关完整包、双portal控制组、精确源码/旧制品/构建保全、真实私钥/签名/challenge/cookie扫描与失败封存、自建进程全停。→ SHA索引与本地检查点；不签硬件、并发屏障、A12或全R04.1。

尚需真实相邻Projects/Issue/PR/文件/组织、A8实际运行证明边界及A10/A11/A12最终出口，历史OpenSSH ACL/浏览器失败保留。业务仍12 VERIFIED / 2 IN_PROGRESS / 31 TODO；阶段完整出口前不推main，生产另行批准。

## 本批实际结果

1–3和主链实际重启/删除通过；另零counter合法注册真实500未提交，networkidle诊断又超时，故不签本候选完整A4。原始失败与168文件快照保留，[父候选证据](../evidence/2026-11-26-r04-final-webauthn.md)。随后在独立新候选用有效SQLite RED证实并修复迟到只读快照覆盖，见[后续计划](2026-11-26-r04-readonly-release.md)，不重放本库已成功的注册/删除。
