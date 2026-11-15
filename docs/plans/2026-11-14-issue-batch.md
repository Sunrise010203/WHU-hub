# 同仓普通Issue批量编辑实施计划

**Goal:** 在F08补齐明确选中普通Issue的批量关闭/重开、普通标签增删、负责人增删和里程碑设置/清除后端，不把全B目标改成只读兼容任务。

**Architecture:** Gitea仍是唯一事实源；独立默认false开关、原四scope、当前非归档write和Issue单元。POST preview/apply，1..20个不同正整数number，用户给定顺序、一个明确change；完整双轮选择/候选观察和actor/token/exact grant绑定revision。apply确认nonAtomic，逐项单次原生调用，无变化跳过；每项前后和最后完整选择复核。任何已派发后异常统一未知503并停派，不重试/续跑/回滚/补偿，不返回已撤权私有快照。不是事务、CAS、持久幂等或后台作业。

**Tech Stack:** TypeScript/Fastify、Node test、Gitea28.2.0、真实四scope OAuth/Playwright。

用户已要求自主开发、不重复审批，使用brainstorming/writing-plans/executing-plans自行核对实现；不委派代理。基线87ac8e8，2246历史证据先保全；仅本地提交，不push/合main/部署，不改A/C前端、真实.env/业务库/旧服务，不启模型/项目执行或新scope。

## 1 原生门禁
- 新一次性三Issue夹具、write成员，实际核对state PATCH201、label POST200/DELETE204、assignee POST201/DELETE200、milestone PATCH201（含closed/null）。每次检查原字段/其它绑定及未选择Issue/refs保留。
- 明确错误If-Match仍生效、无跨请求CAS，原生read/归档/单元行为与实际撤权单列，不当产品权限证明。

## 2 先红后实现
- 新shared/issue-batch.ts、server/issue-batch.ts、server/issue-batch.test.ts；在issue-metadata-routes.ts局部注册独立开关的两条POST，旧模块不开启。
- 输入严格，20条/逐Issue正文64KiB/原生回包1MiB/门户快照256KiB，超限整请求失败。只普通Issue，title/body/author/ref/lock/其它标签/负责人/里程碑必须保留；不替换整个绑定集合。绑定目标来自当前仓库固定路径/完整原生可分派清单，删除负责人可处理已不再可分派但仍绑定的ID/login。
- 测试所有change、零变化/混合跳过、拒PR/跨库来源/重复和未知输入、普通write/单元/归档、两轮改变/最终身份分离、派发后503/停派/前缀保留/最终变化/审计失败。

## 3 真链与冻结
- 新verify-issue-batch-gate.ts/portal.ts和dispatcher，只新fixture写。真实OAuth完成所有change、普通read拒绝、旧模块仍关闭、源并发409及真实首个成功后撤权未知503；owner只读核对已应用前缀/未派发后缀，绝不恢复重放未知批次。
- 冻结源码，本轮专项/全量1447+新测试、类型/构建、真实native/OAuth及旧metadata/工作台回归。CPU重全量结束再启动原生建仓；活句柄超时继续等原句柄，不重启。
- 原始失败证据保留，2246历史SHA恢复；新archive -text/SHA256SUMS、Git index原字节、链接/凭据模式扫描，关闭自己进程。
- 契约/台账/当前F08矩阵与A/C交接更新；整批归并为1限定业务，非六项计数、非完整批量/高级Issue或F08/全B完成。
