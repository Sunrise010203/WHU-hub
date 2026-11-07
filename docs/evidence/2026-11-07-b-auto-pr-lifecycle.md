# B 自动审核生命周期：本轮交付与验证

日期：2026-11-07。范围为双模式分工书 B 后端的剩余生命周期，不是整个 GitHub 对标路线完成；A 界面与 C 独立安全/运行签收仍待完成。

## 实现

- 新增明确确认的 `POST /api/portal/v1/repos/:id/auto-pr/cycle`：已合并审核进入新周期，同一固定分支、新 PR、默认分支不变。已有草稿通过 SHA lease 更新，已删除的已合并草稿通过 expected-absent lease 创建；不重置、删除或覆盖旧历史。
- 新增明确确认的 `POST /api/portal/v1/repos/:id/auto-pr/recover`：首次孤立草稿仅创建 PR，不提交文件、不移动 ref；已有历史不走该入口。
- 修复真实 Gitea 行为差异：历史 `head.sha` 跟随复用分支，必须另核对固定的原生 PR ref；删除分支后的 `head.ref` 变成原生 PR ref，仅在原始固定分支标签完全一致时规范化；历史选择最大 PR 编号而不是更新时间。
- 本地反例证明把内容放在 merge commit 中会被普通 rebase 跳过。最终采用 main 树的双父桥接提交加单父内容提交，一次 lease push；真实 merge/squash/rebase 后核对完整树。`change.baseSha` 是用户确认的 main，不一定是内容提交的直接父节点。
- 推送/创建 PR 后无法确定结果时返回 503，不重试、不补偿、不删除分支。普通上传、追加及 reopen 的显式语义保持不变。

契约及 A/C 边界见 [双模式交接](../backend-dual-mode.md)、[AB12/BC12](../backend-ac-handoff.md) 与 [请求/响应夹具](../contracts/dual-mode.examples.json)。

## 受测版本与结果

从选择性暂存区导出独立目录验证，**没有夹带共享工作区未提交的 Agent/前端/ops 改动**。基线为 `2c0d51105754ad15f8a06600dfbbc9eb32706a43`；受测暂存树为 `3071cf21c96eed17a8b828559b46c6524912247e`。192 份源代码/配置 SHA-256 在验收后再次核对未变，最终提交只追加本记录及计划完成注记，受测源码不变。

| 检查 | 最终结果 | 范围 |
|---|---|---|
| `npm test` | 437/437，通过，无跳过 | 仅 B 提交快照的后端全套 |
| `npm run build` | 通过 | 同一快照，包含类型检查及生产构建 |
| `npm run test:e2e` | 57/57，通过 | 同一快照的浏览器回归；不代表新增生命周期 UI 已实现 |
| `verify:collaboration -- --auto-pr-lifecycle-portal` | 13 组通过 | 新隔离实例、真实普通协作者 OAuth、Git HTTP、PR |
| `verify:collaboration -- --auto-pr-append-portal` | 8 组通过 | 新隔离实例，既有追加回归 |
| `verify:collaboration -- --auto-pr-reopen-portal` | 6 组通过 | 新隔离实例，既有 reopen 回归 |
| `verify:collaboration -- --dual-mode-portal` | 5 组通过 | 新隔离实例，追加默认关闭的双模式基线 |
| `npm run verify:collaboration` | 29 顶层组通过 | 新隔离实例，`COMPLETE_INTEGRATION` |

每个真实切片独立运行，不能把它们相加说成一个原子测试场景。完整回归中的模型、OSV/CI 和验证器保留其明确 mock 边界，没有 Runner/真实项目执行。既有通知/组织等可选独立切片没有因此被宣称重新验收。共享工作区另外曾有 93 项浏览器回归通过，但不作为本次提交源码的 57 项验收计数。

机器可读的脱敏结果、检查项、源目录 Git 对象及本机日志位置见 [证据 JSON](backend-b-auto-pr-lifecycle-20261107.json)。运行目录仅留本地，不提交原生数据库、令牌或原始 OAuth 日志。

## 关键真实检查

- merge/squash/rebase 三类原生合并后新周期；验证桥接/内容父节点、main 并行新增文件、完整合并后文件树、仅新修改的 PR diff、旧评论/审核/固定原生 PR ref，以及随后仍追加同一新 PR。
- 现有分支和已删除分支分别并发竞争：一次成功、一次 409，不覆盖赢家，不重复创建 PR。
- 原生分支保护、外部未审核草稿提交、只读/撤权阻断；已删除但未合并的历史仍为 closed，普通上传和 cycle 都不重建。
- orphan 恢复仅一个原生 PR POST，ref 不变；重复确认拒绝。
- cycle/recover 的 PR 响应丢失是**测试传输层在真实原生 POST 已应用后丢弃回复**，不是实际 PR API TCP 断连；均为单次写入、503，无重试/回滚。
- Git 响应丢失是**真实代理在原生 receive-pack 已应用后关闭连接**：503 `WRITE_OUTCOME_UNKNOWN`，一次 push，保留提交，不继续建 PR或补偿。
- 推送前审计失败不写入；Git 写后审计失败报告未知；推送成功后、建 PR 前审计失败报告 `AUTO_PR_OUTCOME_UNKNOWN`，保留提交，只经明确原生核对继续。

## 保留边界

文本范围仍是 1–8 文件、每文件 48KiB、新内容合计 192KiB、请求体 1MiB、完整树少于 1000 项，不是任意二进制上传。原生 PR 元数据没有 SHA CAS；预读不是锁，不承诺跨 Git/PR 事务、多实例排他或发现所有原生竞态。

未合并已删除草稿、外部未审核草稿、缺少原生历史证明均停止，不能自动重置恢复。cycle 推送成功却没有新 PR 时需原生人工核对/创建，不盲目重试 cycle。课程可见性锁是门户约束，不能声称阻止原生管理员/topic 绕过。

没有改真实 `.env`、扩大产品 OAuth scope、部署或合入 main。三个原有写入开关仍默认关闭；A 负责界面及真实页面验收，C 负责独立签收、生产隔离、配额/LFS、秘密扫描和启用/回退。B 作者验证不替代 A/C 签收。
