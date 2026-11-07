# B Release Contract Hardening Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在已批准的三接口设计内修复输入/隐私/最终授权缺口，不增加功能、scope、发布或其它写入面。

**Architecture:** 仅局部修改Release服务和测试，复用当前会话、GiteaAdapter和真实OAuth验证器。先用失败测试证实缺口，再最小修复；原生副作用门禁保持不变。

**Tech Stack:** TypeScript / Fastify / node:test / Gitea28.2.0 / Playwright。

## 假设与边界

- “禁止其它控制字符”按Unicode Cc解释：C0、DEL与C1，正文只保留Tab/LF/CR；不把所有Unicode格式字符或正常多语言文本一概禁用。
- 原生意外返回draft:true时，read-only详情必须先统一404，不能先因私有字段畸形返回可区分的502/422。
- 原生重复409只有在当前身份/会话/仓库/权限仍一致时才输出确定冲突；写入发出后的最后复核失败继续使用RELEASE_WRITE_UNCERTAIN。
- 原生仓库名称不完整Unicode应作为502上游畸形拒绝，不让encodeURIComponent抛出内部500。
- 这都是原批准设计的执行修复，不借本批实现通知中心或扩大OAuth scopes。用户要求B全量完成，不代表A/C非作者验收、学校/外部资源或高风险新设计已批准。
- 不提交/推送/部署；不修改实际.env或原有凭据/数据库；保留其它任务工作与旧失败证据。

## Task 1：基线与TDD（COMPLETED）

Files: `server/releases.test.ts`、外部证据目录。

1. 保存当前未提交源码、文档与历史31份contract/evidence JSON、196张PNG指纹；服务基线411/411。
2. 加入C1写入/读取、非法仓库Unicode、畸形draft隐私与重复409之后的8类上下文变化测试。
3. `node node_modules/tsx/dist/cli.mjs --test server/releases.test.ts`，保存失败日志，确认失败来自目标缺口而不是夹具。

## Task 2：最小修复与回归（COMPLETED）

Files: `server/releases.ts`、`server/gitea.ts`的mapRepo路径编码前校验（不重构其它适配器行为）。

1. 将Release名称/正文/作者显示名的控制字符校验补至C1，不改其它ref/模块语义。
2. 构建原生路径前拒绝不完整仓库名称Unicode。
   - 首轮修复测试证明实际异常更早发生在GiteaAdapter.mapRepo的htmlUrl构造；因此在同一编码边界同时拒绝畸形owner/login/name，保证502而非内部500，Release上下文保留自身输入检查。
3. 详情按原生draft标记先做最终write/隐藏检查，再解析私有字段及验证返回ID。
4. 原生409分支补当前授权/上下文复核，复核失败返回不确定，不再次POST或补偿。
5. 专项/完整服务/辅助测试和TypeScript/独立构建通过；不放宽原有拒绝断言。

## Task 3：实际兼容验证和证据（COMPLETED_WITH_SHARED_UI_FAILURES）

Files: 原有`scripts/verify-collaboration.ts`保持全套分组；局部修改`scripts/verify-releases.ts`，增加实际HTTP C1名称/正文拒绝。不得为节省时间减少原28组或1006文件Diff。

1. 外部构建/浏览器输出独立隔离；使用最新共享界面，不覆盖历史截图或JSON。
2. 全新Gitea实例重跑28组及Release真实OAuth；不加载实际.env，不调用真实模型/OSV/Verifier/Runner。
3. 核对受测B与运行时源码和历史证据指纹，单列其它任务并行变更；有差异不得冒称全工作区已冻结。
4. 新增本批交付/证据，更新B台账和A/C事项，不覆盖前批报告。

## Task 4：B全量剩余工作拆分与通知设计审查（COMPLETED：确认稿待用户审查，不代表批准/实现）

Files: 新建B剩余实施清单及通知收件箱设计（DRAFT，不写产品路由）。

1. 对照总计划F01–F27记录B自有代码差距、已批准工作、原生NO_GO、外部资源与非作者验收；不能把它们都改成等待A/C。
2. 仅读取已保存原生schema中的通知接口/数据结构，区分声明与实际验证；研究当前scope是否覆盖，不擅自扩大权限。
3. 比较直接原生跳转、有界本人通知收件箱、完整通知中心；对新scope/权限/已读写入和分页隐私提出明确方案，待用户确认后才进入实现。

完成口径：本批修复经测试验证后可完成；B全量依旧按各功能/真实资源与最终验收逐项完成，不用本批数字替代整个计划。

## 本批执行记录

- 基线411/411；新增12项先失败，证明4类缺口。首轮修复48/49，定位到更早的mapRepo编码边界；最小修复后Release49/49、全服务423/423。
- 辅助28/28；构建/类型通过；初次隔离demo/mock浏览器68/68。完整真实Gitea/OAuth28顶层组通过，Release原生8/真实OAuth7为内部子组，保留1006文件Diff。
- 运行期间其它任务修改Agent修订相关4份源码/类型，B保留未改。共享更新期间一次431项服务测试有1项Agent修订失败；随后该模块24/24、全套431/431通过，失败日志保留，不冒称已经独立归因。新Agent修订能力不记作B成果，当前完整原生/OAuth也不是其新增入口验收。
- 原生联调启动时179份源文件已按哈希完整保存在外部`integration-source-snapshot`，当前工作区允许共享继续变化，不声称最新全工作区冻结。
- [剩余路线](../backend-b-remaining-roadmap.md)保留F01–F27；[通知设计](../superpowers/specs/2026-11-06-notification-inbox-read-design.md)为DRAFT。现有scope两条通知GET实际403；官方文档给出read/write:notification定义，新grant本版本验证仍未进行，无扩权/产品实现。
- 外部资料：`E:/WHU-hub/review-20261106-b-release-hardening-fea3cda3`；最终交付与指纹校验见本批新增证据，旧失败/JSON/PNG均保留。
- 后续最新共享浏览器新增3项Agent修订UI用例，独立重构建后71项68通过/3失败；缺少`本轮完整任务要求`控件。未删测试或改A界面消红，已写入A/C集中对接；本批Release验证通过不等于最新整个工作区全绿。最终有5份共享Agent源码/类型/测试与联调启动时不同，完整受测179份快照保留。
