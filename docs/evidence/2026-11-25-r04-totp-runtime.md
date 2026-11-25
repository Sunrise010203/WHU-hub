# R04 TOTP/恢复码真实流程与一次性消费修复

2026-11-25。门户基线 `c8677425cb49067a7cfea12b56313910e7de68e6`；独立原生 clean `37a5bab8d2fbc6970cc3c1408b93e1da902ba449`，45补丁精确顺序重放 tree `8e8ff53560411b0a840144137c6c7409b0202173`。新 binary SHA256 `d089bcb63722d3c6af7afd41b062882d72aee41f72b6e5742e921aaeca5eec76`，114622464 bytes，Go1.27.4/CGO0/sqlite/sqlite_unlock_notify，VCS modified=false。

本批完成A3本地B原生HTTP TOTP/恢复码流程及实际重启，修复范围内两个确定性模型交错缺陷；不签完整R04.1、全B或A/C生产条件。原件仅在ignored `.runtime/r04-totp-runtime-20261125`，见[SHA256索引](r04-totp-runtime-20261125-artifacts.csv)。旧PAT、grant及更早冻结runtime/source/binary不改。

## 有效失败与最小修复

`recovery-red` exit1，两项SQLite行为失败保留：

1. 已读旧TwoFactor快照→TOTP消费成功→迟到恢复码再生的全字段更新清空LastUsedPasscode，同一TOTP重新成功。
2. 两个请求预读同一恢复码，按旧Web路由的Verify→Generate→Update序列执行，两次都报告成功。RED在测试中明确复现原路由模型序列；非直接路由并发、非网络屏障。GREEN将同一双预读场景改为调用新的权威消费方法，未冒称测试API完全未变。

补丁0045增加按当前ID/UID/加密secret/scratch hash+salt的单条条件消费，清空已用恢复材料；只有一条更新能成功。Web恢复码登录和密码重置共同使用此点，后者在密码更新前消费。再生更新仅写scratch两列并匹配owner/secret，零行报不存在，不覆盖TOTP已用码；TOTP消费同时约束当前owner/secret。没有新表、迁移、依赖或scope。

恢复码消费和后续密码校验/账户变更/会话完成**不是跨业务原子事务**：后续失败不会返还已消费恢复码，与既有TOTP消费先行语义一致。不会自动生成第二份对外可用的新恢复码；用户可在已登录安全页显式再生。

| 验证 / 退出 | 权威结果 |
| --- | --- |
| recovery-green / 0 | 两项RED场景通过；错误、再生后旧值、删除、错误owner/secret均不能消费，保留当前恢复材料 |
| recovery-route / **1** | 测试夹具默认ActiveCodeLives=0，生成的密码重置码自身即无效，失败在进入被测消费前；不称产品RED |
| recovery-route-configured / 0 | 仅给隔离测试设置有效180分钟期限；有效恢复码进入密码校验，空密码失败后同恢复码重试被拒绝，密码hash不变。是路由夹具，不是真实邮件投递 |
| native-fmt / 0；native-fmt-final / 0 | 既有本机缓存formatter；最终源码fmt通过 |
| native-lint / **1**；native-lint-final / 0 | 本次删除旧逻辑后留一个块首空行，revive拒绝；删除自己的空行后受影响model/auth及Web auth Linux lint 0 issues，未禁lint |
| native-related-full / 0 | 9个完整受影响包，153顶层/370通过事件，0失败；额外routers/api/v1/user编译但无测试，单列不计测试包 |
| native-build / 0；native-binary-metadata / 0 | 独立新binary、clean37a5bab身份；45补丁check/apply到精确tree，0045 SHA256 `1f0b6d462445fa1f0a8ec276c838bdd821db78ff9f693ff730994d0c79c5c71d` |

Windows初次新clone遇长路径checkout失败（工具退出1，非产品失败）；未改冻结父源，开启该命令longpaths后补齐工作树并read-tree恢复新clone索引，再只改列出的5个文件。没有删除重建旧源码或覆写失败测试日志。测试中Windows SQLite临时文件清理告警保留。

## 实际HTTP流程

全新隔离原生DB、普通双账号、db session provider；两个独立门户进程各自真实原四scope OAuth。所有secret、恢复码、密码、cookie及完整敏感响应只在ignored private/；门户不代理MFA表单或接收MFA材料。

`verify-totp` / 0：

- 原生Web启用页实际生成secret/二维码；错误Origin和cross-site Fetch Metadata403、错误码不建立MFA；正确TOTP启用并实际显示一次性恢复码。
- 另一账号即使提交本人uid/id也不选择本人MFA；再生/停用未变更目标状态和审计。本人跨域再生/停用403。
- 真实密码第一阶段只进入pending MFA，不增加已认证会话族或remember；protected设置仍跳登录。错误TOTP及同码重放拒绝，正确TOTP完成登录后才各增加一条会话族/remember。
- 原恢复码真实登录成功；另一个独立pending上下文再次使用拒绝且不登记新会话。
- 连续两次显式再生，尚未使用的前一恢复码也失效；两门户protected profile仍200。

`verify-totp-restart` / 0：原生实际从PID7996停止，PID30808启动后验证：

- TOTP仍启用，原已用/被再生替换的恢复码拒绝；新未用TOTP可完整登录。
- 最后再生的恢复码可登录一次，再次使用拒绝；恢复码消费没有恢复刚消费的TOTP，同码再用仍拒绝。
- 本人停用MFA后行消失；停用前pending上下文用旧TOTP或恢复码均404且不能登记已认证会话；新的独立密码登录不再要求MFA并成功。
- 另一账号原生登录、两门户OAuth身份仍有效；本人审计恰为enable一次、regenerate两次、disable一次。他人及浏览器跨域拒绝没有对应成功变更。沿用既有best-effort审计，不宣称与MFA写入原子。

实际Web表单证明与视觉/键盘/A可用性分开。恢复码单赢家是确定性SQLite双预读模型证明，不冒称真实网络屏障；未使用真实用户secret，不验证学校SSO或硬件。

## 保全及后续

- 17旧索引/1484唯一冻结制品长度摘要和1096产品源不变，3ed5d29/28b866f/37a5bab原生均clean。
- 31实际私有值（含10字符恢复码及6位TOTP）对88份公开材料及门户DB/sidecar扫描零命中；私有材料/原生DB/config仅哈希索引，不入Git。
- 自建4860/4861/4862监听全停，全部成功写入无盲重放。无push/main合并/生产部署/启用。
- A4 WebAuthn、A1/A5/A6/A8剩余、A10相邻链、A11最后候选标准全量/浏览器及A12独立交接继续；认证改变后最终须重跑A2/A9和相邻链。本批未改门户产品源，不把旧标准门禁充作最后候选结果，历史浏览器/原生失败保留。
- 45业务目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**；R04.1仍IN_PROGRESS，全B goal active。完整阶段出口后才按已有授权审查集成并同步main，生产启用另需批准。
