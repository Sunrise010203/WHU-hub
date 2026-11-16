# 有限 Issue 模板与选择器配置生命周期验收（2026-11-16）

冻结源码 **`7269bbea45a1ecdab9bf1889af57aae134e23ead`**；[契约](../backend-issue-template-management.md)、[计划](../plans/2026-11-16-issue-template-management.md)。本批计 **1 个集成限定能力，93→94 子项**，不按 Markdown/form/config、CRUD 操作、端点或测试拆计；不是完整 F08、94 个完整包或全 B。学校 SSO 排除，长期全 B 目标 active。

仅本地提交；没有 push/main/部署/生产启用、真实配置或业务库操作。既有生产 feature 批准清单不扩张，非作者及生产签收不自签。

## 最终冻结验证

| 检查 | 原始结果 |
|---|---|
| 新专项 | [unit-frozen.log](issue-template-management-20261116/unit-frozen.log)：21 通过，含多组内部边界循环 |
| 相关回归 | [related-final.log](issue-template-management-20261116/related-final.log)：369 通过，包含模板/源/config/form/CRLF、Git、auto-PR、app 与运行策略 |
| 全服务 | [full-services.log](issue-template-management-20261116/full-services.log)：3026 通过 |
| 类型与构建 | [types-final.log](issue-template-management-20261116/types-final.log)、[build-final.log](issue-template-management-20261116/build-final.log)：通过，保留构建警告 |
| 旧工作台 | [workbench.log](issue-template-management-20261116/workbench.log)：4 通过；无新模板管理 UI |
| Git 前提 | [lease-final](issue-template-management-20261116/lease-final-git-lease-capabilities.json)：真实 OAuth/GitHTTP 6 检查，filter advertised，GO；这是底层前提，不单独计业务 |
| 新真实管理 | [management-final](issue-template-management-20261116/management-final-issue-template-management-portal.json)：10 组、无 mock 响应/预填业务行 |
| 来源兼容 | [native-final](issue-template-management-20261116/native-final-issue-template-sources-native.json) 5 组、[oauth-final](issue-template-management-20261116/oauth-final-issue-template-sources-portal.json) 5 组 |
| 旧模板/配置/CRLF | [templates](issue-template-management-20261116/legacy-templates-issue-templates-portal.json) 4 组、[config](issue-template-management-20261116/legacy-config-issue-template-config-portal.json) 6 组、[CRLF](issue-template-management-20261116/legacy-crlf-template-metadata-portal.json) 11 组 |
| 旧 auto-PR | [append](issue-template-management-20261116/legacy-append-auto-pr-append-report.json)：独立旧策略的真实 GitHTTP/OAuth 回归，不因模板发布扩大 auto-PR 权限 |

八条最终链的冻结期间源码与旧证据检查见[全回归日志](issue-template-management-20261116/regression.log)；逐实例报告、开发/失败时点与清理见[runs](issue-template-management-20261116/runs.json)。只使用最终修正版结果作为验收，不复用早期绿灯。

## 真实产品写入与权限验收

新管理链的 owner、nonadmin writer、read 三角色均走真实原四 scope OAuth。产品原生 REST 请求 **17536 次，全为 GET**；真正发布由当前 writer 的产品 Git worker 完成。该数是整个多轮验收总量，不是单请求预算或生产容量承诺。

- 预览无 ref 变化，read 无预览/提交资格，跨 actor 的源 revision 被拒绝。
- Markdown 创建、CRLF 编辑、删除；包含五种字段的 form 创建、编辑、删除，写后原生派生结果相符。
- 配置创建、编辑、影子源编辑、删除首选后的 fallback、最终默认值恢复；不把改影子源称为有效配置改变。
- 八个大小写敏感目录同时创建并反序删除，不覆盖兄弟路径。独立 owner Git **仅构造 100755 mode fixture**，随后仍由 nonadmin 产品 worker 更新和删除，核对 mode 保留；不把 fixture 写计作产品写。
- 原生默认分支保护拒绝且 ref 不变；不支持候选写前拒绝；两个不同目标的同旧 head 提交恰好 `[200,409]`，只有一个正常 child，stale replay 不重复。
- 末轮原生 catalog200 后实际将 writer 降为 read，提交 403、无 push。归档和关闭 Issue 单元均拒绝预览。
- 一次 Git 成功后读到新 head 即实际撤权，产品返回 `503 TEMPLATE_MANAGEMENT_UNCERTAIN`；仍有权限的 owner 独立确认源字节和一次单父 child 已应用。没有重试、回滚或补偿提交。
- query/CSRF/logout/no-store 与 README、其它 refs、普通 Issue 内容及 PR 双端身份/ref/SHA 保全；删除后的旧 commit 仍可读取。

