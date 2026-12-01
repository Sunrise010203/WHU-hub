# “珞珈开源”榜题评分细则整改待办方案（WHU-hub）

> **基线来源**：2026-12-01 对线上环境 `https://whu-hub.cn`（`https://hub.whu-hub.cn/` + `https://git.whu-hub.cn/`）及仓库 `e:\WHU-hub\repository` 的全流程实测核验。  
> **当前实测估分**：**59.5 / 100**（补齐双账号越权与校外邮箱注册实证前，可观测上限约 **64.5–67.5 / 100**）。  
> **整改目标**：按《“珞珈开源”榜题成果评分细则》逐条闭环，确保门户内可直接操作、零 503 阻塞、性能与文档全面达标，冲击 **95–100 / 100**（另加教学/揭榜/Pages/AI 附加分）。

---

## 0. 总览与分值追赶路线图

| 优先级 | 任务范围 | 对应评分点 | 预计可挽回分值 | 核心目标 |
|---|---|---|---|---|
| **P0** | T-01 ～ T-02 | 评分点 4、评分点 1 | **+17.0 分** | 补齐四环节“代码发布审核流程链条”；闭环 `@whu.edu.cn` 校内邮箱验证或武大统一身份认证 |
| **P1** | T-03 ～ T-09 | 评分点 2、3、5、6、9 | **+11.5 分** | 补齐简介必填与许可证、ZIP 压缩包上传、在线编辑、Java/C++ 高亮、多维筛选、仓库页 Star、生产开关与 503 治理 |
| **P2** | T-10 ～ T-12 | 评分点 7、8、9 | **+10.0 分** | 角色菜单区分与管理员禁用/下架后台、三账号越权实测、仓库/代码页加载提速至 ≤ 3s、修复 UI 遮挡 |
| **P3** | T-13 ～ T-15 | 评分点 10 | **+3.0 分** | 整合线上用户手册、独立系统架构说明文档、评委可复现部署指南 |
| **合计** | **15 项任务** | **10 项全覆盖** | **+41.5 分** | 从 **59.5** 提升至 **95–100 分** |

---

## 1. P0：决定性失分项（优先攻坚，+17 分）

