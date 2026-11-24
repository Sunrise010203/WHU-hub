# 当前授权资源约束排程预览

> 2026-11-24 P0 本地收口：已真实复现并最小修复其它 SQLite WAL/SHM 消失/重建造成的归档提交后 ENOENT→UNCERTAIN；原历史失败缺内部 trace，不宣称唯一根因。最后候选配置79/相关281/标准全量4403全部通过、类型/build通过，真实原四scope双身份配置10组+旧预览11组及native/portal重启通过。原失败与首修失败保留；详见[P0最终证据]( evidence/2026-11-24-p0-scheduling-path-race.md )。用户已授权阶段验收后同步GitHub main，目前待集成验证；不含生产部署/开关。R02.4仍IN_PROGRESS，12 VERIFIED/1 IN_PROGRESS/32 TODO，全B goal active；下方旧时点结论和禁止push描述保留为历史，不替代新授权及当前状态。


## 开关与HTTP

`WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED=false` 独立默认关闭。启用要求 `WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED=true` 及其原portfolio/字段/成员依赖；非法开关或缺依赖启动失败。仅Gitea，不增加scope；沿既有登录、精确原四scope、Origin/CSRF、当前普通仓库read及Projects/Issue/PR单元授权。归档可读，不要求业务写开关，不启用自动worker、生产或UI。

`POST /api/portal/v1/projects/planning/resource-preview`：

```ts
{
  planning: { windowStart, windowEnd, scale?, targets }, // 原portfolio完整输入
  scheduling: {
    horizonStart, horizonEnd,
    calendars: [{ id, workingWeekdays, exceptions: [{ date, working }] }],
    resources: [{ id, calendarId, capacity }],
    tasks: [{ key, calendarId, workDays, demands: [{ resourceId, units }],
              notBefore?, startOn?, finishBy? }]
  }
}
```

planning的targets明确最多5个不同仓库Project及真实稳定字段UUID，不接受客户端edges、原生身份、凭据、缓存结果或权限。所有唯一图节点必须逐项配置，包含不匹配显示过滤及递归boundary；boundary仍不可排，不能靠不提供其任务配置丢弃节点。scheduling是**当前请求明确提供的临时假设**，不是原生工作量/人员实际可用性、持久配置或已保存策略的证明。[日历/容量/约束和有限启发式完整语义](backend-project-resource-scheduling.md)。

仅接受32KiB原始字节、严格UTF8/JSON；任意层重复键、未知根键和URL query拒绝。排程内部未知键/无效引用/约束配置422；字节超限413。内部工作量/日历校验可能发生在当前完整授权图读取之后，但任何失败都没有写效果或私有部分图响应。HEAD无路由，无GET副作用。

成功：`{planning:ProjectRecursivePlanning,schedule:ProjectResourceSchedule,complete:true,nonAtomic:true}`，`Cache-Control:no-store, private`。planning保持旧递归结构和旧elapsed CPM分析；schedule使用明确working effort，二者不是同一估计方法，不覆盖旧CPM。

schedule可为ready/empty/unavailable。搜索受限、无可用日、硬日期冲突等返回明确 `priority_search_exhausted`，不宣称全局不可行或最优；有boundary/缺失或冲突副本计划/SCC仍unavailable。不可用是200的明确分析状态，不是部分日期建议。非法配置、scope/授权/观察变化等错误只返回error，不附带之前看到的计划/日期。

## 当前授权与完整性

原递归消费者仍是唯一事实图来源，先授权所有明确仓库后读完整未筛成员/日程；可靠原生上下文遍历全部前置/后续闭包，逐节点当前权限，正反边印证，多轮完整观察、末轮全部节点/成员/Project再读和最后同步SQL字段证明均保留。actor/token/grants/origin变化、真实撤权/单元关闭、关系/成员/计划变化整拒，不从普通列表降级，不使用客户端关系。

旧递归仅增加可选**同步**完整观察回调；旧调用者不传时不改变响应或门禁。新预览在每轮完整未筛portfolio+图上计算和预算，最终同步重算；不在字段最终同步证明之后增加异步动作。显示过滤不能削弱资源占用或预算，完整未筛planning包装+schedule共同不超过256KiB；组合超限 `413 PROJECT_SCHEDULING_LIMIT`。单独旧递归合法不代表组合合法。原生与SQL仍非全局事务，未观察ABA/最后观察窗口和请求放大限制继续，非生产容量保证。

## 状态与剩余范围

预览只做GET原生读取，不修改字段文档、Git refs、Issue/PR正文、状态、负责人、Project或成员；临时参数改变仅重算本次结果，不落盘，不缓存私有图。独立新实例/原四scope真实OAuth、native与portal重启验收见R02阶段摘要，原始失败和证据位于独立冻结索引。

新[持久配置](backend-project-scheduling-config.md)已接独立默认关闭当前授权worker/HTTP、私有路径保护及保存前后核对；旧临时预览仍不持久化。递归消费者仅新增可选完成钩子供公共配置复用，异步当前权限核对在最终同步SQL证明之前，旧调用者响应/门禁不变；不能从store可接收actor/binding推导用户已有访问权限。

**显式版本绑定/CAS排程日期应用与UNKNOWN提交治理、跨Project写回一致性、其它约定自动动作及原目标完整联验仍缺。** 不签自动排程应用、全R02.4或全B。仅本地，不push/合main/部署/替换旧实例/改A UI；学校SSO排除。
