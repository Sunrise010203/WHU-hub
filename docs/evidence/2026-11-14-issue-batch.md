# 2026-11-14 显式普通 Issue 批量编辑回执

基线 `87ac8e8`，分支 `codex/b-issue-batch-20261114`；初始实现 `ddfc648a32b7cabe85e5fafdd5a0b963b76b1b5a`，最终冻结源码 **`c0446d99f45eb517b3b444d93055f1c64db84b73`**。[契约](../backend-issue-batch.md)、[计划](../plans/2026-11-14-issue-batch.md)、[运行汇总](issue-batch-20261114/summary.json)。**新增1限定业务，63→64**，不按八种操作、两个端点或测试拆分计数；不是完整 F08/全 B 完成。仅本地提交，未 push、合 main、部署或启用生产。

## 本批交付

独立默认 false 的 `WEB_ISSUE_BATCH_ENABLED`，两个 POST preview/apply；同仓明确 1..20 个普通 Issue number、一个 change，八种状态/普通标签/负责人/里程碑操作。当前 write、非归档、Issue 单元明确 true，预览/no-op 也不豁免；原四 scope，无新 UI、依赖、业务表或真实环境配置修改，不开启旧 metadata/content/template 模块。

双轮完整预检及 actor/token/精确 grant/仓库安全上下文 revision；逐项之前及之后完整观察，末尾双轮及最终授权。标题正文、作者标识、ref/lock/assets/projects 和非目标绑定参与保留核验。按请求顺序逐项至多一次原生调用，无变化跳过，全部无变化 422 零写；不替换全部标签/负责人，不删除资源。

显式 `confirm:true, nonAtomic:true` 不是事务保证。进入派发阶段后任何异常统一未知 503 并停派，可能零项、部分或全部已生效；不返回旧快照/进度，不自动重试、续跑、认领、回滚或补偿。审计是 ID/number/kind-only，审计回调后再授权后才实际派发。

## 原始测试和失败记录

| 阶段 | 证据与结果 |
|---|---|
| 初始先红 | [tests-red.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/tests-red.log)：22/22 失败，尚无路由返回 404 |
| 首绿 | [tests-first.log](issue-batch-20261114/tests-first.log)：22/22；随后 [25项](issue-batch-20261114/tests-second.log)、[38项](issue-batch-20261114/tests-third.log)通过，加入别名/容量/20条/独立身份和审计回调守卫 |
| 首轮专项 | [specialized-first.log](issue-batch-20261114/specialized-first.log)：126＝38新＋88旧，通过 |
| 首次全量失败 | [services-frozen.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/services-frozen.log)：1470项、1469通过、1失败；失败为 `server/issue-form-submit.test.ts` 子文件，无足够详细诊断，**根因未证实**。该子文件16项未正常计入，不能称全量通过或断言为资源问题；该 shell 后续类型/构建未执行 |
| 独立确认缺陷复现 | [tests-context-red.log](issue-batch-20261114/tests-context-red.log)：仓库可见性变化后旧确认实际200、应409。补充仓库安全上下文 hash 进 revision，再覆盖 owner ID 改变。此为产品修复，不把它隐去或另算业务能力 |
| 聚焦复验 | [tests-fourth.log](issue-batch-20261114/tests-fourth.log)：55＝39新＋16旧表单提交，通过，证明先前失败子文件在本次聚焦运行通过，不证明首次失败根因 |
| 最终专项 | [specialized-second.log](issue-batch-20261114/specialized-second.log)：127＝39新＋88旧，通过 |
| 最终冻结全量 | [services-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/services-final.log)：1486＝1447既有＋39新增，通过；[types-final.log](issue-batch-20261114/types-final.log)为空且命令成功、[build-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/build-final.log)通过。均在 c0446d9；之前类型各次和首次构建原始日志也保留 |
| 工作台 | [browser-final.log](issue-batch-20261114/browser-final.log)：4通过，[报告](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/browser-tests.json)另存；不是新批量 UI 或非作者签收 |

39项不是全部最初先红：22项最初红，16项修复后补充绿，另1项安全上下文先红再修。首轮服务失败及初始 source manifest 均保留，不用最终结果改写历史。

## 原生与真实 OAuth

