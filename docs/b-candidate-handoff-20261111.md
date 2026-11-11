# 给 A 的 B 候选整合入口（2026-11-11）

> 用户在候选封包验收后已授权推送并合并main。下文“未提交/推送”及基线/tree描述记录封包当时状态，不是禁止后续交付；Git接入请拉取实际合并后的main，不要将tree内容标识当提交SHA。可随Git读取的分项验证报告见 `docs/evidence/b-candidate-20261111/`，其 `README.md` 说明版本与签收边界。生产部署和新开关启用不包含在此次合并中。

这是**受限能力整合候选**，不是全部B完成、全部UI完成或生产批准。交付物为一个可转交zip，包含完整 `source.zip`、相对基线main的 `candidate.patch`、逐文件摘要 `manifest.json`、`START-HERE.md` 和独立 `evidence/`。不要求接收者访问作者电脑；单独给一个SHA或本地路径不算交付。实际包名/摘要与验证结果见包外README/验收回执。

## 基线与接入方式

2026-11-11 fetch并直接核对远端main，基线 `5ca8638cab18e066b8a6752b266d9da80f218c64`。当时远端与候选工作区HEAD一致，无新增main差异。没有提交/推送/部署；候选tree只是内容标识，不是可在远端checkout的提交。

推荐在新的空目录解压 `source.zip`，执行 `npm ci`、`npm test`、`npm run build`；不要覆盖现有 `.env`、数据库或运行服务。若接入已修改的A分支，先备份/保存自己的改动，再在适当分支 `git apply --check candidate.patch`，无冲突后人工应用和复验；不能盲目覆盖A文件。main已前进或A分支有差异时须重新整合，包不能证明任意新版本兼容。

`.env.example`只是安全默认示例，新开关全部false；不要整份覆盖真实配置。Demo用于既有UI，不伪造新的管理能力成功。新后端大部分没有新增UI入口，需要A按以下契约接入。

## 能力与接口导航

路径前缀 `/api/portal/v1`；详细字段以对应契约和 `shared/*.ts` 为准，不能只凭此摘要发送命令。

| 子集 | 入口 | 开关 / 契约 | 当前边界 |
|---|---|---|---|
| 本人资料、公钥、门户会话 | `/account/profile`、`/account/keys/:kind`、`/account/sessions` | `WEB_ACCOUNT_ENABLED`、`WEB_ACCOUNT_WRITE_ENABLED`；[账户契约](backend-account.md)、`shared/account.ts` | 资料六字段、本人SSH/GPG、公钥非私钥；会话为单实例门户会话，不是原生会话；PAT/MFA未完成 |
| 二进制原子内容、新分支 | `POST /repos/:id/binary-changes` | `WEB_BINARY_WRITE_ENABLED`依赖 `WEB_WRITE_ENABLED`；[版本契约](backend-version-lifecycle.md) | 有界base64普通文件，不是LFS/压缩包/自主执行；新分支，未知结果不重发 |
| refs删除/分支改名/默认分支 | `POST /repos/:id/refs/manage` | `WEB_REF_MANAGEMENT_ENABLED`；[版本契约](backend-version-lifecycle.md)、`shared/version-lifecycle.ts` | typed object/commit SHA，REST无CAS，需nonAtomic；旧创建/读取接口保留 |
| 个人仓库转入本人拥有组织 | 既有生命周期操作及reconcile | `WEB_ORGANIZATION_TRANSFER_ENABLED`依赖生命周期开关/持久操作库；[版本契约](backend-version-lifecycle.md) | owner资格和持久UNKNOWN核对；组织自有仓库向外治理未完成 |
| Fork自身父图关系预览 | `GET /repos/:id/forks/:forkId/sync-preview` | `WEB_FORK_SYNC_PREVIEW_ENABLED`；[预览契约](backend-fork-sync-preview.md)、`shared/fork-sync-preview.ts` | 双实时授权、有界完整遍历；**没有实际同步写入**，旧compare保持NO_GO |
| 个人审核人集合/候选/添加撤销 | `/repos/:id/pulls/:number/reviewer-requests`及 `/candidates` | `WEB_PR_REVIEWER_REQUESTS_ENABLED`、`WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED`；[审核人契约](backend-pr-reviewer-requests.md) | 请求不等于批准，不提交review；只有个人，无团队审核人 |
| 已提交审核的行评论/解决状态 | `/repos/:id/pulls/:number/reviews/:reviewId/line-comments`及 `/:commentId/resolution` | `WEB_PR_REVIEW_COMMENTS_ENABLED`、`WEB_PR_REVIEW_RESOLUTION_ENABLED`；[行评论契约](backend-pr-review-comments.md) | 有界完整**平面集合**，历史锚点原样，不是完整线程树/回复/新审核；PENDING拒绝 |
| CODEOWNERS受限保护 | `/repos/:id/security/codeowner-protection` | `WEB_CODEOWNER_PROTECTION_ENABLED`、`WEB_CODEOWNER_PROTECTION_WRITE_ENABLED`；[CODEOWNERS契约](backend-codeowner-protection.md) | 仓库admin、单一精确保守原生规则，只PATCH一个flag；签名写策略仍NO_GO |
| Pages持续公开资格修复 | 既有 `/sites/*` 和独立匿名Pages HTTP | `PAGES_ORIGIN`、专用非admin `PAGES_READ_TOKEN`；[Pages契约](backend-pages-public-eligibility.md) | 暂停/固定SHA/回滚都逐请求核验；旧无ownerID绑定需新发布；失格404，暂时失败/维护503无包内容 |

