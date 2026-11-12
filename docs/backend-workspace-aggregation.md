# 工作台聚合读取契约（2026-11-11）

范围：A交接F04；既有 `GET /api/portal/v1/workspace/repos` 的性能和安全边界，不新增UI、字段、开关或部分成功语义。分页默认12、上限20；排序、筛选、结果顺序保持列表顺序。

## 身份与权限

- 每个HTTP请求开始和成功返回前各一次原生 `/user`，合计2次；不跨请求缓存身份或权限。最终与开始保存的不可变用户ID/login及identity引用比较，不能将可变对象与自身比较。
- 逐库授权不删减：列表适配器校验一次，卡片开始一次，所有卡片数据读完后再最终校验一次，共3N次原生repo读取。跨Fork PR原有源/目标/源授权保留，额外请求不包含在3N内。
- 工作台专用access在repo await前后检查session对象仍在Map、identity引用相同、ID/login相同、未过期。其它路由的 `securityAccess` 不变。会话为单实例门户Map，不是跨实例或原生会话治理。
- 最终库状态核对ID、ownerID/login、名称、可见性、默认分支、archive/empty/PR启用及read/write/admin。途中失权、身份/库状态变化、上游失败均整页错误，不返回已经读到的私有卡片。

## 调度与失败

卡片阶段固定4个worker，每卡内部仍按topics→commit→members（仅admin）→PR顺序读取；所有卡片完成后，另用最多4个worker做最终repo复核。结果按输入下标存放，不按完成时间重排。

观察到错误即停止领取新卡片/复核任务，等待已经派发的worker回调收尾后抛出错误；没有自动重试或部分结果。只读者 `collaborators:null`，空库无伪造提交，topics畸形502，非空库缺提交502，错误不会包装成空数组或0计数。

**4不是整个请求或服务的原生GET并发上限**：既有列表逐库校验仍可同时发出N次请求，PR映射也保留逐PR跨Fork授权fanout；多个HTTP请求各有自己的池。底层既有 `Promise.all` 在子读取失败时可能先reject，worker收尾并不保证这些底层子请求全部取消/排空。这些既有语义未在本项扩大改写，不声称已解决全局限流/取消。当前错误排空测试覆盖卡片直接读取及最终复核，不等于所有嵌套fanout故障的证明。

## 测量与限制

合成协议矩阵使用全部admin、非空仓库、无PR，单次GET注入50/200ms延迟，每种12/20库场景5个顺序样本。总请求 `9N+3 → 7N+3`，其中 `/user:2N+2 → 2`，repo始终3N，数据读取4N、search1。只读者不读members、空库跳过commit/PR；真实PR可能增加授权调用，不能套用固定总数。

原始样本和源码摘要见 [验证回执](evidence/2026-11-11-workspace-aggregation.md) 及同目录 `workspace-aggregation-20261111/`。p95采用nearest-rank，5样本的p95等于最大样本，仅可作本次模拟对照，不是生产尾延迟/吞吐SLA。真实OAuth另测普通读者、实际撤权/改名及logout，不与合成基准混称。

最终复核仍是跨服务多次读取，不是Gitea的原子权限快照；最后一次核验与输出之间仍有TOCTOU，不能撤回已下载内容。topics、commit、PR也非同一时刻事务快照。全局并发、超大PR列表、真实网络/生产负载和A/C独立闭环需另外验收；固定SHA遍历、通知、依赖告警和其它全B职责不随F04结项。

## 复验

```powershell
node --import tsx --test server/workspace-performance.test.ts server/workspace.test.ts
node --import tsx scripts/benchmark-workspace.ts <new-report.json>
$env:ISOLATED_GITEA_PORT='<unused-native-port>'
$env:ISOLATED_PORTAL_PORT='<unused-portal-port>'
node --import tsx scripts/verify-collaboration.ts --workspace-portal
```

原生验证只创建全新虚构实例，不读旧.env或凭据。完整回归需依次执行服务测试/构建、主浏览器、课程浏览器，不并行构建共享dist；先保护旧证据。不能以此脚本代替生产部署或A/C签收。