| 运行 | 结果 |
|---|---|
| [native-first](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/native-first.json) | 3组，八种操作各两个 Issue，16条操作记录；当时尚无 PR 夹具 |
| [oauth-first](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/oauth-first.json)、[失败日志](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/oauth-first.log) | completed=false/仅1组通过。八操作矩阵开始后比较未选 Issue 原始内嵌账号资料失败：OAuth 登录改变 language/last_login/active，并非未选 Issue 内容被批量改。改测试比较器仅把 user/assignee/assignees 内嵌账号规范成 ID/login，其它 Issue 原字段仍比较；不伪造成功 harness 或全量验收 |
| [oauth-second](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/oauth-second.json) | 8组完整通过；尚不包含后来 PR/可见性确认两项新增证明 |
| [native-second](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/native-second.json)、[native-final](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/native-final.json) | 各3组，加入真实同仓 PR number4（fixture 分支和 BATCH.txt），`/issues/:number` 实际有 pull_request 标识；最终版本重新实跑 |
| [oauth-final](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/oauth-final.json) | 最终冻结版本9组完整通过；真实 owner/member、原四 scope，无 mock 响应或直写业务行；额外证明混入 PR 404/零写、preview 后实际可见性改变则旧确认409/零写 |
| [旧content](issue-batch-20261114/legacy-content.json) | 7组通过，含里程碑/旧编辑和既有桌面/移动只读 UI；[桌面](issue-batch-20261114/legacy-content-edited-issue-desktop.png)、[移动](issue-batch-20261114/legacy-content-edited-pr-mobile.png)是旧链产物，不是新批量界面 |
| [旧metadata](issue-batch-20261114/legacy-metadata.json) | 7组通过，原模板显式创建和撤权处理保留；两条旧链均不打开新批量开关 |

原生真实状态：state PATCH201；label POST200/DELETE204；assignee POST201/DELETE200；milestone PATCH201，包括 closed 设置及 0 清除。当前 `/assignees` 忽略 page/limit、返回完整不分页清单；错误 If-Match 仍能修改，不能承诺 CAS。归档 PATCH423、关闭 Issue 单元403、撤权404，门户独立门禁不靠所有写端点一致执行权限政策。

每次完整新 OAuth 运行20次产品原生写：八种×两 Issue＝16、混合 no-op 仅1、两次独立撤权场景分别1和2。**17次在成功批次请求内，3次在未知结果请求内**；不能叫作20次成功批次。每次58条 ID-only 审计。新批量写均只到所选普通 Issue 及其绑定路径，未选第三个 Issue 与 refs 保留。

真实第一次成功后撤权：原生201已生效，门户未知503，owner只读核对 closed/open，第二项未派发；第二次成功后撤权：两次201、未知503，closed/closed。不得从503推断零写。fixture 在两场景间独立重置测试数据、重新授权，不是产品补偿、恢复或重放。原生/fixture另有建仓、PR/Git、元数据、权限及并发编辑写；旧回归亦含既有写，不能声称本批总计仅20写。

## 容量、风险与剩余项

请求16KiB；选择≤20、原生单回包1MiB、正文64KiB、标签200、负责人50、可分派500、附件100、门户完整JSON256KiB；超限整请求失败，不截断伪造 complete。负责人移除后的 snapshot.target 可保留原观察目标，非新公共资料授权。

preview 最坏42固定GET；apply 最坏924固定GET＋20写＝944资源操作，另频繁身份/仓库检查，无整体 deadline/生产容量签收。多轮观察仍有 ABA/末次检查后窗口，非事务/CAS/持久幂等/后台作业；原生通知等副作用不回滚。A/C需显式非原子确认、禁止自动轮询/重试，未知后仅在仍获授权时逐项只读核对。

更大/跨仓/多change/title-body批量、子任务/重复/可靠依赖写、完整模板规则和源管理/CRLF语义、高级Issue、其它F域、新UI/非作者/生产及全B仍未完成，学校SSO排除。累计64是限定能力/修复子项，不是64完整包或完成率。

## 完整性与清理

[最终source-manifest](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/source-manifest.json)658个源码文件最终复核不变；[初始manifest](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/source-manifest-initial.json)单独保存，不覆盖成最终源。[2246历史证据manifest](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-batch-20261114/history-before.json)经工作台产物另存后[逐字恢复核验](issue-batch-20261114/history-restored.json)，不改历史档案。

本批59个archive文件＋本回执＝60个新增证据文件，下一轮历史基线2306。archive `-text`、[SHA256SUMS](issue-batch-20261114/SHA256SUMS)、[文字凭据模式扫描](issue-batch-20261114/credential-scan.json)及 Git index 原始字节核对；扫描不是普遍无秘密保证。[归档校验脚本](issue-batch-20261114/archive.py)最初误断言原生mutations有8条，实际八种×两Issue共16条，修正校验器而未修改任何报告。

[清理记录](issue-batch-20261114/cleanup.json)：本批8个隔离实例 Gitea 子进程和4580/4480/4288监听均已关闭，未停止旧服务。更新实际F08矩阵、当前状态/路线/台账/原计划指针及A/C交接；代码、证据和限定成果交付，不自签完整B或生产。
