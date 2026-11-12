# Notification coverage implementation plan

> 按 executing-plans 逐项实施；用户已经批准方案二，当前会话执行，不委派代理。

**Goal:** 保留旧通知协议，增加显式窗口覆盖契约、安全省略及有界并发。

**Architecture:** `coverage=window` 使用同一读取流程，正常项与可省略项都进行两轮本人证明，所有输出项最终复核仓库。每阶段固定 4 worker，失败收束，保留逐读取身份检查。

**Tech Stack:** TypeScript、Fastify、React、Node test、Playwright、Gitea 28.2.0。

## Task 1：失败测试和后端

Files: `server/notifications.test.ts`、`server/notifications.ts`、`shared/contracts.ts`。

1. 追加 coverage 完整/部分/全省略满页、严格旧协议、拒绝省略错误、线程归属/形状变化、最终撤权及并发/收束测试。
2. `node --import tsx --test server/notifications.test.ts`，保存预期新参数400的失败日志。
3. 增加 NotificationWindow 类型、严格参数解析、明确分类，保留原所有检查，不改 app 认证或已读 POST。
4. 同命令全绿；HTTP 验证响应不缓存、未知/重复 coverage400、旧精确形状。

## Task 2：前端与浏览器

Files: `src/Notifications.tsx`、`tests/browser/subscriptions-notifications.spec.ts`、受影响已读 fixtures。

1. 新测试：有条目不完整提示、无条目不完整且下一页、缺失/坏 coverage拒绝，刷新不保留标题。
2. 显式 opt-in，校验 coverage，增加无原因/无数量提示；保留旧写后只读核对。
3. 先备份 `docs/evidence`，运行受影响浏览器，记录首次失败和修复；不并行重建 dist。

## Task 3：同驱动测量与真实 OAuth

Files: `scripts/measure-notifications.ts`、`scripts/verify-notifications.ts`、`.runtime/b-completion/notification-coverage/`。

1. 旧8f0a504独立导出，只有源码/依赖 junction，不删除旧导出。新旧相同HTTP fixture、20条、50ms/200ms、5样本，记录 native 请求/峰值/p50/p95。请求数不要求下降，保留检查优先。
2. 新实例 `scripts/verify-collaboration.ts --notifications-portal` 验证既有8组并补新模式完整/脱敏/双角色与恢复。合成故障不冒称原生行为。
3. 验证通知全程没有 native 写入；实例只清理自己启动的进程，不改真实配置或旧服务。

## Task 4：完整回归与交接

1. `npm test`、`npm run build` → 完整 `npm run test:e2e` → `npm run test:campus`，严格顺序；新报告留独立路径，恢复旧证据并校验摘要。
2. 更新 `docs/backend-notifications.md`、新增本批 evidence、更新全B台账；区分作者验证/独立签收、本地提交/main。
3. 核对差异、秘密/产物、未提交文件、报告摘要，使用 per-command 已确认身份提交，不推送、不部署。

## 执行结论

四项均已完成作者验证：40通知专项/731全服务、TypeScript/Vite构建、205完整浏览器及最终26受影响复验、7课程全部通过；原生6组/真正OAuth10组通过。111份历史报告恢复一致，监听已关闭。完整HTTP合成矩阵保留原285GET，4worker降低串行等待，限制及首次失败见 `docs/evidence/2026-11-11-notification-coverage.md`。本地交付，不等于main或生产，也不等于全B结项。
