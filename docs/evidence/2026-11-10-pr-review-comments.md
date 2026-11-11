# B 第五批：已提交 PR 行评论证据

日期2026-11-10。独立工作区 `C:\Users\Sunrise\.codex\worktrees\b-backlog-completion\repository`，保留前四批未提交修改。学校统一登录排除；本批只交付已提交单review平面行评论读取及单comment解决/重新打开，不是完整线程树、F06或全B完成。

## 最终原生与真实 OAuth

最终全新虚构 Gitea28.2：`.runtime/phase2-isolated-1794317735967/`。

- `pr-thread-schema.json`：完整相关schema。原生PullReviewComment没有父/根/回复关系字段，也没有resolved布尔值；resolver明确null才表示未解决。
- `pr-thread-native-report.json`：**5组门禁通过**，决策 `GO_SUBMITTED_LINE_COMMENTS_AND_RESOLUTION_ONLY`。
  1. 每review完整集合，page1/limit1与page2/limit1均返回全2条，证实分页被忽略。
  2. resolve/unresolve204，只有选中ID的resolver变化，另一个评论不变；PENDING草稿未发布。
  3. 只读resolve403；错PR读取review及comments均404，不能仅凭comment ID或原生URL推断归属。
  4. 私有直接Fork已提交评论解决/打开通过，源Fork PR模块关闭不影响目标评论。
  5. 同一行另一个已提交review、调用者本人PENDING草稿，在解决/打开选中ID前后完整保持不变；未因同锚点串改/发布。
- `pr-review-comments-portal-report.json`：**真正浏览器OAuth7组通过**。私有完整读取/草稿不透出、同仓解决/打开与其它评论/草稿完整核对、只读/CSRF/确认/错ID、上游owner缺源授权404及授予/撤销、head前移后旧pin409/新pin保留历史锚点、丢回执未知后只读核对、无review POST/compare及撤权/logout拒绝。
- `report.json` scope `PR_SUBMITTED_COMMENTS_NATIVE_AND_REAL_OAUTH`。所有门户原生非GET流量均仅 `POST /pulls/comments/:id/resolve|unresolve`；准备虚构审核的native POST不混入产品流量。
- 回执丢失是**实际原生变更完成后的故障注入**，不是声称原生必然丢包。恰好一次派发、503未知、只读核对真实状态，无自动重试/补偿。
- 原生门禁用scoped token，浏览器OAuth独立验证，未混同。仅适用于实测版本与样本，不能据此保证所有复杂回复讨论、Gitea版本及原生其它渠道行为。

## 测试与构建

- 先写测试：`threads-unit-red.log`因新模块尚不存在失败，随后实现。
- 新增 **22项** 专项；`threads-unit.log`全绿。包含严格字段、版本、权限/会话、draft拒绝、review/comment归属、nullable resolver、历史锚点、重排规范hash、完整计数、重复/畸形/1MiB及100条预算、前后变更/撤权/logout、无效回执/拒绝/未知、不重试、metadata-only audit与HTTP门禁。
- `threads-full-tests.log`：全服务 **659/659**。
- `threads-build.log`：TypeScript/Vite成功；补强原生探测脚本后再次 `tsc --noEmit` 成功。
- `threads-browser.log`：现有浏览器 **200/200（4.5m）**。
- `threads-campus.log`：主浏览器结束后才启动，课程/Pages **7/7（19.1s）**。两个test-server均会隐式构建共享dist，本轮不并行启动，不重复前批静态404竞争。
- 最终源码指纹 `threads-fingerprints.json`；浏览器JSON/截图保存到runtime后，将本轮生成的历史证据文件恢复到运行前内容，不污染既有截图和验收报告。

## 保留的失败及修正

- 初始仅3组观察证据 `.runtime/phase2-isolated-1794316096925/` 决策 `OBSERVATIONS_ONLY`，不是产品GO。补强4组门禁 `.runtime/phase2-isolated-1794316913799/`，最终再补同锚点/调用者草稿为5组。
- 首轮OAuth `.runtime/phase2-isolated-1794317356054/`、`threads-oauth.log`：第一组后草稿全对象相等断言失败。差异精确为用户profile的language与last_login被真实登录更新，**评论正文/锚点未变化**。
- 修正验证夹具：先证明登录前后每个非profile字段及作者ID/login不变，再以登录后的完整原生草稿对象作基线。解决/打开/head前移/未知回执后仍完整deepEqual，不删除评论内容断言、不改产品逻辑或重试掩盖失败。
- 修正后7组OAuth `.runtime/phase2-isolated-1794317531361/`通过；加入第5组原生门禁后最终完整重跑为上述 `1794317735967`。所有失败/中间证据保留。

## 交付与限制

契约 `docs/backend-pr-review-comments.md`。新增读/解决开关默认false、写依赖读，无新UI或OAuth权限，无Demo假数据，无旧review提交入口启用。revision为预检hash，**不是CAS、原子快照或全局幂等**；后派发错误统一未知。评论正文与diffHunk是不可信文本，A须安全渲染，不显示成当前文件精确行范围。

只在新虚构数据库/仓库测试，未读取或改写真实账号业务数据。原工作区git status仍仅原有未跟踪计划文件，原4484 `/health`及3180 `/api/healthz`均200；隔离4802/4803/4804/4808/4809无监听残留。源码10项指纹复核一致，原有截图/报告已恢复。原工作区、`.env`、部署与旧服务保持不动；未提交/推送/合并。线程树/回复、多行新审核、建议应用、审核提交草稿隔离、保护及全B其它职责继续未完成，A/C独立签收单列。
