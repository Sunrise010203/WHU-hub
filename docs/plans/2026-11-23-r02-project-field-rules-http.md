# R02.4 通用字段规则公共配置检查点

按已批准总计划直接执行，使用 executing-plans；单人串行，不再请求方案审批。

**目标**：让 A 能以当前登录身份配置和观察已完成的字段规则 worker；HTTP 不是执行器，不提供 tick、重放、凭据上传或跨 actor 接管。

1. 新独立默认关闭 `WEB_PROJECTS_FIELD_RULES_CONFIG_ENABLED`，依赖原 FIELD_RULES 开关；注册 `GET .../field-rules`、`POST .../field-rules/configure` 与 `POST .../field-rules/acknowledge`，共享类型。严格 32KiB UTF-8/无重复键 JSON，同源 CSRF、WEB_WRITE、显式 actor/confirm、字段和策略双 CAS。
2. 复用原 worker 的完整当前授权、首次追平不回填、typed/feature gates、actor/stream 绑定、引擎互斥和 UNKNOWN 只读确认。GET/HEAD 不消费事件或派发；配置后撤权/注销返回明确可能保存，不补偿、不重试；关闭/归档允许停用和当前授权只读确认。
3. 明确私有持久且互异的原字段/事件库，真实路径及 junction/static/其它 DB 别名拒绝。先保存可编译行为 RED，再实现；当前权限最终 await、竞争、会话注销及历史保护回归。
4. 新实例真实原四 scope OAuth：浏览器 HTTP 配置、独立 Node worker 消费同库、关闭/重开转换、人工值保护、暂停积压、另一 actor/撤权拒绝、提交后 UNKNOWN/只读确认、重启恢复和旧链回归。全服务、类型/build；旧冻结/37patch/native/binary 保全后本地提交。

不修改 A UI、原生或旧接口，不 push/合 main/部署；不代签原生动作、actor 迁移治理、资源日历或全 R02.4。45 目标仍 12 VERIFIED / 1 IN_PROGRESS / 32 TODO，学校 SSO 排除。

## 检查点结果

19 新/96 专项/3851 全服务测试、类型/build 通过，保留 13 行为 RED/初版两个失败及旧编译目标不支持 findLastIndex 的类型失败。公共 API 只映射精确引擎冲突为 409，未修改原 store/trigger 或旧接口语义。最终第二全新实例 8 组真实原四 scope OAuth 与全部原链回归通过；首轮 7 组是中间结果。各 8 次 native 重启，全进程退出。完整范围、非原子边界和剩余要求见[公共契约](../backend-project-field-rule-http.md)和[唯一阶段摘要](../evidence/2026-11-20-r02.md)。继续原生动作、actor 迁移治理、资源日历/其它原高级规划和最终原目标联验，不以此签全 R02.4。
