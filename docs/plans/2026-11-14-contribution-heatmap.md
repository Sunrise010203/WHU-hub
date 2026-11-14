# Contribution heatmap native privacy gate

**Goal:** 核验F11贡献展示的原生热力图路线，先证明计数/隐私含义，再决定能否接入；schema存在不等于能力完成。

**Architecture:** 只在既有全新隔离Gitea harness增加native-only模式；原四scope三个身份，分阶段创建真实公开/私有Issue及评论、修改fixture隐私/成员/活动设置，用相同来源用户比较本人、仓库owner、无仓库关系reader视图。不改产品接口、前端、真实环境或业务库。

**Assumptions:** 沿用已批准连续开发与本地提交；不用子代理、不推送/合并/部署/启用，不扩scope。学校SSO排除。当前a4b760f为已验证基线，累计60个限定能力/修复，不是完整工作包或全B。使用Code/brainstorming/writing-plans/executing-plans流程，用户已要求不再逐方案审批。

## 1. 原生先行 → verify: 可复跑原始分阶段报告

- 新建scripts/verify-contribution-heatmap-gate.ts，注册verify-collaboration.ts的dispatch、scope、native-only提示；仅用现有二进制/三个fixture账号/新数据库。
- 保存当前Swagger路径、响应及所引定义；同时记录日期/计数结构，避免擅自解释为GitHub年度贡献。
- 空来源基线、公开Issue、公开评论、私有Issue/评论分别观察，包含非仓库成员reader和本人；来源performed feed及仓库当前状态辅助解释，不能靠枚举feed重建完整贡献。
- 分别核验hide_activity=true/false且读取实际settings、公开仓库转私有再转公开、私有仓库成员撤销、来源public/limited/private。复核refs不变，关闭浏览器/服务。
- 任何未核实隐私或不可分解聚合不接入“公开贡献”；产品NO_GO不等于全部替代路线/全F11不可能。

## 2. 决策与实现 → verify: 证据支持的契约

- 若原生聚合有可靠、可执行的产品隐私边界，另补明确受限契约/默认关闭设计、先红测试再最小实现和真实OAuth；不能跳过安全前提直接包接口。
- 若不满足，保存失败和反例，新增原生路线NO_GO契约，不新增产品开关/接口，不计能力数；保留完整F11贡献缺口和可行替代路线要求。

## 3. 回归及保全 → verify: 冻结源码/SHA/历史字节

- 类型、服务基线1349、build；native门禁冻结前后独立实例。若无产品更改不冒称新OAuth产品验收；旧public activity真实OAuth与工作台4做兼容回归，build先于浏览器，不将CPU重测与仓库创建并行。
- 历史证据1984文件运行前备份，保存本轮输出后恢复旧字节；源码SHA及Git index字节核验、原始日志/SHA256SUMS/-text、凭据模式扫描与监听/子进程清理。
- 更新契约、回执及当前状态/台账/roadmap/A-C交接，不缩减全部F域剩余任务，仅本地提交。
