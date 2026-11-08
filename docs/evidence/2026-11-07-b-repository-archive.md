# B R04：归档/取消归档交付与验证

验证日期：2026-11-07；交付收尾：2026-11-08。用户要求自主继续、不审批方案、完成后一次报告；本批按B路线R04仅完成可逆归档/取消归档，不是删除/备份恢复、F02或B全量完成。

## 交付

- 新增 GET/POST /api/portal/v1/repos/:id/archive：最小当前状态、项目身份及旧状态明确确认、当前admin/read授权、单次原生archived-only PATCH、独立读回及元数据审计。
- WEB_REPOSITORY_ARCHIVE_ENABLED默认false；无新增产品OAuth scope或真实.env/ops/前端修改，无生产启用、部署或合入main。
- 原生元数据无expected-state CAS，不将预检/读回当锁。PATCH后不确定均503，不重试/反向PATCH/删除。
- 真实发现Gitea28.2.0归档PR详情404；Issue alias仍open，取消归档后原PR及branch refs保留。不能把404解释为删除或补建PR。

[契约及恢复规则](../backend-repository-archive.md) · [合成示例](../contracts/repository-archive.examples.json) · [AB13/BC13待签收](../backend-ac-handoff.md)。

## 最终仅B提交快照

基线 5a27aa386a6436a8ee1910b31d0fdcde8c3b7ecb；受测暂存树 c1ad21f893a6ab5db8c999eba7c9b08cf3a3273d。选择性暂存后导出到独立本地目录，排除共享工作区仍在变化的Agent/前端/ops；195份源码/配置（含合成契约）验收后哈希未变。最终仅补本记录、机器证据和计划完成注记，源码与受测树保持一致。不是整个共享工作区冻结或最新Agent专题验收。

| 验证 | 最终结果 |
|---|---|
| npm test | 451/451通过，0失败/跳过，含新增14个归档专项组 |
| npm run build | TypeScript检查及生产构建通过 |
| Playwright既有浏览器回归 | 57/57通过；不是新增归档界面验收 |
| --repository-archive-portal | 全新隔离实例，原生5组、真实四scope浏览器OAuth8组通过 |
| npm run verify:collaboration | 另一个全新隔离实例，COMPLETE_INTEGRATION的29顶层组通过，归档开关未设置/默认关闭 |

专题5/8组是独立切片内部计数，不叠加到完整29组。完整回归仍明确mock模型、验证器及OSV/CI，没有Runner/真实项目执行；不能说所有可选专题均被重跑。原生只读检查覆盖本轮contents/Issue路径，非所有Git/SSH/LFS/后台作业认证。

## 实际门禁与失败记录

普通非站点管理员owner以及独立admin协作者可操作；read/write角色403、撤权404，不借管理员身份代写。真实原生归档保留私有/课程topic和refs，拒绝owner/write的contents和Issue创建，恢复后普通协作者写入成功。门户仅六次有效PATCH：正常归档/协作者恢复、丢回复归档/明确恢复、写后降权归档/明确恢复；非法/重复请求及开关关闭/维护均不增加次数。

响应丢失是测试层在真实native PATCH成功应用后丢弃回复，不是TCP断连。503后GET能见实际状态，未自动补偿；真实写后admin降权也返回未知，保留已应用状态，后续read403/撤权404。

保留首次缺模块RED、错误demo登录夹具、TS7022类型检查失败及两次原生门禁失败日志。前两次门禁错误地预设归档PR详情可读；更正为实测严格404，并要求Issue alias和恢复后同一PR/refs证明保留，不修改产品权限或取消保留断言。所有最终测试在修正后的仅B源码上重跑。

## 外部边界

A的admin确认/恢复控件与真实页面验收、C的独立版本/无CAS/所有写通道/后台作业/审计保留/备份及生产启用复核仍待签收。取消归档可能恢复既有原生写通道，关闭门户开关不会取消已有归档。没有扩大scope、执行删除/转移或以本批代签A/C。R04导入/模板/转移/删除/数据恢复等仍由B后续负责。

[脱敏机器证据及本地日志位置](backend-b-repository-archive-20261107.json)。运行目录/原生数据库/凭据不提交；共享Agent并行改动保留，未混入本批提交。
