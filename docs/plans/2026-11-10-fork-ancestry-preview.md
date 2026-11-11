# Fork Ancestry Preview Implementation Plan

> 使用 executing-plans 按任务执行用户已确认的新父图方案，当前工作区顺序实施，不创建子代理或新聊天。

**Goal:** 无跨库对象导入的受限只读 Fork 同步关系预览。

**Architecture:** 保持 Gitea 为权威。固定自身仓库 SHA 的父图读取，双授权、双分支前后复核；完整图证明或整体拒绝，不新增存储/执行器。

**Tech Stack:** TypeScript、Fastify、Node test、Gitea28.2、Playwright OAuth。

## Task 1：独立原生门禁

Files: `scripts/verify-fork-ancestry.ts`、`scripts/verify-collaboration.ts`。

1. 新虚构仓库/直接Fork，无PR、各端独有提交；验证 `/git/commits` 的完整父列表。
2. 仅在各自路径读取至根；前后外来提交/文件404，refs/PR不变；撤权后仍不可经上游读取。
3. Run `node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --fork-ancestry-gate`。原生 GO 才进入产品实现，旧NO_GO报告不改。

## Task 2：红灯与最小后端

Files: `server/fork-sync-preview.ts`、`server/fork-sync-preview-routes.ts`、`server/fork-sync-preview.test.ts`、`shared/fork-sync-preview.ts`、`shared/contracts.ts`、`server/app.ts`、`.env.example`。

1. 先测试四态、合并/多父、同树异史、无关/被重写历史、未知/循环父图、128提交/16父/8MiB/时间预算、输入/越权/变动/logout/无写入，运行专项确认红灯。
2. 严格输入、独立开关、双仓库授权和关系绑定；按设计遍历完整父图；最终复核，只有完整证明才返回四态。
3. Run `node --import tsx --test server/fork-sync-preview.test.ts` → 全绿；`npm test`、`npm run build`。

## Task 3：真实OAuth与交接

Files: `scripts/verify-fork-ancestry-portal.ts`、`scripts/verify-collaboration.ts`、`docs/backend-fork-sync-preview.md`、`docs/evidence/2026-11-10-fork-sync-preview.md`、全量台账。

1. 新实例双账号真正OAuth：四态、只读成员、上游owner缺Fork权限、显式授权、撤权、过期SHA与logout；父图预览只读流量、外来对象/文件仍404。
2. Run `... scripts/verify-collaboration.ts --fork-ancestry-portal`，证据独立标明native/OAuth范围。
3. 全服务/构建及现有浏览器和课程/Pages回归；检查 `git diff --check`，保留生成报告到runtime后只还原生成的历史报告/截图。
4. 更新台账与接口交接；检查点等待反馈。不将预览当同步写入或全B结项。

## 执行进展

- Task1完成：全新自身父读取原生4组通过，旧compare仍NO_GO。
- Task2完成：先模块缺失红灯，最终31专项、612全服务及构建通过；未新增存储/权限/同步写入口。
- Task3完成：真实OAuth6组、课程/Pages7通过。首轮浏览器受并行重建dist干扰，199/200；构建结束后完整串行复验200/200通过（4.3m）。失败日志/trace保留，未修改产品代码规避。
- 交接与验证范围：`docs/backend-fork-sync-preview.md`、`docs/evidence/2026-11-10-fork-sync-preview.md`；默认关闭，无合并/推送/部署，A/C签收未代办。
