# Issue逐项多变更批量计划验证回执（2026-11-16）

- 基线57a2961，计划cafc64b，产品86a834c；最终冻结 **1c36f600d0dfd99b62b05df12675caefc170e6fd**。
- [契约](../backend-issue-batch-plan.md) / [计划](../plans/2026-11-16-issue-batch-plan.md) / [摘要](issue-batch-plan-20261116/summary.json) / [真实运行映射](issue-batch-plan-20261116/runs.json) / [SHA256](issue-batch-plan-20261116/SHA256SUMS)。
- 新增34专项，73/73新旧batch、367/367相关、2483/2483全服务、tsc/build、工作台4/4通过。761源码SHA、3424历史证据逐字保全，根browser旧报告恢复。
- 同一冻结源码串行：原生4、新真实OAuth9、旧batch9/content7/governance6/form-submit5/Markdown8/CRLF11全部completed=true。初始native/OAuth探索报告另留，不冒充最终冻结验收；OAuth期间不重建dist。

## 真实业务证据

原四scope、非admin writer对两个明确普通Issue各自指定不同标题/正文和元数据，真实七步依次生效，空正文及Unicode CRLF原样保留；标签和负责人是增量，原绑定不被替换。真实移除标签/负责人和清空里程碑，mixed noop跳过/all noop零写；read、原生PR alias、跨actor revision在写前拒绝。实际Issue200后fixture并发改正文使整体409且不返回部分内容。CSRF/Origin/HEAD/query/确认/归档/Issue单元、退出、重启与关闭新开关后的旧batch形状均保持。

分别在实际第一步和第七步成功后撤权，门户均503 ISSUE_BATCH_UNCERTAIN、仅error、无后缀派发/重试/补偿。owner独立原生回读：早停第二Issue正文已清空而其状态仍open，第一Issue及后续元数据未动；末停两个Issue各自正文及closed均已生效。fixture reset只隔离下一验证场景，不是产品恢复或回滚。未选第三Issue、PR身份/内容/分支及所有Git refs保留；审计仅ID/number/kind/index/non-atomic。

单元独立覆盖实际20目标/40步骤、不同内容/空值/输入顺序、所有旧元数据变体、静态绑定与完整预测包装超限第一写前拒绝、固定和独立刷新actor/token/grant派发前后变化、审计各阶段失败与审计hook后凭据变化、内容echo损坏/网络/429未知停后缀、较晚步骤改动早期正文、关闭/严格输入/HTTP。20目标容量不是本批真实OAuth或生产吞吐验收，身份对象分离也不冒充OAuth对象注入。

## 保留失败与修正

1. 六初始产品测试因缺路由404全部红，不称其后续断言都已执行。
2. 首次native完成两组后失败：PR的head/base嵌入仓库open_issues_count随关闭已选Issue合法从3变2。只对该字段独立断言前后预期，其余完整PR字段仍逐项保留；修正后4组通过。不是产品权限/内容保护放宽。
3. 首批45运行绿，但tsc识别v.edits/v.numbers仍unknown；统一先校验selection再映射后类型通过。保留失败类型日志，不用tsx绿灯冒充类型验证。
4. 身份扩展70/71：新审计fixture误读callback参数index1（repo）为detail。明确断言repo10、actor2、detail index3的ID-only模式后通过，没有修改产品审计/授权规则。

## 边界、计数与运行

82→83仅一个逐项多变更计划能力，不按类型/操作/API数拆计。同仓20个普通Issue、每项8步、合计40；128KiB请求、源body64KiB、完整门户JSON256KiB。全部步骤S和实际变化M分别计前/后观察，最坏5040固定GET＋40写另授权；新OAuth产品fetch记录2089次原生API请求与18次产品写尝试，不含fixture provisioner调用，非单接口或全部登录HTTP预算。无CAS/全局原子/整体deadline/生产容量保证，未知可能零/部分/全部已生效；旧revision内部证明变化后必须重新预览确认。

无新依赖、库、表、worker、队列或UI；持久事实仍为原生Issue，不存在可自动续跑的本地批次。精确核对本批11个隔离实例路径的Gitea子进程均关闭、4480/4580/4180无监听，未强停任何进程或旧服务。归档仅合成报告/日志与既有UI回归截图，不归档实际env/ini/DB/凭据；文本模式扫描不等于普遍秘密证明。

跨仓/更大批量、子任务/重复/可靠依赖、高级Issue及其它F域、A/C非作者/UI/生产签收仍缺。学校SSO排除，仅本地提交，不push/main/部署/启用，长期全B目标active。
