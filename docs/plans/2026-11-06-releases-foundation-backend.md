# Release Foundation Backend Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 按用户批准设计，先证明原生安全语义，再实现Release列表、详情及已有标签草稿创建；能力NO_GO不得假装交付。

**Architecture:** 独立Release模块复用GiteaAdapter、现有会话/CSRF/授权/私有审计，不扩scope、不持有管理员凭据、不透传原生URL。先行门禁对读取、创建分别给结论；若原生副作用违背契约，停止对应产品实现并记录证据，不能自动变更批准范围。

**Tech Stack:** TypeScript / Fastify / node:test / Gitea28.2.0 / Playwright真实OAuth。

---

## 约束与当前基线

- 保留全部未提交B/C/A改动；不建分支、不提交/推送、不改实际.env，不读旧Gitea数据库或凭据。所有新实例只使用既有二进制和虚构账号。
- 2026-11-06实际启动基线：服务363/363（不是前批350），历史PNG196张、docs/contracts与docs/evidence JSON29份。快照位于`E:/WHU-hub/review-20261106-b-releases-25e89a01`，此前批次数字不改写。
- 当前源码OAUTH_SCOPES实际包含write:user、write:repository、write:issue、read:organization；本批不修改它，也不把摘要中的read:user当作当前事实。门禁记录实际scope。
- 没有真实模型/OSV/Verifier/Runner/项目执行；历史截图不能被浏览器默认输出覆盖。

### Task 1：保全与原生门禁（COMPLETED_LIMITED_GO）

Files: 新建`scripts/verify-release-capabilities.ts`；修改`scripts/verify-collaboration.ts`的import、独立flag及报告分类；更新批准设计。

1. 外部保存当前源码/文档及历史证据SHA256，运行`npm test`，验证363/363通过。
2. 建立`--releases-gate`分支，仅创建新隔离Gitea并执行Release探测，不创建门户路由。
3. 在已有轻量/附注及同名分支/tag上验证原生字段、作者、draft保存及ref快照。
4. 探测同tag重复创建、tag消失后创建和tag被移动，不靠清理补偿；读取和创建各自给GO/NO_GO，不把探测完成当产品验收。
5. 原生published/drafts各21项、limit20跨页，read/write/owner、归档/撤权、跨仓ID、关闭Release单元；测试既有草稿发布的正文/附件风险只在此夹具。
6. 运行`node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --releases-gate`，保存脱敏报告及日志；失败/NO_GO均保留。若契约不可满足，写清阻断并停止对应产品开发，禁止悄悄缩减为两接口。

### Task 2：服务与路由TDD（COMPLETED / 37专项测试通过）

Files: 新建`server/releases.ts`、`server/release-routes.ts`、`server/releases.test.ts`；局部修改`server/app.ts`、`shared/contracts.ts`、`.env.example`。

1. 先写失败测试：默认关闭、严格flag/demo、ID/query/body/容量/Unicode、published和draft权限、混合分页/重复ID/畸形作者/标签对象、归档/撤权/身份上下文变化。
2. `node node_modules/tsx/dist/cli.mjs --test server/releases.test.ts`须先失败；再最小实现列表/详情，复用`resolveRef`核对标签双SHA和commit对象。
3. 创建测试先断言显式draft:true、单次POST、未知结果409不重试、tag及上下文变更、私有审计不含正文/令牌，审计失败不返回成功。
4. 实现仅既有tag草稿创建；读回一致才201。只有门禁证明没有写入的拒绝能作为确定拒绝；其它发出POST后的错误统一不确定。
5. 新flag默认false；GET/HEAD拒绝正文/Transfer-Encoding且允许Content-Length0；沿用全局登录/CSRF/no-store。测试不改旧模块或借原生API绕过禁用能力。

### Task 3：真实OAuth、回归与交接（COMPLETED_LIMITED，非作者/生产批准另行完成）

