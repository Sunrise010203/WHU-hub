# B：同 PR Git lease 安全追加验证

日期：2026-11-07。范围为 B 的后端、共享契约、夹具和联调；不代表 A/C 完成或生产启用。当前 Git 为 `2.53.0.windows.1`、隔离 Gitea `28.2.0`；用户 OAuth 来自真实浏览器授权，只在测试进程内存中观察，不以 PAT/管理员令牌代替写入证据。

## 实现

- 新增默认关闭的 `AUTO_PR_APPEND_ENABLED` 与可选绝对路径 `AUTO_PR_GIT_PATH`，由路由传入追加服务；已有客户端/默认开关行为不变。
- 原生 v2 filter 预检、临时 bare/shallow/blobless Git、无 checkout 的 index/tree/commit plumbing；单父节点精确绑定 draftSha、一次 explicit lease 快进推送。
- 同一个 open PR/固定分支，不生成重复 PR/后缀分支；推送前后复核账号、项目、权限、默认分支、草稿及 PR。
- `appendSupported` 为按权限/项目/运行时求值的 boolean；成功返回的 change.baseSha 为前一个草稿 SHA。追加后的未知结果统一503，不重试/回滚/删除远端。
- 子进程仅最小环境及源站限定的 Bearer header，禁用全局配置/继承代理/trace/hooks/filters/签名/凭证助手；命令30秒、Git会话60秒、输出2MiB上限及限定临时目录清理。
- HTTP/1.1 + Connection: close 防止 libcurl 在复用连接丢失响应时透明重放 receive-pack POST。

## 已验证

| 检查 | 结果 / 证据 |
| --- | --- |
| `npm test` | **549/549 通过**；`.runtime/b-auto-pr-tests.log`。包含当前工作区其它并行开发的测试，不全部归因于 B。 |
| `npm run build` | **通过**；`.runtime/b-auto-pr-build.log`。 |
| 浏览器回归 | **93/93 通过（2.9m）**；使用 `--reporter=line --output=.runtime/b-append-browser/results` 和独立 `UI_EVIDENCE_DIR`，未覆盖原有截图；日志 `.runtime/b-auto-pr-browser.log`。 |
| 原生 OAuth / lease 门禁 | **GO，6项检查通过，filterAdvertised=true**；`.runtime/phase2-isolated-1794027318782/git-lease-capabilities.json`。门禁本身不是产品验收。 |
| 门户真实追加切片（无断连注入） | **7项检查通过**；`.runtime/phase2-isolated-1794027997080/auto-pr-append-report.json`，scope=`AUTO_PR_APPEND_PORTAL_ONLY`。 |
| 含真实 receive-pack 响应丢失的最终追加切片 | **8项检查全部通过**；`.runtime/phase2-isolated-1794028587533/auto-pr-append-report.json`，scope=`AUTO_PR_APPEND_PORTAL_ONLY`。原生应用后丢失回复，仅一次 ref 更新请求，门户503且提交保留。 |
| 默认关闭追加的完整协作回归 | **29组完整隔离协作检查全部通过**；`.runtime/phase2-isolated-1794028741458/report.json`，scope=`COMPLETE_INTEGRATION`。包含默认关闭追加的双模式5项真实检查；完整日志 `.runtime/b-auto-pr-full-collaboration.log`。 |
| `git diff --check` | 通过（既有文件的 LF/CRLF 提示不是空白错误）。 |

真实追加检查覆盖：首次固定分支/PR，中文路径 create/update/delete，可执行位/BOM保留，唯一父节点/默认分支不变，无变化/旧 main SHA/旧草稿 SHA，两个不同文件并发一个成功一个409，原生 API 外部推进，推送前/后审计失败，推送前/后 PR 关闭，普通 OAuth 协作者同 PR 追加、原生保护拒绝、推送前权限降级、只读403和撤权404。

## 真实测试发现及修复

1. Git 对“远端已等于本提交”的 no-op 可能成功而不体现旧 lease。门禁改用真正不同的失败候选；生产解析把 up-to-date 视为过期草稿，不伪报一次新追加。
2. 并发双方都通过预检后，失败方可能在原生 receive-pack ref 锁上被明确拒绝，而不是客户端提前报 stale info。两者均409，不覆盖赢家；测试允许 `GIT_WRITE_REJECTED`，不将它误判为网络未知。
3. 真实 receive-pack 响应丢失实验发现 Git/libcurl 在复用连接上会重放同一 POST（观察到两份相同802字节请求）；不能仅凭代码中只有一个 `git push` 就声称没有网络重放。独立本地 HTTP 回归复现两次请求，增加 HTTP/1.1/Connection: close 后只出现一次请求；该测试已加入 `server/git-process.test.ts`，真实 Gitea 断连切片重跑通过（最终8项报告），原生已应用的提交保留、仅一次写请求、门户返回503。
4. 一次原生切片在原有 merge 基线遇到上游超时502，尚未进入追加验证。最终追加专用模式不再运行无关的 merge/squash/rebase 基线；完整模式保持原有流程。失败的隔离目录保留，不混入通过证据。

## 边界

- PR 关闭与 Git ref 更新没有跨系统事务；推送后审核变化返回 `WRITE_OUTCOME_UNKNOWN`，提交可能已应用。
- 孤立/关闭/合并后自动重启/恢复不在本轮；仍409 `AUTO_PR_RECOVERY_REQUIRED`，需用户原生核对。
- 本次不做 UI、部署、生产 .env、容器隔离、LFS/网络磁盘配额或秘密扫描。课程可见性锁仍是门户策略，原生管理员/topic写权限持有人不受不可撤销保证。
- 未提交、推送或部署 Git 变更；保留工作区已有其它改动。

接口和 C 运行时要求见 `docs/backend-dual-mode.md`；A 的默认关闭/开启成功/冲突夹具见 `docs/contracts/dual-mode.examples.json`。
