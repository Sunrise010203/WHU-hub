# Task 03 — Campus Repository Home Highlights Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在已登录首页提供近期推荐、仓库收藏榜、仓库 ZIP 下载榜，为评分点 1.4 提供可复测证据。

**Architecture:** 发布台账提供候选仓库及最近一次实际发布的终审时间，Fastify 使用当前访问者的 Gitea 身份重新核验可读性并聚合三个列表。仓库 Star 以 Gitea 为准，门户完整提供的已发布快照 ZIP 以仓库 ID 累计到现有发布 SQLite；两个工作台首页共用同一个组件和接口。

**Tech Stack:** TypeScript、Fastify、Node.js 22+ / node:sqlite、Gitea REST / OAuth、React、TanStack Query、Playwright。

---

## 基线、范围与完成定义

- 规划基线 `61ff361`；实现基线为合入任务 06/07 后的 `b00147ee43a8258ef1f30726c6978827259bb5b3`。两者之间没有发布台账、权限或 ZIP 入口改动。在独立工作树开发；任务 01 合入时复核终审事件的只读契约，保持原发布快照和计数。
- 用户已确认：没有发布台账的历史仓库不入榜，不补造历史数据；下载榜只统计门户完整提供的仓库 ZIP，不以点击或跳转作为下载。
- 三个列表各最多 5 条。推荐按已实际发布的最新轮次的终审通过时间倒序，收藏按当前 Gitea Star 倒序，下载按成功提供的 ZIP 累计倒序；相同值以仓库 ID 升序。双榜只显示正数；没有合格条目时显示空态。若早期发布记录缺少可核对的终审时间，该仓库仍可参与双榜，但不以 `updatedAt` 或恢复时间替代终审时间。
- 共同准入：最新已发布轮次存在、当前 OAuth 访问者可读、Gitea 可见性为 `campus`、治理台账无下架记录。`suspending` / `suspended` / `restoring` 都先排除；`archived` 不是下架，现有发布流程会主动将发布仓库设为归档以保护快照。更新送审时保留目标仓库原有发布记录及排名；待审副本、提交、元数据都不进入接口。
- 不改：发布状态机、原生 Gitea 配置、ZIP 上传限制、个人 `/leaderboard`、`/projects`、Git clone 和私有仓库现有下载。任务 04 的 Star/Fork 签收可共享受控账号，但不代替本包的榜单验收。

## 任务 1：锁定发布只读契约与 SQLite 计数

**文件：** 修改 `server/publication-review-store.ts`、`server/publication-review-routes.ts`；新增 `server/home-highlights-store.test.ts`；回归 `server/publication-review.test.ts`。

1. 先写失败测试：同仓库有「已发布 A、已审核但未发布 B」时查询只得到 A；B 成功发布后才切换。覆盖首次待审、驳回、发布中的首次仓库、下架全过程、恢复后重新入选，以及两次关闭/重开的 SQLite 持久计数。
2. 运行 `npx tsx --test server/home-highlights-store.test.ts`。预期先因投影/计数方法尚不存在而失败。
3. 最小实现：由发布治理模块暴露只读查询，列出/重读 `{ repoId, commit, approvedAt }`；`approvedAt` 为最新已发布轮次对应的终审事件时间，可为 `null`。在当前基线从该轮的 `approved` 事件取值，任务 01 合入后改读其最终审批事件。由发布存储查询指定 SHA 是否属于该仓库已发布轮次，从同一治理状态核对标记为下架的仓库，不能从最新一次送审推断当前公开版本。沿用按仓库和审核事件的现有索引，不用管理员令牌作为榜单访问者。
4. 在 `PUBLICATION_REVIEW_DB_PATH` 对应数据库追加一张独立的计数表，不改旧表、不补录旧下载。已有记录恢复可见后延续原仓库 ID 的累计数。计数写入只接收经过下载入口核验的仓库 ID，查询缺行视为 0。

```sql
CREATE TABLE IF NOT EXISTS repository_zip_downloads (
  repo INTEGER PRIMARY KEY,
  total INTEGER NOT NULL CHECK (total >= 0)
);

INSERT INTO repository_zip_downloads(repo, total) VALUES (?, 1)
ON CONFLICT(repo) DO UPDATE SET total = total + 1;
```

5. 运行 `npx tsx --test server/home-highlights-store.test.ts server/publication-review.test.ts`，预期全部通过；核对旧表及原生隔离回归。实现阶段只暂存本任务文件，单独提交 `feat: project published repositories for home highlights`。

## 任务 2：验证真实 ZIP，再接门户计数入口

**文件：** 修改 `server/gitea.ts`、`server/repository-access.ts`、`server/app.ts`；新增 `server/repository-zip.ts`、`server/repository-zip.test.ts`；隔离复测用 `scripts/start-home-highlights-native-fixture.sh`、`scripts/verify-home-highlights-local.ts`。回归 `server/repository-access.test.ts`。保留 `server/repository-archive-routes.ts` 不动，它处理归档/恢复状态，不生成 ZIP。