写开关依赖读开关，精确依赖见各契约；不应为了跑页面测试一次性打开所有写入。旧UI/双模式/主题和管理功能保留；本批只增必要的生命周期回执label及Pages配置提示，不声称账户/高级PR/CODEOWNERS页面已经接入。

## A 必须保留的状态和安全契约

- 登录读取当前精确OAuth profile，不能向后端提交自选token/actor，不能自行扩大scope或用admin/sudo。各受支持profile见原契约；旧会话需要重新登录时明确提示。
- 每次变更携带同源Origin、CSRF及显式confirm；跨仓库PR带双库ID/完整base/head SHA；读返回的revision属于固定上下文，不能跨repo/review/comment复用。
- CAS未证实的REST变更必须明确 `nonAtomic:true`；409是刷新并重新确认，不自动重发；503未知可能已经执行，固定原目标只读核对。生命周期有持久UUID日志，不把所有普通管理请求强行改成同一种状态机制。
- 离页、刷新、账号变化和晚到回执不能将旧结果覆盖新目标；保持已有UUID/UNKNOWN恢复逻辑。未读全量、截断或上游失败不能显示假0、已同步、无评论或已读完。
- 私有响应不缓存；CODEOWNERS/评论/diff是未经信任文本，安全渲染。旧review提交可能发布既有草稿的风险未解除，**不要开启或调用新的review提交入口**。
- Pages暂停源不等于停安全核验；readerConfigured只是配置状态，不是令牌健康/公开资格。旧缺绑定版本不可自动激活；503不可回退输出旧包。

## C 依赖与仍归 B 的工作

C独立核对持久 `SECURITY_DB_PATH`、生命周期库、Campus库及恢复、备份范围、精确只读服务账号、独立Pages HTTPS/代理不缓存/不绕过、Git/SSH/LFS/下载通道和真实运行资源。不把作者测试当C安全签收，不以回环Demo证明生产就绪。

B仍负责：工作台聚合及遍历/通知重复读取的测量与安全优化；固定版本双角色真实页面闭环（上传→Auto PR→审核合并→通知→下一轮/恢复，含冲突/撤权/未知）；实际Fork同步、审核草稿隔离、Release扩展、可靠通知投递及全量台账剩余职责。学校统一登录暂不做。新接口待A接入不意味着这些B业务都可转为“等A/C”。

## 接收方复验

基础要求Node>=22.13（作者使用26.10.0）、锁文件依赖、Git；主浏览器Windows使用已安装Edge，其他平台按Playwright配置安装Chromium。服务/构建、主浏览器、课程套件串行运行，不让test-server并发重建同一dist：

```powershell
npm ci
npm test
npm run build
$env:CI='true'; $env:TEST_PORT='4802'
npm run test:e2e
$env:TEST_PORT='4803'; $env:PAGES_PORT='4804'
npm run test:campus
```

真实原生/OAuth探测目前是**Windows专用脚本**，需自行取得并核对Gitea28.2二进制，放至新目录 `.runtime/native-gitea/gitea-28.2.0-windows-amd64.exe`；包不含二进制、配置、账号、数据库或令牌。需Git for Windows和Edge；仅在空闲隔离端口/新虚构数据运行 `scripts/verify-collaboration.ts` 对应 `--account-portal`、`--version-lifecycle-portal`、`--fork-ancestry-portal`、`--pr-reviewer-requests-portal`、`--pr-review-comments-portal`、`--codeowner-protection-portal`、`--pages-eligibility-portal`，不能误用现有Gitea业务数据。每个单独产生报告；并不声称已有一个覆盖全部新UI的联合真实闭环命令。

固定包具体验证结果见外层 `evidence/acceptance.json` 与日志；源码内历史证据保留原日期和版本，不能用历史全绿替代新环境复验或A/C独立签收。
