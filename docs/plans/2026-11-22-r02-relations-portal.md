# R02.2 任务3：门户结构化关系消费与可靠写

**Goal:** 消费0029独立原生typed关系能力，实现当前授权的单项/20条批量与durable UNKNOWN，不用依赖或正文引用替代。

当前第1–4步已完成本地B/API验证：43 typed定向/228相关/3515全服务、类型及Vite构建通过；最终独立新开关真实OAuth12组、当前旧依赖9/规划8/治理6/批量9及完整贡献30通过。独立 `WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED=false` 与旧只读开关隔离；单项/20条typed批量、独立durable dispatch及实际进程中断/丢响应/原生和门户重启/flag-off只读UNKNOWN已验，不重派/续跑/补偿。原生clean `c4d340b`、0029及binary未改；[全原要求核对](2026-11-22-r02-relations-final-audit.md)。冻结与最终签收只认[R02摘要](../evidence/2026-11-20-r02.md)。仅本地、不push/合main/部署/替换实例/生产启用/A前端修改，不派subagent，学校SSO排除。

1. 新`shared/issue-relations.ts`与`server/issue-relations-contract.ts`、测试：先以可编译宽松解析观察行为RED，再严格能力/header/cache/status/JSON原字节、稳定身份与完整500边/501拒绝。三种typed边须关联源、canonical相关边/唯一排序、跨节点及仓库/编号身份一致；父子计数必须与完整当前parent入边状态相符。保留legacy self/多父/有向环用于显式只读修复，不在decoder假装证明全图DAG。归档/closed仍可读取。真实11组OAuth成功上下文都经过decoder，独立夹具选择绑定源和候选；验证不是门户写。
2. 新默认关闭开关、当前actor/token/grant/origin与所有涉及仓库/单元授权、HTTP严格边界；single是一项batch，1–20唯一`kind,number,targetId,type,operation`。parent/related候选write，duplicate候选read；两个归档仓都不可改。每一步只推进本批明确边/派生children，不吸收外部变化，旧只读关系与依赖入口不变。
3. 新独立durable operation表，仅保存UUID/派发状态和必要稳定选择，不保存关系影子图/正文/token。精确确认、Origin/CSRF、派发边界前后分类，部分/UNKNOWN立即停止；丢响应、真实进程中断/重启、开关关闭只读恢复不得重派/续跑/补偿，也不得从当前边归因APPLIED。
4. 定向RED→GREEN、相关/全服务及类型构建；真实原四scope非admin Issue/PR/跨仓/三类单项批量、当前撤权/归档/状态/单元、真实成功丢弃/进程中断/重复UUID零派发与内容/refs/依赖保全；旧依赖9/规划8/治理6/批量9及原贡献链联验。逐hash保全旧制品后新冻结，任务3完整原要求才评估R02.2签收。

本目标验收后45目标11 VERIFIED/0 IN_PROGRESS/34 TODO；历史102/main74不按测试/接口加数。R02.3–.4与其余B、A/C/UI或生产不代签。