1. 先在隔离的带治理补丁 Gitea 验证 API `GET /api/v1/repos/{owner}/{repo}/archive/{commit}.zip`，用普通校内阅读者的现有 OAuth 权限请求一个受控已发布快照，检查 `200`、ZIP 可解压、包含对应提交的识别文件。确认未登录、无关用户访问待审副本时没有 ZIP。仅使用隔离实例内的账号和样本；如果真实 Gitea 的授权、内容类型或代理行为不满足入口要求，先记录证据和调整方案，不能退成“点击 +1”，也不能换服务管理员令牌。
2. 写 HTTP 失败测试：门户可从 `/repos/:id/access` 获得计数入口；成功完整传输一次加一、两次并发加二；上游拒绝、302、错误类型或截断、无效/他仓 SHA、权限在上游返回前撤销、HEAD、Range 和客户端中途断开均不加数。断开/截断用真实本地 HTTP 流验证，不用 `app.inject` 冒充客户端断开。私有及无台账项目的下载元数据不变。
3. 运行 `npx tsx --test server/repository-zip.test.ts server/repository-access.test.ts`。预期现有用例通过，新增 ZIP 入口与计数用例失败。
4. 加登录态入口 `GET /api/portal/v1/repos/:id/zip?commit=<40 位 SHA>`。要求当前用户可读、仓库为已发布且未下架、请求 SHA 属于该仓库的已发布轮次。使用 `validCommit` 和 Gitea 安装前缀构造固定上游 REST 地址，拒绝重定向；用该请求的已有 OAuth 令牌、可信上游及 ZIP 响应，不消费客户端提供的 URL。对上游就绪后至开始下发的窗口再校验身份、仓库身份、发布记录和可见性。对下架/无权/非发布候选不返回 ZIP。
5. 以附件流式响应，不将全包聚合为 Buffer；继承 `Cache-Control: no-store, private`，设置安全文件名和 ZIP 类型，向上游传播超时及客户端中止。仅当 ZIP 上游正常读完、若声明了长度则相符、下游响应正常完成且未标记中断时执行一次原子 UPSERT；客户端是否写入磁盘不可观测。声明的口径不接受部分响应；关闭自动 HEAD，Range 不提供计数响应。计数失败记录受限的服务端错误，不重试已发送的下载、不重放增量，也不输出令牌。
6. 对满足条件的快照，`/repos/:id/access` 返回同源计数入口作为 `archiveUrl`；其余版本或现有私有仓库继续返回原生链接。保持 `RepositoryDownload.tsx` 的同一下载操作和 Git 地址契约，除非测试发现需要区分同源与原生链接。直接 Gitea ZIP、Raw、Release 附件和 Git clone 不经过入口、不计数。
7. 复跑第 3 步，预期全部通过；在隔离真实 Gitea 从门户下载并核对 ZIP 及计数变化。实现阶段提交 `feat: count completed portal repository ZIP downloads`。

隔离复测：在 Bash 中执行 `bash scripts/start-home-highlights-native-fixture.sh /path/to/patched-gitea`，保持进程运行。另一终端执行 `npx tsx scripts/verify-home-highlights-local.ts <TASK03_STATE> native-only`；接口接好后改用 `portal` 参数，核对实际 ZIP 与榜单值。若 Gitea 在 WSL、Node 在 Windows，将 `TASK03_STATE` 换成同一目录的 WSL UNC 路径。脚本只连本机 4897/4898 并新建专用仓库；不要将 fixture 数据目录、账号或令牌归档为验收证据。

## 任务 3：聚合接口与权限测试

**文件：** 新增 `shared/home-highlights.ts`、`server/home-highlights.ts`、`server/home-highlights.test.ts`；修改 `server/app.ts`；回归 `server/discovery.test.ts`。

1. 写失败测试：匿名 `401`，有效登录返回三个独立有序列表；用至少六个有资格的样例及一个高分不合格样例证明先过滤、再排序、再取前 5。覆盖同比较值、零计数、合法 `archived`、无法读取、无台账、私有、首次待审、下架、更新送审保留旧快照、Star 已取消和最后核验前可见性变化。断言响应中没有被排除仓库的名称、ID、统计数或其他元数据。
2. 运行 `npx tsx --test server/home-highlights.test.ts server/discovery.test.ts`。预期新增接口和排序断言先失败，既有 discovery 用例通过。
3. 注册 `GET /api/portal/v1/discovery/home-highlights`。从台账候选出发，使用 `adapter.repo(identity, id)` 读取经治理和当前访问者授权的仓库元数据与 `stars`；批次并发受限，响应前重核即将返回的公开仓库与会话。确认无权时过滤；上游超时/不可用返回明确错误，不能悄悄用首批候选冒充全榜。禁止跨用户缓存已授权的结果；用独立请求和现有 `no-store`。能力随现有发布治理启用；未配置发布台账/演示环境不混入正式排行榜。

```ts
export interface HighlightRepository {
  id: number;
  owner: string;
  name: string;
  commit: string;
}

export interface HomeHighlights {
  recommended: Array<HighlightRepository & { approvedAt: string }>;
  mostStarred: Array<HighlightRepository & { stars: number }>;
  mostDownloaded: Array<HighlightRepository & { downloads: number }>;
}
```

