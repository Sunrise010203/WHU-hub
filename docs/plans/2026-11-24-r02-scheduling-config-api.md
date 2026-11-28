# R02.4 持久排程配置当前授权接线

承接已批准资源排程计划3b，单代理串行执行，不另开方案审批。仅本地，不push/合main/部署/改A UI/Go；学校SSO排除。

**Goal:** 将已有不可变配置store接到真实当前授权worker与独立默认关闭HTTP，不把本批接口视为排程写回或全B验收。

**Architecture:** 客户端先知道UUID；anchor和旧、新全部targets使用可靠membership上下文冻结出生身份与Projects写权限。完整原生预览的所有异步核对结束后，保留同步字段证明并事务CAS保存。审计之后再次完整预览和当前权限/版本核对；已提交后的任何失败明确UNCERTAIN，无自动重试。配置为共享场景，读取者必须当前可读全部目标，不提供个人可见性或全局资源预订。

**Tech Stack:** TypeScript/Fastify/node:test/SQLite，无新增依赖。

1. 新`server/project-scheduling-config-path.ts`与测试：显式绝对专用私有路径，拒绝static/junction/symlink/hardlink/其它DB及sidecar别名；启用时开库前检查，每请求同步复核文件身份。
2. 新`server/project-scheduling-config-worker.ts`、`server/project-scheduling-config-routes.ts`与HTTP测试；`server/app.ts`仅注册。`GET .../scheduling-configs/:configId`、`POST`同路径`/create|update|archive|restore|preview`；32KiB严格原始UTF8/JSON键、Origin/CSRF、query/GET-body拒绝。写需WEB_WRITE、actorId+confirm，update/archive/restore/preview明确revision。GET不要求任务图仍匹配，以便修复陈旧定义。
3. 仅在`project-recursive-planning.ts`及`project-resource-scheduling-preview.ts`增加可选完成钩子：异步权限核对先于全目标同步字段证明；最后同步回调内保存，不新开异步空窗。旧响应不改。所有旧、新目标需三单元read，写必须可靠Projects writer而非Code push；归档/关闭目标只读，不默默换绑。
4. 先保留可编译行为RED；覆盖默认关闭、路径保护、双确认、原scope、旧/新目标writer、出生身份、权限/字段/配置CAS变化、已提交后失败UNCERTAIN、陈旧GET、重启、256KiB完整响应预算、零native/日期写入。再专项/全服务/类型/build、真实原四scope双身份OAuth、native重启和旧入口回归。
5. 新基线87旧索引/全部旧制品、37patch/native及旧源逐hash；新证据目录冻结和本地提交。无生产容量/原子授权/未观察ABA承诺；12 VERIFIED / 1 IN_PROGRESS / 32 TODO保持，不提前签全R02.4或B。
