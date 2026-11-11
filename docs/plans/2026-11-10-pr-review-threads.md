# PR Review Threads Implementation Plan

> 使用 executing-plans 延续用户已批准的全量B计划，当前独立工作区顺序执行，不委派子代理。

**Goal:** 验证并补足已提交PR行评论线程的读取、解决及重新打开；原生安全门禁通过才增加独立写入口。

**Architecture:** Gitea保持线程唯一权威，固定PR/双仓库/双SHA及已提交review，先证明归属，再读取或修改明确comment ID；不调用集合review POST，不发布草稿，不另建线程库。

**Tech Stack:** TypeScript、Fastify、Gitea28.2、Node test、Playwright OAuth。

## 取舍和边界

推荐复用原生已提交评论及resolve/unresolve接口，避免自建无法影响真实PR的伪线程；单纯展示审核条数不能代替线程。原生改造/危险review POST继续保留阻断，不通过删除草稿、换身份或自动提交规避。

本批不承诺创建新行审核、多行审核或应用suggestion；回复若需要重新提交草稿也不自动采用。历史评论保留原生锚点语义，不将旧位置显示为当前版本准确行号。写入必须具备目标write及双库read，明确确认、版本/revision预检（非CAS）、晚到失败未知且不重试。

## Task1：原生门禁

Files: `scripts/verify-pr-review-threads.ts`、`scripts/verify-collaboration.ts`。

1. 新虚构仓库和同仓PR，建立明确已提交行审核、另一个PR和另一人的PENDING行草稿。
2. 保存当前schema投影，核对comments/root/reply/resolve字段、分页与归属；探测错PR/review/comment ID和只读权限，不能靠原生URL或schema存在推断安全。
3. 解决/重新打开已提交线程，核对其他线程/草稿未改变；再验证直接Fork。只有实际门禁GO才实施可安全适配的部分。
4. Run `... scripts/verify-collaboration.ts --pr-review-threads-gate`。

## Task2：先失败测试再最小实现

Files: 新shared契约、`server/pr-review-threads.ts`、路由与专项测试；app注册、.env.example默认false。

1. 严格输入、PR/review/comment归属、双权限/版本、草稿拒绝、字段/分页/预算、旧锚点、CSRF/维护、撤权/logout、原生异常/未知回执、零自动review提交。
2. 明确独立读写开关，写依赖读；读取完整有界单review评论集合，不能过滤出部分内容冒充线程完整。归属或原生thread语义无法证明就保留NO_GO，不制造“拒绝接口已完成”。
3. 跑专项、全服务和构建；不顺手重构已有reviewer/Fork模块。

## Task3：真实OAuth及交接

Files: 独立OAuth脚本、接口说明、证据、全量台账。

1. 全新真正OAuth多账号，已提交/草稿、错ID、只读和双库授权、resolve/unresolve、撤权/未知结果/核对，验证无review POST及未展示草稿发布。
2. 完整服务/构建后，主浏览器和课程/Pages**完全串行**（两者启动均隐式重建共享dist）。保留失败日志，不改断言或重试掩盖问题。
3. 记录源码指纹、恢复本轮生成历史截图差异、确认原服务健康；默认关闭，无新UI/合并/推送/部署，A/C签收与全B剩余缺口单列。

## 执行结果（2026-11-10）

- [x] Task1：5组原生门禁通过，包含同锚点另一review及调用者PENDING草稿不变。GO仅为已提交平面行评论与单ID解决，线程树/回复保持未完成；分页实测忽略，不能拼接伪页。
- [x] Task2：先缺模块失败，新增22专项、全服务659与TypeScript/Vite通过；7字段确认、双库/审核/评论绑定、完整集合/历史锚点、非CAS未知回执及默认关闭开关。
- [x] Task3：真正OAuth7组、主浏览器200及串行课程/Pages7通过。源码指纹、失败与最终证据、A/C契约及全量剩余边界分开交接；无新UI、提交/部署。
- 原计划中的“线程”命名不扩大实际能力：原生缺少父/根关系字段，不按路径/行号发明分组。详见 `docs/evidence/2026-11-10-pr-review-comments.md`。