4. 复跑第 2 步，预期全部通过。检查个人 `/discovery/leaderboard` 接口未改。实现阶段提交 `feat: return campus repository home highlights`。

后端检查点（2026-12-03）：任务 1–3 的六个专项测试文件共 33 项通过，`npm run build` 通过。隔离的 `28.2.0+whu-publication.1` Gitea 实测普通阅读者只能下载已发布快照；门户 ZIP 解压内容吻合并计 1，直接 Gitea ZIP 不计；真实收藏、取消收藏后回读到榜单变化。未接首页，未跑三仓端到端签收，未操作生产。

## 任务 4：接登录首页与回归

**文件：** 新增 `src/HomeHighlights.tsx`、`src/home-highlights.css`、`tests/browser/home-highlights.spec.ts`；修改 `src/App.tsx`、`src/RepositoryStar.tsx`；回归 `tests/browser/workbench.spec.ts`、`tests/browser/discovery.spec.ts`、`tests/browser/navigation-reading.spec.ts`。

1. 写失败用例：文档协作是新账号默认模式，切换代码协作后两种首页均有三个块；`/projects` 不出现榜单；单次导航直达仓库代码页；`390 px` 下不横溢；测试空、加载中、失败重试，以及从仓库收藏/取消收藏后回首页的刷新。下载后用真实测试或夹具更新接口数据，验证返回首页或手动刷新读到已入库的计数，不做前端乐观 +1。
2. 运行 `npx playwright test tests/browser/home-highlights.spec.ts --reporter=list`，预期新增断言先失败。测试使用受控 API 夹具区分 UI 检查和真实操作签收；确认本地端口未被其他项目实例占用。
3. 在 `App.tsx` 的已登录 `/` 路由复用 `HomeHighlights`、沿用现有发布能力判断，不挂到同时被 `/projects` 复用的 `Workbench` 通用分支中。用按当前用户分区的查询键 `['home-highlights', userId]`，返回页面重新读取；失败时显示重试并隐藏失效数据。视觉复用现有工作台排版和状态，三个模块只增加一条聚合请求，不阻塞原板块；不从前端打三次数据请求。正常 Star mutation 成功后失效对应新查询键。条目链接使用 `/repo/<id>?view=code&ref=<publishedSha>`，不改变用户工作台偏好；下载榜说明明确不计 Git clone。
4. 运行 `npx playwright test tests/browser/home-highlights.spec.ts tests/browser/workbench.spec.ts tests/browser/discovery.spec.ts tests/browser/navigation-reading.spec.ts --reporter=list`，预期新增和相邻回归通过。运行 `npm run build` 和 `npm test`；记录真实失败，不把已有失败当作通过。实现阶段提交 `feat: show repository highlights on signed-in home`。

## 任务 5：隔离证据与最终签收

**文件：** 更新 `docs/user-guide.md` 对应首页与下载说明；新增 `docs/testing/task-03-home-highlights-acceptance.md` 记录环境、精确提交、账号角色、仓库 ID、预期和实测结果。不在证据文件里放凭据、真实邮箱或内部下载内容。

1. 在隔离真实 OAuth/Gitea 环境以正常审核路径准备 A、B、C 三个已发布仓库，终审顺序 A→B→C，各仓一份能辨别版本的样例文件；另备首次待审、私有和下架反例。参照 `scripts/verify-discovery-local.mjs` 的真实 Star/OAuth 操作，不用其直接造公开仓库的方式代替发布。确认三个正例和反例都是批准使用的样本。
2. 初始样例做出 Star A/B/C 为 2/1/0，ZIP A/B/C 为 1/0/2。预期推荐 C/B/A，收藏 A/B，下载 C/A。取消 A 的两个 Star 后收藏榜剩 B；再下载 B 两次验证与 C 同分时按仓库 ID 升序。做一次直接 clone、一次原生 ZIP 及一次中止的门户传输，确认门户计数不变。记录每步响应、页面数据和实际解压结果；用非管理员从首页点击进入仓库。
3. 在隔离环境让 A 发起更新，确认终审并实际发布前仍指向旧提交且不泄露候选；随后下架一个已有高计数的样本，刷新后三个列表均不出现该仓，恢复成功后允许带原计数重新入选。两种工作台分别复测；记录新增请求数量和是否阻塞原有首页，不把本包抽样当作任务 05 的校园网性能签收。
4. 确认受保护 SQLite 的备份/恢复包括新增计数表。发布前记录回退目标为上一生产版本；回退代码时保留向前兼容的计数表，不清零、不覆盖现有审核台账。
5. 由团队在同一 `main`、同一生产部署提交及同一套演示数据上做最终验收。操作仅限约定账户和仓库，使用实际 Star 与 ZIP 下载，不写入伪造计数。逐项标记「通过 / 待补证 / 未通过」；只有生产实测结果可作为正式签收，未安排的生产写入保持「待补证」。实现阶段提交 `docs: record task 03 operating and acceptance steps`。
