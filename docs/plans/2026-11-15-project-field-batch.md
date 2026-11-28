# Projects字段批量事务 Implementation Plan

> 使用brainstorming→writing-plans→executing-plans；用户已明确持续开发不重复审批，不委派。基线1f3a63b；上一阶段unassigned原生探测3组得到新的约束但没有产品交付，不计数，累计仍81，长期全B目标active。

**Goal:** 同一原生Project的1..20个当前Issue/PR成员，显式一次提交各自字段patch，共享一个本地字段document revision CAS与一笔SQLite事务；任何非法成员/值/必填/公式/完整候选预算失败都不留下半批，所有已有实时读取/查询立即使用新值。

**Architecture:** 扩展既有ProjectCustomFields同文档mutate，不新增表/第二套关系或逐卡COMMIT。新WEB_PROJECTS_BULK_FIELDS_ENABLED默认false，依赖custom fields+完整membership；旧单卡API不变。独立POST /repos/:id/projects/:projectId/custom-fields/bulk-values，正文{revision,confirm:true,changes:[{number,values}]}。32KiB、1..20唯一规范正整数number、每卡1..20个UUID字段patch，原kind/id仅来自完整原生成员。响应{revision,cards:[{card:{id,number,kind},values,requiredMissing?}],atomic:'local-field-document',nonAtomic:true}按请求顺序；本地事务原子不等于原生关系/撤权分布式事务。

**Tech Stack:** Fastify/TypeScript、已有SQLite字段document、MetadataContext与projectView/reader、Node tests及真实四scope OAuth。

## 取舍与安全边界

- 逐张调用旧接口：拒绝，会产生半批成功及N次CAS，不能称批量原子。
- 同文档原子事务：采用，全部目标先由未筛完整Project证明；所有patch在同一事务中验证并整体投影/公式/必填/256KiB预算，失败ROLLBACK；成功revision只+1。不增加跨Project/跨仓事务或任意客户端id、query过滤。
- 原生批量成员/多动作自动化：本轮不替代，原生无CAS/危险边界仍缺。无自动初始化、默认填值、原生写或用户代码执行。
- 写后全目标当前身份/成员/单元/字段revision再读；任一失败409 PROJECT_FIELD_WRITE_UNCERTAIN，整批可能已提交，不返回私有部分值、不回滚、不自动重试。已提交但撤权/退出的客户端只可由当前获授权者只读核对；无持久幂等/跨域事务。

## Task1 红测试

新server/project-field-batch.test.ts及store专项：真实SQL两连接1CAS、最后一项无效/候选抛错/容量ROLLBACK、最大20项、单卡与schema争同revision、类型/清空/归档/公式只读/必填/缺失不自动补默认；HTTP严格正文、read/归档/closed单元/退出、整批先全成员授权、提交前成员变化、写后末段字段/身份/撤权/成员变化不泄露值。先确认缺路由/缺方法红，不将404假阳性当授权已通过。

## Task2 最小实现

shared/project-custom-fields.ts新增响应契约；server/project-field-batch.ts解析正文；server/project-custom-fields.ts提取现有单卡patch的同逻辑内部应用并新增batch方法，一次mutate；server/project-custom-field-routes.ts接独立action/flag复用现有全部guard、完整候选和写后reader，不改旧行为；.env.example记录默认false。

## Task3 真实链和串行回归

新增scripts/verify-project-field-batch-portal.ts及控制器flag，真实私仓完整22成员、非admin writer、Issue+PR批量、rev+1与后项无效整批保留、必填/公式/迭代/实时查询、20项边界、真实提交后撤权与新reader核对、CSRF/Origin/重启/flag-off旧单卡保留。fixture不SQL种业务值、不mock产品响应，无新scope/原生产品写。冻结源码后新专项/相关/全服务/全Projects列、tsc/build、工作台4、新OAuth及受影响旧fields/membership/required/formulas/saved/portfolio/planning串行；OAuth期间不重建dist。

## Task4 证据/交接

历史证据（当前3246+unassigned归档，以实际枚举为准）及browser原字节保全；保存初始失败和最终SHA、凭据模式、原始git index检查，仅关闭本批实例。契约/回执/台账/A-C准确说明1限定能力，全部门禁通过才81→82；非82完整包/F09/全B。

仅本地提交不push/main/部署/启用，学校SSO排除；不改真实.env/业务库/旧服务、无新外部资源/模型或用户项目执行。真实无列成员管理仍未完成，递归规划/资源日历/可靠依赖写/原生批量/事件自动化及其它F域保持缺口，非作者/生产/容量PENDING。
