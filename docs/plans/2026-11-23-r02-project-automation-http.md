# R02.4 自动规则配置HTTP与A消费契约执行清单

承接已批准任务3，使用executing-plans及security-auditor；不另开审批、不派子代理，仅本地，不push/合main/部署/替换旧实例/改A UI，学校SSO排除。已有80制品及全部前序freeze、0037源码/37patch/binary不修改。

1. 新独立默认关闭配置HTTP入口，复用现有策略/事件及字段库，明确持久绝对私有路径，真实路径/静态目录及其它数据库别名拒绝。只支持当前登录者作为策略actor，禁止提交凭据、指定其它actor或自动启动worker；操作员外部worker生命周期不变。状态GET无消费/字段/原生写副作用。
2. 严格4KiB字节JSON/无重复键、路径/空query、明确confirm/actorId/规则及字段revision，复用原字段及负责人校验。共享A可消费类型；启用/完整替换/移除负责人/停用和只读确认均沿既有原权限和绑定，不提供tick/重放/凭据托管HTTP。跨actor拒绝不得提前推进inbox。
3. 配置写后重新核对当前身份/权限和配置版本，失败明确UNKNOWN，不补偿或盲重试；暂停可用于已关闭/归档项目。确认保持原intent/proof/priorStatus及原授权未认证，不POST/改字段。全局写开关与CSRF仍生效，审计无凭据/正文。
4. 先可编译HTTP缺能力行为RED，再GREEN；专项涵盖开关/认证/CSRF/严格输入、双CAS、跨actor/撤权/会话变更、GET无副作用、实际只读确认和储存路径。真实原四scopeOAuth经已注册HTTP配置、当前状态/暂停、外部worker执行、未知确认及撤权/跨actor失败，重跑旧负责人10组/字段6组/consumer4组/nativefeed6组。
5. 全服务/类型/构建、完整旧源/37patch/所有旧freeze及binary保全，新制品独立冻结、本地提交。通用规则/actor迁移治理、SQL完整事实历史/实际燃尽、其它高级规划/原目标联验和32 TODO仍继续；45目标12 VERIFIED/1 IN_PROGRESS/32 TODO，全B active。
