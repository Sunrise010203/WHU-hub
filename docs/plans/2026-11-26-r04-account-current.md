# R04 A1 当前候选真实账户回归

承接已批准 R04 设计，单代理执行；原生 clean37a5bab/45补丁、binary/static 和旧制品冻结。

1. 建立新 ignored runtime/旧索引和产品源基线，复用精确构建。新原生 DB、普通 owner/other 账号、两个真实门户进程及原四 scope OAuth；不改生产或扩大授权。
2. 当前候选六字段资料真实修改/读回、陈旧 revision、越权字段和 CSRF 拒绝，另一账号不变；检查入口固定 URL/private/no-store 与 PAT OAuth 仍不可管理。
3. 每种 key 用新 fixture 公钥，经门户真实创建/本人列表/他人404/陈旧 revision/本人删除，原生独立读回；SSH account access 不冒称 read-only，GPG ID 不冒充完整 fingerprint。私钥只留 private，永不交给门户。
4. 用原生 challenge 的真实 SSH/GPG 签名验证所有权，确认有效/无效签名与删除后的状态；这些是原生所有权证明协议，不冒充 SSH Git transport、PGP 密钥数学撤销或生产签收。若发现本范围真实缺陷，先保存行为 RED，在新独立候选最小修复、完整受影响包/fmt/lint/build/全补丁重放与真实链回归。
5. 实际重启再核对资料、key 已删和控制组、双门户重新登录边界；相关门户/原生完整测试及凭据扫描，封存失败/制品索引。A2/A3/A9最后候选及A10/A11/A12仍保留，完整阶段验收前不推 main。

当前45目标仍12 VERIFIED / 2 IN_PROGRESS / 31 TODO。此计划不取消实际 key transport 或 C 运行条件的剩余协议签收，也不提前将 R04.1 改 VERIFIED。

## 本批执行结果

- 发现批准的原生安全入口未实现：真实原四scope `/security`404及3项行为RED后，最小接入固定URL/当前账号/private-no-store契约；未改UI或真实部署开关。
- 发现原生GPG他人验证500后继续追加key元数据，行为测试另复现删除后panic。新独立clean61e5f31/0046仅修复错误终止、owner过滤和空结果；旧37a5bab与45补丁制品不改。
- 最后候选真实双身份原四scope、六字段真正修改/原生读回、SSH/GPG新管理ID完整创建/签名/拒绝/删除与native+双portal重启通过；成功写入不盲重放。
- 门户4474全服务、类型/build、26相关浏览器通过；原生完整相关包仍有父版本相同Windows OpenSSH ACL失败，不写全绿。fmt/lint/独立构建与46补丁精确tree重放通过。
- 失败、扫描、源码身份与制品保全详见[本批证据](../evidence/2026-11-26-r04-account-current.md)。继续最后候选A2/A3/A4/A9与相邻业务真实链、A10/A11/A12及原全B；本批不满足阶段main集成出口。