Files: 若产品GO，新建`scripts/verify-releases.ts`并在原有26组harness增加原生/门户组；新建`docs/backend-releases.md`和`docs/evidence/backend-release-capabilities-20261106.json`；修改B台账、A/C交接及API（仅实际实现后）。

1. 产品GO才编写真实OAuth三接口及隐私/撤权负向验证；模型等继续mock。NO_GO时只记录原生门禁，不冒称真实门户Release联调。
2. 服务/辅助测试和`npm run build -- --outDir <外部证据目录>/dist`；产品变更时按独立输出运行浏览器64项及完整集成，保留26组和1006文件Diff，不覆盖历史证据。
3. 冻结最终源码，核对历史JSON/PNG原指纹未变；文档变更逐项列出，保留失败证据。
4. A的AB09写实际可用/不可用按钮边界；C的BC09写原生副作用、scope、审计恢复及待非作者复核。B未实现的能力继续B负责，不标全量完成。
5. 用户批准仅范围，不等于生产启用或A/C签收；不通过门禁不得新增可执行写入入口。

## 执行记录

- 原生第一轮失败：先创建tag再创建同名branch，Gitea拒绝branch409；改为已有ref门禁使用的branch先于tag，保留原失败夹具和日志。
- 第二轮失败：探测原本假设has_releases:false会统一拒绝，实测原生GET列表200/POST201；记录实际flag:false，产品增加当前原生单元显式守卫，而非将关闭等同授权撤销。该规则符合原批准设计的禁用单元负向验证，不开放新能力。
- 第三轮新实例`.runtime/phase2-isolated-1793972100320`：8组完成，列表/详情原生有限GO，草稿创建在标签写后核对/不确定规则下GO；无ref副作用。发布的并发正文/附件风险确认，继续排除。
- TDD首轮缺失模块失败日志`release-tests-red.log`已保存；实现后一次匿名POST断言错把全局CSRF前置403预期为401，修正测试描述/预期，未改全局安全逻辑。随后37/37通过。
- 中途服务401/401、辅助28/28、隔离构建和demo/mock浏览器64/64通过。初始服务363，Release新增37，其余共享工作新增1；`ops/agent-verifier-windows.ps1`和其测试是其他任务期间的改动，未覆盖/回滚，不计为本批Release实现。
- 最终真实OAuth完整集成在独立构建产物上运行；当前冻结176源码/配置文件，结果与历史证据保护最终核验后写入交付证据。
- 首轮完整真实OAuth已通过Release前5子组，随后构造“历史缺tag”负向样本时，原生拒绝删除已用于Release且有同名branch的tag（409）。未将其当作产品缺陷或放宽产品规则，改用门禁已证实的原生“无tag草稿”行为构造合成孤立草稿；失败报告保留在`.runtime/phase2-isolated-1793972953682`及外部`native-oauth-integration.log`，修正后的验证器重新冻结并重跑完整集成，不拿部分通过代替28组成功。
- 最终新夹具`.runtime/phase2-isolated-1793974077342`完整28组通过，含原26组和新增Release原生8子组/真实OAuth7子组，1006文件Diff不减。后续服务411/411、专项37/37、辅助28/28、本次共享UI浏览器68/68、构建/类型检查通过；初始363＋本批37＋其他任务新增11，测试增量不冒领。
- 集成及其后共享Agent UI和测试继续更新；完整28组后又新增行级Diff UI/测试，对旧外部bundle的运行66过/2失败，保留记录，重构建后68通过。最终原生后端实现与启动时相同，新Agent UI未另跑真实OAuth。记录179份源码/配置，运行时/Release未变，1份共享浏览器测试文件仍在并行编辑，故不称179份全部冻结，也不继续覆盖/回滚或无限追逐其他任务测试变动。22份旧evidence JSON、7份旧contract JSON和196张PNG未覆盖；该专题待办已补入A/C MD。详见`docs/evidence/backend-release-capabilities-20261106.json`及外部`final-validation.json`。
