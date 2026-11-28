# 资源日历与约束排程内核

内核是内部纯计算 `projectResourceScheduling(nodes, edges, input)`，本身无持久配置、worker 或日期写回；新独立[当前授权公共预览](backend-project-resource-scheduling-preview.md)复用它，旧 direct-only CPM 与递归入口的契约/结果不变。不能由本内核签收完整资源规划产品、自动排程应用、R02.4 或全 B。

## 输入与事实边界

- `nodes/edges` 必须来自既有完整、当前授权的递归规划图，不接收客户端自带关系。内核不读取原生服务，不证明调用者权限。后续产品接线仍须原四scope、全部明确仓库预授权、多轮完整关系/成员证明和最后同步字段校验。
- `input` 为显式 `horizonStart,horizonEnd,calendars,resources,tasks`。所有日期为 UTC 四位年 `0001-01-01` 至 `9999-12-31`，horizon 左闭右开；不裁剪原工作量来制造可行结果。所有记录只接受契约列出的键。
- 日历：`{id,workingWeekdays,exceptions:[{date,working}]}`，周日0至周六6，重复日/例外拒绝；例外覆盖周规则，允许假期和周末补班。资源：`{id,calendarId,capacity}`。ID是显式配置标识，不是推断的用户名/请假/真实人员可用性证明；资源容量1..1000000整数。
- 每个唯一节点恰好一份 `{key,calendarId,workDays,demands:[{resourceId,units}],notBefore?,startOn?,finishBy?}`。`workDays` 是明确正整数工作日量，**不使用旧计划 elapsed 天数猜测工作量**，也不把关闭状态当实际剩余工作量0。需求可明确为空；有需求时必须引用现有资源，1..容量的整数单位，同资源不能重复。
- 不能遗漏未命中的节点/隐藏成员。相同 Issue 多 Project 出现保留完整计划，只有全部副本完整一致才可计算；只占用一次资源。未知、重复、缺失引用及无效配置422 `INVALID_PROJECT_SCHEDULING_INPUT`。

## 排程语义

固定字典序拓扑串行排程（`algorithm:'serial-key-order',optimal:false`），不宣称最优工期或完备约束求解。每次选择当前无未排前置的最小key，为其寻找最早满足下列全部条件的连续工作日序列：

1. 任务日历及全部需求资源日历的工作日交集；日历非工作日可暂停，资源容量冲突**不能**被删除成假期或拆分执行。
2. 开始不早于 horizonStart、原计划 start、可选 notBefore，以及全部真实前置的排程 finish；仅 FS 零lag，不发明其它原生关系。
3. 有 startOn 时必须恰好从该日开始，且仍需满足全部下限、日历和容量。finish 为最后工作日次日，必须不晚于 horizonEnd 与可选 finishBy（等于允许）。
4. 任务在每个工作日同时占用全部需求资源单位，跨 Project/仓库共享同一个配置资源 ID 的容量；与展示顺序、筛选无关。

容量检查使用工作日候选和阻塞前缀和，避免每个候选重新扫描整个工期。输出按key排序，不排序/修改调用者原对象。

成功为 `{status:'ready',algorithm,optimal:false,horizonStart,horizonEnd,finishDate,tasks:[{key,startDate,finishDate,workDates}]}`。workDates 列出全部真实建议工作日，以便独立核验容量和约束；没有原生/门户写入或实际完成时间含义。

空图且tasks空返回 empty。boundary、缺失/冲突计划和真实 SCC 沿既有图检查返回 unavailable/reasons/cycles，不伪造工期；复用旧分析仅作这些结构检查，**旧 elapsed CPM 的 date_overflow 不作为新工作量排程结论**。新排程完全受明确四位年 horizon 约束。

找不到候选返回 `unavailable`，唯一当前失败key原因 `priority_search_exhausted`，不返回已经排好的部分 tasks。此结论仅说明该固定优先级搜索未找到方案，**不是全局不可行证明**：先安排的无约束任务可能占用后续固定开始任务的位置，换顺序可能有解。此处既不悄悄违反硬约束，也不冒称已穷尽其它排序。

## 有界拒绝与当前验证

最多200唯一节点、1000边、50日历（每份3660例外）、100资源、每任务20种需求、每任务3660工作日、horizon最多3660日、全量累计10000工作日分配。超计数/总预算413 `PROJECT_SCHEDULING_LIMIT`，搜索前整体检查，无法通过不可排任务逃避预算。日历、资源容量和所有配置先校验，再返回空图/不可用图结论。重复边/未知端点/无效原计划仍沿旧图拒绝。

70项行为测试包括可编译空实现的56项真实RED、假期/补班/闰日/最小最大年、非抢占容量、deadline/固定开始、共享/多资源及跨Project副本、SCC、严格输入和完整限额、不修改深冻结输入；30个固定种子网络独立核验 FS、工作日连续性、工作量与容量。原始失败不删除，见本批R02摘要和冻结索引。

## 后续仍须完成

默认关闭公共 preview及其当前授权接线另见新预览契约/当前R02摘要，不再由本内核历史范围判定缺失。工作量/日历/资源持久版本、跨Project配置一致性、显式版本绑定/CAS排程应用及提交未知治理，必须继续实现。本内核原批没有新OAuth/Go/部署验收，不复用前批结果冒称重跑；新预览真实OAuth另有独立证据。不新增UI、scope、原生patch或binary；不push/合main/部署/替换实例。学校SSO排除，全B仍active。