常规顺序成功 **31 次**，另有并发赢家 **1 次**、实际应用但未知 **1 次**；因此 32 条 completed、1 条 uncertain 审计。原始 started 为 35（包括已进入终检后被保护/并发拒绝的尝试），不是 35 次成功写。隔离安全库仅作 readOnly 审计核验，不预填业务行或绕过产品资格；每条 detail 只有 `baseSha/commitSha/changeDigest` 三个 hash，不归档 SQLite。

## 保留的失败、修复与开发结果

- [candidate-red](issue-template-management-20261116/candidate-red.log)、[management-red](issue-template-management-20261116/management-red.log)：新模块/路由未实现。
- 首轮真实 OAuth：[失败日志](issue-template-management-20261116/oauth-initial.log)、[部分报告](issue-template-management-20261116/oauth-initial-issue-template-management-portal.json)。Markdown 已成功，form 创建实际应用后返回 503；候选错误预期 Markdown 提示字段默认进入 Issue 正文，写后核验正确拒绝，没有放宽核验或回滚。
- 仅在确认首轮 terminal 后重启**同一个自建隔离实例**作只读诊断：[diagnostic](issue-template-management-20261116/native-form-diagnostic.json)、[脚本](issue-template-management-20261116/diagnose-form.mjs)。诊断另发 fixture owner PAT 只用于读取，不作为产品 OAuth 验收，也未将其传入产品 worker。原生证明 Markdown 字段缺省只在 form 可见，其它字段缺省 form/content；[visibility RED](issue-template-management-20261116/markdown-visibility-red.log) 后修正候选默认。
- 第二轮真实 OAuth：[日志](issue-template-management-20261116/oauth-corrected.log)、[部分报告](issue-template-management-20261116/oauth-corrected-issue-template-management-portal.json)。核心生命周期/保护/并发/实际降权与未知已过，但末尾 harness 错将 logout 后旧 CSRF 的 403 预期为 401。修 harness，先验旧 CSRF403、取匿名新 CSRF 后再验未登录401；产品守卫未放宽。
- 类型、HTTP fixture token、回调误插位置的开发失败及修复均保留在 `types-*`、`unit-*`、`related-development.log`。service fake writer 只作确定性单测，不冒称真实 Git 交付。
- [attempted-sha-red](issue-template-management-20261116/attempted-sha-red.log) 复现：Git 回执未知时审计错误记录旧 head 为 attempted commit。`7269bbe` 在 beforePush 记住实际候选 child SHA，[green](issue-template-management-20261116/attempted-sha-green.log) 后重新冻结。`pre-audit-*` 为修复前的开发结果，fingerprint 在改变测试后正确中止，不充当最终验收。
- [原构建脚本说明](issue-template-management-20261116/orchestrator-initial.log)：Vite 已产出，但 stderr 的耗时警告触发 PowerShell Stop，导致 wrapper 提前退出。保留原日志，最终脚本改为保留 stderr 并显式检查退出码后重跑。没有屏蔽编译/测试失败。

## 安全与能力边界

精确旧 head lease 只保护这个 ref 的更新；它不让项目权限/归档/Issue 单元/默认分支状态成为原子事务，也不消除最终观察后的窗口。新 worker 只产生单文件正常 child，不 reset 历史、不绕过原生保护、不扩大旧 auto-PR 编排。后派发错误/当前授权或审计失败一律未知，不自动重试/回滚。

本批仅直接目录、有限 portable 文件名、严格受支持 Markdown/五种表单/chooser config、单源 32KiB/完整 50 源 256KiB/完整树小于 1000 项。未触及源保全，不支持 legacy 单文件、嵌套管理、通用 Git/完整 YAML/大仓/新 UI。删除保留历史不是擦除，blank=false 不是 Issue API 授权禁令。原子撤权、整体 HTTP deadline、全局限流、真实资源和容量签收仍缺；其它 F08 及所有其它 B 范围继续按台账推进。

## 保全与清理

[源码清单](issue-template-management-20261116/source-manifest.json) **817** 文件、[旧证据清单](issue-template-management-20261116/history.json) **4265** 文件逐字保全，浏览器新报告另存并恢复原报告。[清理记录](issue-template-management-20261116/cleanup.json)区分 **12 个独立隔离目录、13 次原生 web 启动**（失败首轮只读诊断重启一次），全部结束，测试端口无监听，没有停止他人服务。

[summary](issue-template-management-20261116/summary.json)、[integrity](issue-template-management-20261116/integrity.json)、[SHA256SUMS](issue-template-management-20261116/SHA256SUMS) 与 Git `-text`/索引原字节核对保护档案。Windows PowerShell 部分日志为原始 UTF16LE，不转码；凭据模式检查先解码，零模式命中不等于普遍无秘密保证。仅拷允许的 JSON/log/脚本及既有虚构 fixture 截图，不拷数据库、env、ini、密码或 session header。
