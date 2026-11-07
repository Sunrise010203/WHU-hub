# B：明确确认后重新打开自动 PR

日期：2026-11-07。用户已确认设计后实施。仅修改 B 的服务端、共享契约、验证脚本及交接文档；不修改前端、部署或生产 .env，不提交/推送 Git 变更，保留已有其它工作。

## 本轮交付

- `POST /api/portal/v1/repos/:id/auto-pr/reopen`：严格五项 `{number,baseBranch,baseSha,draftSha,confirm:true}`，8KiB、无 query，200返回原有 `AutoPrState`。
- 只处理当前用户固定自动分支上的同仓库 closed、未合并 PR；列表/detail、原生分支 SHA、身份/默认分支/写权限在发送前后核验。
- 唯一原生写入为原 PR 的一次 `{state:'open'}` PATCH，不移动 Git ref、不上传文件、不创建 PR，不改变评论/审核。普通上传仍拒绝 closed，不会暗中触发恢复。
- 单独重新打开不依赖 Git CLI 或追加开关；沿用已存在的 WEB_WRITE_ENABLED/AUTO_PR_ENABLED、OAuth 会话、CSRF、Origin、维护和权限边界。
- PATCH 开始后的异常统一503 `AUTO_PR_REOPEN_OUTCOME_UNKNOWN`，不重试、不重新关闭/回滚、不补偿远端；审计只记元数据。成功后上传需要重新核对并单独触发。

## 实际验证

| 检查 | 当前结果 / 证据 |
| --- | --- |
| 新增服务/路由测试 | **10项通过**，另有夹具契约检查通过；覆盖严格确认、授权、SHA/身份/状态变化、归档/空仓库/禁用PR、超过列表预算、响应丢失、前后审计和未知结果。 |
| 相关服务端回归 | 首轮**46项通过**（后续又增加2项 reopen 及夹具断言）；含已有创建、上传、Git lease 和运行时边界。 |
| `npm test` | **573/573通过**；`.runtime/b-auto-pr-reopen-tests.log`。总数包含其它并行开发的测试，不全部归因于本功能。 |
| `npm run build` | **通过**；`.runtime/b-auto-pr-reopen-build.log`。 |
| 首轮真实 OAuth reopen | **6组通过**；`.runtime/phase2-isolated-1794034178697/auto-pr-reopen-report.json`，scope=`AUTO_PR_REOPEN_PORTAL_ONLY`。 |
| 最终 reopen（增加关闭期间 main 推进的检查） | **6组通过**；`.runtime/phase2-isolated-1794034349356/auto-pr-reopen-report.json`，scope=`AUTO_PR_REOPEN_PORTAL_ONLY`。旧 main SHA 被409拒绝，明确核对最新 main SHA 后恢复及后续追加均通过。 |
| 既有追加 / 默认关闭切片 | **分别8组、5项真实检查通过**；`.runtime/phase2-isolated-1794034453361/auto-pr-append-report.json`（AUTO_PR_APPEND_PORTAL_ONLY）、`.runtime/phase2-isolated-1794034596166/dual-mode-report.json`（DUAL_MODE_PORTAL_ONLY）。日志 `.runtime/b-reopen-append-regression.log`、`.runtime/b-reopen-dual-mode-regression.log`。 |
| 浏览器回归 | **93/93通过（2.6m）**；日志 `.runtime/b-auto-pr-reopen-browser.log`，独立 `.runtime/b-reopen-browser` 输出与截图，不覆盖已有截图/JSON证据。 |
| `git diff --check` | 通过；已有文件 LF/CRLF 提示不是空白错误。 |

真实 OAuth 检查使用普通非管理员协作者创建并关闭自己的自动 PR，验证明确重新打开前的编号/双 SHA/确认校验、同编号/同草稿/main不动、原评论和审核记录保留、重复确认409、随后单独调用精确父提交的 lease 追加、只读403/撤权404、拒绝选择他人PR、草稿分支删除后拒绝重建、真实已合并PR拒绝恢复。删除分支和合并只属于专门构造负例的隔离夹具，不属于 reopen 的生产写入。

## 响应丢失证据的准确范围

隔离门户的测试 fetch 包装器观察到指定原生 PATCH 成功返回后，消费并丢弃该回复、抛出传输错误。**原生 Gitea 确已应用 state=open；回复丢失是测试层注入，不是实际 TCP 断连实验。** 门户返回503，原审核仍open，分支和评论/审核记录保留，观察到本次只有一次原生 PATCH；随后重复确认409，不再发送 PATCH。报告中2次 PATCH对应正常恢复一次和故障恢复一次，不是一次请求发生重试。OAuth仅在测试内存中观察，不输出/落盘令牌。

## 不承诺的事项

- 原生 PR PATCH 没有 expected-SHA CAS；预检/读回不是锁，不能保证发现所有原生客户端并发或状态往返变化。两个同时明确确认不承诺只有一个元数据 PATCH，但不会生成新PR/提交。Git文件追加仍使用上一轮真正的原生 lease。
- 已合并后的新周期、孤立/删除分支恢复、自动重新打开、UI、生产启用及 C 的隔离/扫描/配额不在本轮。
- 上一轮549服务端/93浏览器/29组全量协作结果见旧追加证据；本轮的真实切片有自己的 scope，不称为新的 COMPLETE_INTEGRATION。

完整接口见 `docs/backend-dual-mode.md` 和 `docs/API.md`；A 夹具在 `docs/contracts/dual-mode.examples.json`；设计/计划分别为 `docs/superpowers/specs/2026-11-07-b-auto-pr-reopen-design.md`、`docs/plans/2026-11-07-b-auto-pr-reopen.md`。
