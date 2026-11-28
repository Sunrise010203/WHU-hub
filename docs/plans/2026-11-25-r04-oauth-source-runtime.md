# R04 普通轮换真实产品消费者小批

沿用已批准设计与 executing-plans，单代理；当前 native clean37a5bab/45补丁及所有旧证据冻结。此次只补 A5/A6 的真实 OAuth source 消费者缺口，不改原四 scope、生产配置或业务计数。

1. 新 ignored runtime 建立旧索引/产品源基线，逐 hash 复用当前 binary/static。分别建立新 db/file provider、各两个进程及普通 owner/control 账号，队列/index 隔离。
2. 在隔离 native 内创建真实 OAuth application 和 Gitea source，使用原四 scope、自身原生 authorize/token/profile 接口，不用 mock IdP。配置仅属测试 fixture，不涉及学校身份、额外外部资源或生产身份源。
3. 真实原生绑定流程触发 gothic Save → RegenerateSession，断言同一 family/generation 轮换、旧完整 cookie 跨进程拒绝、当前 cookie 保持；完成 code exchange/account link，再从独立上下文以该 source 完整登录，验证新 family 与控制账号隔离。
4. 真实撤销、重启与只读核对；若发现产品缺陷，先保留有效 RED，再最小修复及受影响完整包/fmt/lint/build/补丁重放和真实链回归。不在旧候选或冻结 runtime 原地修改。
5. 保全旧索引/产品源，扫描实际凭据，记录原始失败与准确限制、哈希索引和本地检查点。不重复成功写入、不提前签 A1–A12/R04.1/全B，不同步 main 或启用生产。

## 本批开始时的剩余门禁

| 门禁 | 当前已有证据与仍需补做 |
| --- | --- |
| A1 | 六字段/SSH/GPG 旧证据；当前候选重跑及约定 key 协议移除仍待 |
| A2/A3/A4 | PAT、TOTP/recovery、软件 WebAuthn 已有真实局部证据；最后候选回归仍待，实体硬件与并发挑战不冒称通过 |
| A5/A6 | 真实双进程 file/db 撤销、remember/迟到写/迁移故障已有；本批补普通轮换真实产品消费者，非完整历史 binary 升级 |
| A7/A8 | 双门户真实 OAuth/分页/撤销/故障已有；字节损坏及 Windows 实际可行路径故障仍待，EBUSY 和 COMMIT 注入范围保留 |
| A9 | 旧候选 grant 联验通过；最后候选仍需回归 |
| A10/A11 | 最后候选相邻业务链、全服务/类型/build/浏览器与原生完整门禁仍待；历史浏览器失败保留 |
| A12 | A/C 独立入口/清理/运行资源及硬件签收未完成，不由作者代签 |

45 项仍为 12 VERIFIED / 2 IN_PROGRESS / 31 TODO；R04.1 与 R02.4 继续 IN_PROGRESS，后续完整 B 顺序不变。

## 本批结果

db/file 均实际完成原生 OAuth source 同族轮换、绑定、独立完整登录、跨进程撤销与双进程重启；不再仅有 helper 证明。4完整 Go 包99顶层/263通过事件，产品源不改。首轮审计列名观测失败、保留的已登录族及日志 code/state 去敏原件均记录；19旧索引/1665制品、1096产品源保全。详见[证据和边界](../evidence/2026-11-25-r04-oauth-source-runtime.md)。未将 R04.1 或 A6 全部签收，下一小批补 A8 真实目录故障。