### T-01 补齐四环节“代码发布审核流程链条”（评分点 4，+10 分）
- **现状问题**：
  - 门户当前仅有基于 Git 分支的 PR“修改审核”，且在 `gitea` 模式下 [Collaboration.tsx](file:///e:/WHU-hub/repository/src/Collaboration.tsx#L211) 明确提示`门户暂不支持提交审核`，无法在门户内批准/驳回。
  - 全站缺少评分细则要求的**“提交申请 → 待审核 → 审核通过或驳回 → 公开发布”**四环节发布审核流程，未过审内容无专门审核发布闸门，也无审核进度条/时间线与按仓库查询的长期审核台账。
- **改造任务**：
  - [ ] **后端数据模型与状态机**（建议新增 `server/publish-review-store.ts` 与 `server/publish-review-routes.ts`）：
    - 在门户持久化 SQLite 中新建表：`publish_reviews`（`id`, `repo_id`, `applicant_id`, `applicant_login`, `commit_sha`, `status`: `'draft' | 'pending' | 'approved' | 'rejected' | 'published'`, `reviewer_id`, `reviewer_login`, `decision_note`, `submitted_at`, `reviewed_at`, `published_at`）与 `publish_review_events`（每步流转事件留痕，长期只增不删）。
    - **未过审隔离策略**：待审核或被驳回期间，通过 Gitea API 保持仓库 `private: true`（仅作者与指定审核员可见，其他普通校内用户不可见）；审核员通过并执行“公开发布”后，自动将仓库切换为 `private: false`（`campus` 全校可见）并固化本次过审 `commit_sha`。
    - **驳回强制意见**：`POST /api/portal/v1/repos/:id/publish-reviews/:reviewId/decision` 在 `decision === 'rejected'` 时，服务端强制校验 `comment.trim().length > 0`（否则返回 `400`）。
    - **按仓库查询台账**：提供 `GET /api/portal/v1/repos/:id/publish-reviews` 返回该仓库全部历史审核记录（审核人、处理时间、结论、意见）。
  - [ ] **前端审核时间线与工作台**（建议新增 `src/PublishReview.tsx`，并在 [App.tsx](file:///e:/WHU-hub/repository/src/App.tsx) 与 [RepositoryNav.tsx](file:///e:/WHU-hub/repository/src/RepositoryNav.tsx) 挂载 `/repo/:id/publish-review`）：
    - **提交者视图**：展示四阶段横向进度条/时间线（① 提交申请 → ② 待审核 → ③ 审核通过/驳回 → ④ 公开发布），每个节点显示处理人、处理时间及当前状态；若被驳回，突出显示驳回意见并提供“修改后重新提交申请”按钮。
    - **审核员视图**（整合进 `/reviews` 审核队列）：支持一键查看待审核仓库代码快照、选择“审核通过并公开发布”或“驳回（驳回意见文本框 `required`）”。
    - **按仓库查询历史**：在仓库“发布审核”页下方展示完整审核记录列表（审核人、时间、结论、意见）。
  - [ ] **（可选增强）**：核查是否同步在配置允许时开放门户 PR 审核提交能力，避免 PR 页面出现“门户暂不支持提交审核”提示影响评审观感。
- **验收标准**：
  - [ ] 提交申请后仓库处于“待审核”，非作者/非审核员的第三账号在 `/explore` 与 `/repo/:id` 看不到该内容。
  - [ ] 页面清晰展示四环节进度条/时间线及各节点处理人、时间。
  - [ ] 审核员不填意见点击驳回被拦截；填写意见驳回后，提交者可查看意见并修改重提；再次通过后状态变为“公开发布”，其他校内用户可读。
  - [ ] 同一仓库多次审核记录长期保留并可按仓库检索查看。

---

### T-02 校内身份认证与准入闭环（评分点 1，+7 分）
- **现状问题**：
  - 门户未接入武汉大学统一身份认证（`/help?topic=access` 明确标注“学校统一身份认证尚未接入”）。
  - `https://git.whu-hub.cn/user/sign_up` 页面未展示 `@whu.edu.cn` 邮箱域名限制与邮箱验证要求提示。
- **改造任务**：
  - [ ] **路线选择（二选一，推荐先落实 B 确保 100% 可演示，有校方条件再接 A）**：
    - **方案 A（校内统一身份认证）**：在 Gitea 接入武汉大学 CAS / OIDC 外部认证源，在门户登录页提供明确的“武汉大学统一身份认证登录”入口并移除“尚未接入”说明。
    - **方案 B（`@whu.edu.cn` 校内邮箱验证，评分细则明确认可）**：
      1. 配置 Gitea `app.ini` `[service]`：`REGISTER_EMAIL_CONFIRM = true`、`ENABLE_NOTIFY_MAIL = true`、`EMAIL_DOMAIN_ALLOWLIST = whu.edu.cn`（配置真实可用的学校/企业 SMTP 发信服务）。
      2. 在 Gitea 自定义模板（`ops/gitea-custom/`）及门户 `/help?topic=access` 明确提示：“仅限 `@whu.edu.cn` 武汉大学校内邮箱注册，需完成邮箱验证码/激活链接验证”。
      3. 确保使用校外邮箱（如 `test@gmail.com`、`test@qq.com`）注册及未验证账号登录时，系统直接拒绝并给出清晰的中文错误提示。
  - [ ] **（如采用方案 B）清理旧表述**：更新 [App.tsx](file:///e:/WHU-hub/repository/src/App.tsx#L83) 与 [help.md](file:///e:/WHU-hub/repository/docs/help.md#L20) 中“学校统一身份认证尚未接入”的免责文案，改为真实准入说明。
- **验收标准**：
  - [ ] 使用 `@whu.edu.cn` 邮箱可正常完成验证并登录（或通过校内统一认证登录）。
  - [ ] 现场以校外邮箱（如 `outside@example.com`）测试注册，以及使用未激活/校外账号测试登录，均被明确拒绝并显示清晰文字提示。
  - [ ] 未登录访问仓库页、文件页、ZIP 下载链接均被拦截并跳转登录页（已在本次实测通过，需保持回归通过）。

---

## 2. P1：高性价比门户功能补齐与生产开关治理（+11.5 分）

### T-03 补齐新建仓库表单（简介必填 + 开源许可证）（评分点 2.(1)，+2 分）
- **现状问题**：[Collaboration.tsx](file:///e:/WHU-hub/repository/src/Collaboration.tsx#L54-L76) 中`项目说明`非必填（实测空简介直接创建成功），且缺少开源许可证（License）下拉选择。
- **改造任务**：
  - [ ] 修改 [contracts.ts](file:///e:/WHU-hub/repository/shared/contracts.ts) 的 `RepoInput` 增加 `license?: string`。
  - [ ] 修改 [Collaboration.tsx](file:///e:/WHU-hub/repository/src/Collaboration.tsx#L54-L76)：
    - 将`项目说明`设为必填（添加 `required` 与非空校验及错误摘要提示）。
    - 增加`开源许可证`选择器（支持如 `MIT`、`Apache-2.0`、`GPL-3.0`、`BSD-3-Clause`、`MulanPSL-2.0`、`暂不选择/无` 等常用许可证）。
  - [ ] 修改 [collaboration.ts](file:///e:/WHU-hub/repository/server/collaboration.ts#L75) 的 `createRepo`：校验 `description.trim().length > 0`，并在向 Gitea `POST /api/v1/user/repos` 建库时透传 `license`（搭配 `auto_init: true` 自动生成 `LICENSE` 文件），在仓库信息接口中回显所选许可证。
- **验收标准**：新建仓库不填名称或简介时前端与后端均拦截提示；选择 `MIT` 等许可证建库后，仓库根目录自动生成对应 `LICENSE` 文件并展示。

### T-04 网页上传支持 ZIP 压缩包解压发布（评分点 2.(3)，+1 分）
- **现状问题**：在 `/repo/:id/upload` 选择 `.zip` 压缩包会被 [WebUpload.tsx](file:///e:/WHU-hub/repository/src/WebUpload.tsx) / [web-upload-data.ts](file:///e:/WHU-hub/repository/src/web-upload-data.ts) 报错 `不是 UTF-8 文本` 而拒绝。
- **改造任务**：
  - [ ] 复用 [package.json](file:///e:/WHU-hub/repository/package.json) 中已安装的 `yauzl` 解压库，在服务端新增受限 ZIP 解析/上传接口（如 `POST /api/portal/v1/repos/:id/upload-zip`）或在前端接入浏览器端安全解压预检：
    - 严格校验路径穿越（禁止 `..`、绝对路径、符号链接）、单包体积上限、解压后文件数与总字节上限。
    - 解压出项目文件树并走现有的差异预览与二次确认提交流水线，写入目标分支。
  - [ ] 在 [WebUpload.tsx](file:///e:/WHU-hub/repository/src/WebUpload.tsx) UI 中明确支持“选择文件 / 文件夹 / `.zip` 压缩包”三种上传模式，并处理空仓库首次上传（允许在初始化空仓库或通过上传初始化首个提交）。
- **验收标准**：在网页端上传一个包含多级目录与源码文件的 `.zip` 压缩包，预览文件清单后确认提交，仓库主页立即显示解压后的目录结构与文件内容。

### T-05 补齐网页在线代码编辑能力（评分点 3.(1)，+1 分）
- **现状问题**：门户 [FileViewer.tsx](file:///e:/WHU-hub/repository/src/FileViewer.tsx) 为纯只读浏览（`只读浏览`），在线编辑必须跳转到原生 Gitea。
- **改造任务**：
  - [ ] 在 [FileViewer.tsx](file:///e:/WHU-hub/repository/src/FileViewer.tsx) 工具栏中，当用户拥有 `repo.permissions.write`、仓库未归档、且文件为可预览文本文件时，提供`在线编辑`按钮。
  - [ ] 点击后进入等宽文本编辑态，填写提交说明（默认如 `Update <path>`）并复用现有的网页变更提交接口（`web-changes`）提交到当前分支，成功后立即刷新文件 SHA 与页面内容。
- **验收标准**：有写权限的用户在门户代码阅读页点击编辑某源码文件并保存提交后，页面立即显示新内容并生成新的提交记录。

### T-06 启用生产环境分支/Tag/Release 开关并治理 503 接口（评分点 3.(4) + 9.(1)，+2.5 分）
- **现状问题**：线上生产环境未开启相关开关，导致在 `/repo/:id/refs` 创建分支/Tag 返回 **HTTP 503**（`当前环境未开放真实版本创建。`），访问 `/repo/:id/releases` 返回 **HTTP 503**（`当前环境未开放版本发布模块。`），`/subscription`、`/notifications` 等也返回 503。
- **改造任务**：
  - [ ] 在生产环境配置文件中核验并开启评分必需能力开关（配合 [ops/production.env.example](file:///e:/WHU-hub/repository/ops/production.env.example)）：
    - `WEB_WRITE_ENABLED=true`
    - `WEB_REFS_ENABLED=true` 与 `WEB_REF_MANAGEMENT_ENABLED=true`
    - `WEB_RELEASES_ENABLED=true`、`WEB_RELEASE_PUBLISH_ENABLED=true`
    - `WEB_FORKS_ENABLED=true`
    - `WEB_SUBSCRIPTIONS_ENABLED=true`、`WEB_NOTIFICATIONS_ENABLED=true`、`WEB_NOTIFICATION_COUNT_ENABLED=true`
    - `WEB_ISSUE_LABELS_ENABLED=true`、`WEB_ISSUE_ASSIGNEES_ENABLED=true`、`WEB_ISSUE_MILESTONES_ENABLED=true`
  - [ ] **开关与前端入口联动**：在 `/api/portal/v1/me` 的 `collaborationFeatures` 中完整下发各项能力启用状态；对于确定不启用的高级特性（如归档、项目举报等），前端直接隐藏或禁用入口，**杜绝页面正常浏览过程中主动发出返回 503 的背景请求**（如每次打开仓库页自动请求的 `/subscription`）。
- **验收标准**：门户内可直接创建并切换分支、创建 Tag 与发布 Release；全站正常点击操作无 HTTP 503 报错提示。

### T-07 补齐代码语法高亮语言映射（Java / C / C++）（评分点 5.(1)，+1 分）
- **现状问题**：实测 Python/JS/Go 高亮正常，但 `samples/Main.java` 与 `samples/calc.cpp` 无高亮，原因是 [FileViewer.tsx](file:///e:/WHU-hub/repository/src/FileViewer.tsx#L53) 的 `langMap` 缺少 `java`、`cpp`、`c` 映射。
- **改造任务**：
  - [ ] 扩展 [FileViewer.tsx](file:///e:/WHU-hub/repository/src/FileViewer.tsx#L53) 的 `langMap`（及前端语言后缀识别回退逻辑），补充：`java: 'java'`、`c: 'c'`、`cpp: 'cpp'`、`'c++': 'cpp'`、`'objective-c': 'objective-c'`、`csharp: 'csharp'`、`php: 'php'`、`ruby: 'ruby'`、`kotlin: 'kotlin'`、`swift: 'swift'`、`sql: 'sql'`、`xml: 'xml'`、`toml: 'toml'`、`ini: 'ini'`。
  - [ ] 当上游 Gitea 返回的 `file.language` 为空或 `'Text'` 时，按文件扩展名（`.java`、`.cpp`、`.c`、`.h`、`.py`、`.js`、`.ts`、`.go` 等）在前端或 [gitea.ts](file:///e:/WHU-hub/repository/server/gitea.ts) 补全语言标识。
- **验收标准**：在门户打开 `.py`、`.java`、`.c`/`.cpp`、`.js`、`.go` 文件时，均显示行号并渲染彩色语法高亮 Token。

### T-08 探索页多维筛选（编程语言 / 主题标签 / 所属学院）与语言展示修复（评分点 5.(3)，+2 分）
- **现状问题**：`/explore` 卡片语言全部显示为 `Text`，且 [RepositorySearch.tsx](file:///e:/WHU-hub/repository/src/RepositorySearch.tsx) 与 [discovery-options.ts](file:///e:/WHU-hub/repository/server/discovery-options.ts) 仅支持按`全部 / 我创建的 / 我的收藏`筛选，缺少编程语言、主题标签、所属学院筛选。
- **改造任务**：
  - [ ] **修复仓库语言识别**：排查 [gitea.ts](file:///e:/WHU-hub/repository/server/gitea.ts#L140) 为何在列表/详情返回 `language: 'Text'`（Gitea 搜索/列表接口有时需拉取语言统计或回退语言字段），确保 `Python`、`Java`、`C++`、`JavaScript`、`Go` 等真实主语言正常展示。
  - [ ] **增加所属学院与主题标签支持**：
    - 在新建仓库与项目设置表单增加`所属学院`下拉框（如：计算机学院、网络空间安全学院、软件工程系、测绘遥感、电子信息、其他院系）与`主题标签`输入（同步写入 Gitea repository topics，如学院前缀 `college-cs` 或独立元数据表）。
  - [ ] **扩展检索筛选接口与 UI**：
    - 更新 [discovery-options.ts](file:///e:/WHU-hub/repository/server/discovery-options.ts)、[app.ts](file:///e:/WHU-hub/repository/server/app.ts) 的 `GET /api/portal/v1/repos` 支持 `language`、`topic`、`college` 查询参数。
    - 更新 [RepositorySearch.tsx](file:///e:/WHU-hub/repository/src/RepositorySearch.tsx) 增加编程语言、主题标签、所属学院筛选控件及清除筛选动作。
- **验收标准**：在 `/explore` 分别按编程语言（如 Python）、主题标签或所属学院筛选时，结果准确匹配且可组合关键字搜索。

### T-09 仓库主页增加 Star 收藏按钮与实时计数（评分点 6.(4)，+1 分）
- **现状问题**：`/explore` 卡片与 `/leaderboard` 可显示 Star 数，但仓库主页 `/repo/:id` 仅提供 `Watch · 关注项目`，没有 Star 收藏按钮和收藏数显示。
- **改造任务**：
  - [ ] 后端在 `server/` 新增 Star 读写路由（代理 Gitea `GET/PUT/DELETE /api/v1/user/starred/{owner}/{repo}` 并刷新返回最新 `stars` 数量与 `starred: boolean` 状态）。
  - [ ] 在 [App.tsx](file:///e:/WHU-hub/repository/src/App.tsx#L315-L339) 与 [Collaboration.tsx](file:///e:/WHU-hub/repository/src/Collaboration.tsx#L86) 的 `.repo-heading-actions` 区域增加可点击的 `收藏 / 已收藏 (Star · N)` 按钮，点击后即时更新计数并同步失效 `/explore`、`/leaderboard` 查询缓存。
- **验收标准**：在仓库主页可直接点击收藏/取消收藏，页面立即显示更新后的收藏状态与收藏总数，并反映在列表与排行榜中。

---

## 3. P2：角色权限后台、性能 ≤3s 与 UI 细节修复（+10 分）

### T-10 平台管理员后台（禁用账号、下架仓库）与三类角色菜单区分（评分点 7.(1)/(3)/(4)，+6 分）
- **现状问题**：
  - `/api/portal/v1/me` 未区分普通用户与审核员/管理员身份，门户无审核员与平台管理员专属导航；
  - 门户无管理员“禁用账号、下架仓库”后台（`/moderation/project-reports` 仅覆盖举报流转且当前未开启）；
  - 本次仅使用单账号实测，缺少“普通用户无写权限推送被拒绝”的现场多账号测试验证。
- **改造任务**：
  - [ ] **明确三类角色标识与菜单区分**：
    - 在 `/api/portal/v1/me` 返回 `roles: { isAdmin: boolean; isReviewer: boolean }`（基于 Gitea `user.is_admin` 与受控配置 `CAMPUS_REVIEWER_LOGINS`）。
    - 在 [App.tsx](file:///e:/WHU-hub/repository/src/App.tsx) 左侧导航根据角色差异化展示菜单：普通用户（工作台/我的项目/校内分享）、仓库所有者（项目内成员管理与设置）、审核员/管理员（`审核工作台`、管理员专属`平台管理后台`）。
  - [ ] **实现平台管理员后台（`/admin`）**：
    - 仅 `isAdmin === true` 可访问（后端所有 `/api/portal/v1/admin/*` 路由严格校验管理员身份 + CSRF + 审计日志）。
    - **禁用/启用账号**：列出平台用户，支持一键禁用账号（调用 Gitea 管理接口设 `active: false` 并立即吊销其门户会话与令牌，被禁用账号登录与 Git 操作均被拒绝）。
    - **下架/恢复仓库**：列出全校仓库，支持填写下架原因并执行下架（设为私有归档或门户下架黑名单拦截访问，仓库页显示已下架提示，从 `/explore` 与搜索结果移除）。
  - [ ] **准备评审演示三类测试账号并复测越权**：
    - 提前准备 3 个测试账号：`student-owner`（仓库所有者）、`student-readonly`（被赋予只读权限 / 非成员）、`platform-admin`（审核员/平台管理员）。
    - 现场执行：`student-readonly` 尝试向 `student-owner` 的仓库 `git push` 及访问 `/settings` 修改设置，确认均被系统明确拒绝。
- **验收标准**：三类角色登录后侧栏菜单与可执行操作明显不同；只读/非成员推送与改配置被拒；管理员可在后台直接禁用账号与下架仓库并立即生效。

### T-11 首屏/仓库页/代码页加载时间优化至 ≤ 3 秒（评分点 9.(2)，+3 分）
- **现状问题**：实测首次打开落地页约 **4.28s**，仓库主页 `/repo/7` 完整渲染耗时 **5.35s**，代码文件页 `samples/hello.py` 耗时 **4.27s**，均超出“不超过 3 秒”要求。
- **改造任务**：
  - [ ] **服务端接口合并与并行化**：
    - 检查 `/repo/:id` 首屏瀑布流（当前依次请求 `/me` → `/repos/:id` → `/tree` → `/file?path=README.md` → `/refs` → `/subscription`），新增聚合读取接口（如 `GET /api/portal/v1/repos/:id/overview` 在服务端并行请求 Gitea 元数据、默认分支根目录树与 README 内容）或开启 HTTP/2 + Keep-Alive 复用门户到 Gitea 的连接池，消除多次串联 RTT。
    - 禁用状态下停止前端发起必败的 `/subscription` 请求。
  - [ ] **前端构建产物与 Shiki 按需优化**：
    - 检查 [vite.config.ts](file:///e:/WHU-hub/repository/vite.config.ts) 与 Chrome DevTools Network 瀑布图：将 `shiki` 的语言包与主题拆分为按需动态导入（`shiki/bundle/web` 或精细化 `createHighlighterCore` 仅预加载常用语言，避免首屏加载全量 Shiki chunk 阻塞 2+ 秒）。
  - [ ] **反向代理与静态资源缓存**：
    - 在生产 Caddy 配置开启 `encode zstd gzip`，为 `/assets/*` 哈希静态资源设置长期 `Cache-Control: public, max-age=31536000, immutable`。
- **验收标准**：在校园网或同等公网环境下多次实测（含清空缓存与常规访问），首页、仓库主页、代码文件页从发起导航到核心内容渲染完成均 **≤ 3.0 秒**。

### T-12 修复前端遮挡与弹窗裁切缺陷（评分点 8.(1)，+1 分）
- **现状问题**：实测发现文件树底部提示条 `div.tree-bottom` 遮挡下方的文件条目点击（如 `samples/hello.py`、`samples/main.go`）；`克隆 / 下载` 下拉层在标准视口下左侧按钮被侧栏裁切；`更多` 项目导航菜单底部条目与下方工具栏存在 z-index 重叠。
- **改造任务**：
  - [ ] 修复文件树样式（检查 `src/styles.css` / `src/reader.css`）：确保 `.tree-list` 为独立可滚动 flex 子项（`flex: 1; min-height: 0; overflow-y: auto`），`div.tree-bottom` 固定处于底部 flex 流而不覆盖 `.tree-list` 内容。
  - [ ] 修复下拉弹层定位与层级：提高 `.repository-download-menu` 与 `.repo-more-links` 的 `z-index`（高于工具栏与树容器），并根据触发按钮相对视口位置自适应左/右对齐，防止被左侧全局导航栏裁切。
- **验收标准**：展开包含 10+ 文件的目录树，逐个点击最底部文件均不被遮挡；`克隆 / 下载` 与 `更多` 下拉菜单所有按钮均完整可见、可点击。

---

## 4. P3：交付材料与验收演练（+3 分）

### T-13 整合线上用户使用手册（评分点 10.(3)，+1 分）
- **现状问题**：[user-guide.md](file:///e:/WHU-hub/repository/docs/user-guide.md) 仍偏重本地 `127.0.0.1:4180/4280` 演示，缺少面向线上 `https://whu-hub.cn` 的注册登录、发布审核四环节操作指引。
- **改造任务**：
  - [ ] 更新 [user-guide.md](file:///e:/WHU-hub/repository/docs/user-guide.md)（并与 [help.md](file:///e:/WHU-hub/repository/docs/help.md) 保持一致），专门设立线上环境完整操作章节，逐一图文/步骤覆盖评分要求的全部四项核心操作：
    1. **注册与登录**（`@whu.edu.cn` 邮箱注册/验证或统一身份认证入口）；
    2. **发布代码**（新建仓库必填信息与许可证、Git HTTPS/SSH 推送、网页文件/ZIP 上传）；
    3. **更新代码**（网页在线编辑、`git push`、查看提交历史与任意两次提交 Diff、创建分支/Tag/Release）；
    4. **提交审核**（提交发布审核申请、查看进度条/时间线、查看驳回意见修改重提、审核通过公开发布）。

### T-14 编写独立系统架构说明文档（评分点 10.(4)，+1 分）
- **现状问题**：技术栈、前后端模块与 SQLite/Gitea 数据结构分散在多个研发文档中，缺少面向评委的一份集中架构文档。
- **改造任务**：
  - [ ] 新建 `docs/architecture.md`，完整包含评分细则要求的三大部分：
    1. **技术选型**：前端（React 19 + TypeScript + Vite + TanStack Query + Shiki + Lucide）、后端门户网关（Node.js 22+ + Fastify 5 + SQLite）、Git 底层引擎（Gitea 28.2）、反向代理与 HTTPS（Caddy）。
    2. **模块划分**：绘制 Mermaid 整体系统架构图与核心时序图（认证授权流、发布审核流、Git/Portal 双通道权限校验），列出前后端核心目录与模块职责表。
    3. **数据库设计**：梳理 Gitea 核心业务数据（用户/仓库/协作者/Issue/PR/Commit）与门户独立 SQLite 数据库表（安全审计、发布审核记录、教学作业、Pages 静态托管、项目举报等），给出核心表字段清单与 ER 关系图。

### T-15 整理评委可一键复现的部署交付说明（评分点 10.(2)，+1 分）
- **现状问题**：当前部署文档分布在 [operations.md](file:///e:/WHU-hub/repository/docs/operations.md)、[production-operations.md](file:///e:/WHU-hub/repository/docs/production-operations.md) 和 [c-runtime-operations-20261112.md](file:///e:/WHU-hub/repository/docs/c-runtime-operations-20261112.md)，偏重生产安全约束，评委按文档从零搭建门槛偏高。
- **改造任务**：
  - [ ] 新建 `docs/deployment-guide.md`（并在根目录 [README.md](file:///e:/WHU-hub/repository/README.md) 顶部显式链接），提供面向评委评审复现的**端到端部署手册**：
    - 环境前置要求（Node.js ≥ 22.13、Git、Docker / Compose）；
    - 一套可直接运行的 Docker Compose（包含 Gitea + Portal + 可选 Caddy/本地测试配置）或清晰的本地一键启动步骤；
    - 最小必需 `.env` 与 Gitea OAuth/`@whu.edu.cn` 配置示例；
    - 启动后自检命令（`npm run build`、`npm test`、`/health`、`/ready`）。

---

## 5. 评审前终验核对清单（Pre-Defense Smoke Checklist）

完成上述开发与部署后，使用 **3 个测试账号**（`student-owner`、`student-readonly`、`platform-admin`）+ **1 个校外测试邮箱**，在 `https://whu-hub.cn` 完整执行一遍以下验收：

- [ ] **准入拦截**：未登录访问仓库/代码/ZIP 下载跳登录；校外邮箱注册与登录被拒且提示明确；`@whu.edu.cn` 账号正常登录。
- [ ] **发布与更新**：门户建库（简介必填 + 选 MIT 许可证）、Git push、网页上传 `.zip` 解压发布、在线编辑代码、查看提交历史及任意两提交 Diff、创建分支/Tag/Release 全程在门户跑通。
- [ ] **四环节审核链**：提交发布审核（未过审第三账号不可见）→ 进度条/时间线显示处理人/时间 → 驳回（不填意见被拦截，填意见后可重提）→ 审核通过公开发布 → 按仓库可查完整历史审核记录。
- [ ] **浏览与协作**：Python / Java / C++ / JS / Go 均带行号与语法高亮；按语言/标签/学院筛选准确；Issue 增评关、PR 建审并、Fork、仓库主页 Star 点赞计数均正常。
- [ ] **权限与管理**：三角色菜单区分明确；`student-readonly` 越权推送/改设置被拒；`platform-admin` 后台成功禁用测试账号并下架测试仓库。
- [ ] **性能与安全**：`1920×1080` 与 `1366×768` 无横向滚动条、无遮挡、无 503；首页/仓库主页/代码页加载均 ≤ 3 秒；SQL 注入与 XSS 测试无异常且脚本不执行。
- [ ] **交付文档**：源代码、复现部署文档、用户手册（四项操作全覆盖）、系统架构说明（技术选型/模块/数据库全覆盖）齐全就绪。
