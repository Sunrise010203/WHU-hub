# Repository Archive Implementation Plan

**Goal:** 交付B R04可逆归档/恢复的最小两接口及真实证据，不新增删除/转移或扩大权限。

**Architecture:** 独立默认关闭路由，原生Gitea数据唯一来源；显式项目/旧状态确认，当前用户admin授权，单PATCH和独立读回，不确定结果不补偿。

**Tech Stack:** TypeScript, Fastify, node:test, isolated Gitea 28.2.0, browser OAuth/Playwright.

1. `scripts/verify-repository-archive.ts`及隔离驱动新增native门禁：只操作新夹具，验证owner/admin/read/write及archive后的写保护/恢复/保留。运行`npm run verify:collaboration -- --repository-archive-gate`，保留结果。
2. 新建`server/repository-archive.test.ts`，先运行获得失败；覆盖严格输入、状态/项目/权限/身份、审计前后失败、单PATCH未知结果。新增共享最小类型，`server/repository-archive.ts`实现不带额外抽象的最小服务。
3. `server/repository-archive-routes.ts`接入`server/app.ts`；默认flag验证、CSRF/Origin/维护/会话、正文预算、query和GET/HEAD正文拒绝，定向测试通过。
4. 专题验证器增加真实四scope浏览器OAuth、两身份、实际PATCH与注入丢回复、撤权和恢复；运行`--repository-archive-portal`。不把注入回复丢失说成TCP故障。
5. 新增契约、合成夹具、API和AB13/BC13交接；保留历史报告，更新R04准确范围。导出仅B选择性暂存快照，验收`npm test`、`npm run build`、`npm run test:e2e`、真实专题及默认关闭完整回归。
6. 检查源码指纹/仅B差异与其它工作保全；补最终证据，只提交B到b并正常push，核验远端commit一致。完成后一次汇报，不要求用户审批。

## 执行结果

步骤1–5完成，步骤6已完成选择性暂存/独立源码验收与指纹复核，提交推送以Git记录为准。仅B受测树 c1ad21f893a6ab5db8c999eba7c9b08cf3a3273d；195份源码/配置最终未变。后端451/451（本批14组）、构建、浏览器57/57通过；原生5/真实OAuth8组和默认关闭完整29组通过。实际失败与保留边界见[验证记录](../evidence/2026-11-07-b-repository-archive.md)。A/C签收仍待完成；不生产启用或宣称R04/B全量完成。
