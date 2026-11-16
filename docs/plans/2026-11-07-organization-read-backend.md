# Organization Read Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 实施用户已批准的本人组织/团队两条只读清单；独立虚构provisioner只准备全新隔离夹具，不进入产品身份或OAuth。

**Architecture:** Gitea为唯一组织/成员来源，固定本人分页入口，同页重读和最终身份/会话复核；任一变化或畸形整页拒绝。原生不能证明本人集合/隐藏团队/撤权则NO_GO，保留失败，不先实现产品接口。

**Tech Stack:** TypeScript、Fastify、node:test、Gitea28.2.0、实际OAuth与Playwright。

## 约束

- 不读改实际.env、旧凭据/数据库/生产；保留共享未提交改动，不提交/推送、reset/stash/clean，不创建子代理或其它聊天。
- 产品仍精确四scope，通知明确开启时精确五scope；仅本次全新虚构独立账号的fixture provisioner使用write:organization替换read:organization，不含all/admin、不进证据。
- 固定limit20、page1–10000，未知/重复query、GET/HEAD正文/Transfer-Encoding拒绝，Content-Length:0允许；private/no-store，不返回URL、人员名单、邮箱、权限或总数，无跨页快照承诺。

## Task 1：快照、基线与原生门禁（COMPLETED）

Files: `scripts/verify-organization-capabilities.ts`、`scripts/verify-collaboration.ts`。

1. 保存本批选定源码/文档和旧JSON/PNG指纹与副本，服务基线用`node node_modules/tsx/dist/cli.mjs --test server/*.test.ts`，日志到新外部目录。
2. 独立`--organizations-gate`只在全新实例创建单独provisioner账号及获批scope；默认完整回归不生成此身份。创建21个私有组织、两个不同成员私有团队和21团队分页夹具，保留精确ID集合。
3. 实际四scope/五scope OAuth分别验证本人组织/团队、非成员不可见、owner与普通成员集合、隐藏私有团队、分页20/1/0；产品read身份写入应拒绝。
4. 仅provisioner撤销成员/团队资格、改团队名称和删除新夹具对象，再验证本人列表/详情当前语义。使用规范固定路径，不跟随响应URL、不读取全库。
5. `node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --organizations-gate`，关键门禁失败记录NO_GO并停止产品实现。

## Task 2：两条默认关闭的读取接口（COMPLETED）

Files: 新`server/organizations.ts`、`server/organization-routes.ts`、`server/organizations.test.ts`；局部`server/app.ts`、`shared/contracts.ts`、`.env.example`。

1. 先写失败测试：开关/登录/demo、原四/五scope兼容、严格输入与HTTP正文、最小投影、畸形/重复/超限/UTF-8/上游失败、两次读取变更、身份/会话退出/撤权、零写入及零任意URL请求。
2. 运行专项保存RED，再最小实现GET `/api/portal/v1/orgs`与`/teams`；类型仅组织id/login/name和团队id/orgId/name。名称允许空组织显示名但须严格有效Unicode/控制字符/有界字节；团队名称非空。
3. 两次本人固定分页读取投影与ID集合一致才能返回；团队所属组织最小标识也参与稳定性核验，不根据团队/组织列表推导任何仓库权限。native403/404不作空态，未知坏项整页拒绝。
4. 开关`WEB_ORGANIZATION_READ_ENABLED=false`默认关闭，服务端当前身份与会话最终复核，零原生写入、不新建数据库/缓存。
5. 专项从RED到GREEN；全服务、辅助、类型与独立构建通过。

## Task 3：真实门户、兼容回归和交付（COMPLETED：限本切片作者交付，A/C、UI及生产签收仍待完成）

Files: `scripts/verify-organizations.ts`、新交付MD/合成JSON/证据，局部API、B台账/路线和A/C清单。

1. `--organizations-portal`在全新实例以真实四scope及通知五scope分别验证两接口、分页、隐私、真实HTTP输入拒绝、撤权与退出、开关关闭；不把原生门禁计数当门户验收。
2. 保存选定源码/配置完整快照；普通原四scope28组和1006文件Diff不缩减；通知独立6/8及共享demo/mock浏览器另行记录，不把mock当组织UI验收。共享源码变化单列，不伪称全工作区冻结。
3. 保全所有旧JSON和PNG，保存失败/成功日志并新增证据，不覆盖旧报告。JSON解析、MD链接、`git diff --check`通过。
4. 更新AB11/BC11：A只读清单/分页/空/失败/撤权与私有缓存；C非作者复核本人集合、隐藏团队/owner语义、provisioner隔离与运行预算；不代签或启用生产。

本切片完成不代表邀请/角色/继承管理或F14/B全量完成。用户已要求连续批量执行，按已批准范围继续，不重复索取同一批准；原生NO_GO须真实报告，不擅自替换契约。

## 执行记录

- 新外部目录`E:/WHU-hub/review-20261107-b-organizations-55b3c11a`保存287份初始选定源/文档，34份旧contract/evidence JSON及298张历史PNG指纹；不覆盖前批报告。
- 基线服务469/469；原生门禁6组在`.runtime/phase2-isolated-1794006588298`通过，之后才实现产品模块。初始RED为新模块尚不存在，非25项全部失败；最小实现后专项25/25。
- 实际门户实例`.runtime/phase2-isolated-1794006924325`原生6组、产品OAuth9组通过；两个产品接口零原生组织写入。fixture provisioner为独立虚构账号，不与三位OAuth读取者混用。普通四scope/通知五scope/关闭恢复四scope及原仓库读取兼容通过。
- 本夹具移除唯一团队会同时移除组织资格，owner本人团队只列Owners；这些是实际观察，不推导其它继承或管理权限。隐藏团队非成员详情403，组织撤权详情404；没有修改断言消红或使用管理员产品身份。
- 当前全服务497/497（469＋本批25＋共享任务新增3，后者不记B实现），辅助33/33、类型/独立构建通过。完整28组启动前保存169份选定源/配置及对应副本；共享界面mock和最终真实回归结果待证据记录。
- 完整原四scope28顶层组在全新实例`.runtime/phase2-isolated-1794007009019`通过，保留1006文件Diff，不生成组织provisioner。随后独立通知实例`.runtime/phase2-isolated-1794008066108`原生6/真实门户8组通过；通知和组织子组均不叠加进28。
- 初次/最终共享demo/mock浏览器各77/77，最终服务497/497、类型/独立构建通过。完整169份选定源码及扩展181份含浏览器/构建配置的补充集合均未变化；扩展集合在最终服务/构建/浏览器前记录，不追溯声称覆盖最初浏览器版本。34份旧JSON、298张历史PNG保全。
- 已生成[本批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-organizations-20261107.json)和[交付契约](../backend-organizations.md)，AB11/BC11待A/C非作者与UI签收。默认关闭，无生产/实际.env变更、提交/推送或真实执行；F14/B全量仍未完成。
