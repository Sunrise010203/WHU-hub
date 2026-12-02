# 珞珈代码系统架构

本说明随主分支维护。功能是否在目标环境启用，以部署配置及[验收索引](testing/task-06-docs-acceptance.md)为准。

| 层 | 技术和职责 |
| --- | --- |
| 浏览器 | React 19.3.1、TypeScript 7.0.2、Vite 8.3.5、TanStack Query 5.105.0、Shiki 4.5.0、Lucide。依赖版本以仓库锁文件为准。 |
| 门户 | Node.js ≥22.13 和 Fastify 5.12.7。负责门户会话、权限复核、页面 API、业务状态和审计；使用内置 SQLite 保存门户业务数据。 |
| Git 服务 | Gitea 保存原生账号、仓库、协作者、Issue 和 PR。隔离启动脚本固定 Gitea 28.2.0。首次公开审核的跨通道保护需要第 ③、⑤ 包核验目标实例的原生策略能力。 |
| 入口及存储 | 线上反向代理为 Caddy，负责 HTTPS 及门户、Git、Pages 三个来源的路由。Gitea 使用目标环境配置的数据库，并把代码存为 Git 对象。 |

```mermaid
flowchart LR
  U["浏览器、Git 客户端"] --> C["Caddy / HTTPS"]
  C --> P["门户：React + Fastify"]
  C --> G["独立 Gitea 入口"]
  C --> S["独立 Pages 来源"]
  P -->|"OAuth 与原生 API"| G
  P --> DB["门户 SQLite 业务库"]
  G --> GD["Gitea 业务数据库"]
  G --> O["Git 对象、引用与附件"]
  S -->|"读取可公开的部署"| DB
```

## 仓库首页和代码页读取

登录后，浏览器并行请求仓库信息及 `GET /api/portal/v1/repos/:id/browse`。浏览接口先按当前会话核对访问权，在服务端解析默认分支或指定版本，再以同一提交读取目录和首个预览文件。根目录中的文件复用已有目录记录。首次直接打开子目录文件时，其父目录与根目录并行读取。页面把地址固定为提交号时复用本次目录结果。后续切换文件或展开目录仍分别通过带权限检查的 `/file` 和 `/tree` 读取。

浏览接口按现有 API 规则返回 `Cache-Control: no-store, private`。文件预览失败时仍能显示可读目录，独立文件接口继续提供该文件的错误及重试状态。[请求数与登录态实测](testing/repository-reading-p1.md)

## 核心模块及请求流程

| 模块 | 实际代码 | 输入和输出 |
| --- | --- | --- |
| 入口与用户界面 | `src/App.tsx`、`src/HelpPage.tsx`、`src/Collaboration.tsx` | 双工作台、项目入口、上传、文件审核；站内帮助从 `docs/help.md` 打包 |
| 认证与 Git 数据读取 | `server/app.ts`、`server/gitea.ts` | OAuth 交换、会话、按当前用户读取仓库和固定提交 |
| 文件协作 | `server/collaboration.ts`、`server/web-change-routes.ts`、`server/pr-reviewer-request-routes.ts` | 上传、版本读取、创建 PR 与请求审核分别确认 |
| 首次与后续校内发布 | `src/PublicationReview.tsx`、`server/publication-review-routes.ts`、`server/publication-review-store.ts` | 固定候选、审核决定、发布状态及事件 |
| 独立 Pages 来源 | `server/pages.ts`、`server/pages-service.ts`、`server/campus-store.ts` | 只服务获准部署的静态文件，存储包和启用版本 |

```mermaid
sequenceDiagram
  participant U as 浏览器
  participant P as 门户
  participant G as Gitea
  U->>P: 点击登录
  P-->>U: 转到 Gitea，带 state 与 PKCE
  U->>G: 登录并授权
  G-->>U: 带一次性代码回到门户
  U->>P: OAuth 回调
  P->>G: 核对后交换代码并读取账号
  P-->>U: 设置门户会话 Cookie
  U->>P: 请求项目或提交修改
  P->>G: 按当前账号复核仓库访问
  P-->>U: 返回获准数据或拒绝
```

```mermaid
sequenceDiagram
  participant O as 负责人
  participant P as 门户发布审核
  participant R as 审核员
  participant G as Gitea
  O->>P: 申请发布固定候选提交
  P->>G: 验证源仓、版本与原生策略
  P->>P: 保存待审状态和事件
  R->>P: 查看候选，填写意见或审核通过
  alt 驳回
    P-->>O: 返回意见，等待修改后重提
  else 通过
    R->>P: 确认公开发布审核版本
    P->>G: 重新核对候选与保护，执行发布
    P->>P: 记录发布或结果待核对
  end
```

```mermaid
sequenceDiagram
  participant U as 当前账号
  participant P as 门户网页及 API
  participant G as Gitea
  U->>P: 列表、固定文件或下载入口
  P->>G: 当前会话的仓库权限复核
  P-->>U: 返回获准数据或拒绝
  U->>G: 用户凭据直访 Git、raw、ZIP 或 SSH
  G->>G: 按当前原生权限与已部署策略判断
  G-->>U: 授权结果
```

直接访问 Gitea 由 Gitea 做授权。仅启用门户的审核队列并不能证明 Git 直连或下载也受相同策略限制。相关部署前置和证据在[发布审核运维说明](publication-governance-operations.md)。

## 核心数据与关系

```mermaid
erDiagram
  GITEA_USER ||--o{ GITEA_REPO : owns
  GITEA_USER ||--o{ GITEA_MEMBER : participates
  GITEA_REPO ||--o{ GITEA_MEMBER : grants
  GITEA_REPO ||--o{ GITEA_ISSUE : tracks
  GITEA_REPO ||--o{ GITEA_PR : reviews
  GITEA_REPO ||--o{ GIT_COMMIT : references
  GITEA_REPO ||--o{ PUBLISH_REVIEW : indexed
  GITEA_REPO ||--o{ PUBLISH_REVIEW_EVENT : indexed
  CAMPUS_TASK ||--o{ CAMPUS_SUBMISSION : receives
  CAMPUS_SUBMISSION ||--o{ CAMPUS_REVIEW : reviewed
  STATIC_SITE ||--o{ STATIC_DEPLOYMENT : history
  STATIC_DEPLOYMENT ||--o{ STATIC_FILE : contains
  PROJECT_REPORT ||--|{ PROJECT_REPORT_EVENT : records
```

图中的原生实体为逻辑模型。跨服务连线和 JSON 内的引用不代表数据库外键。Commit 的 SHA、目录树和正文来自 Git 对象，门户库保存引用和业务决定。

| 归属 | 实际实体与主要字段 |
| --- | --- |
| Gitea / Git | 用户 ID 与状态、仓库 ID 和所有者、协作者权限、Issue 仓内编号、PR 基线和来源、Git 提交 SHA 与 refs。底层表以目标 Gitea 的迁移为准。 |
| 门户发布库 | `publish_reviews(id,repo,status,candidate)`、`publish_review_events(id,repo,event)`，候选和事件正文为 JSON。下架、停用及管理员审计另存。 |
| 门户安全库 | `security_audit(id,repo,event,actor,sha,job,created,detail)`；任务及交付去重见 `server/security-store.ts`。 |
| 教学与 Pages 库 | `campus_tasks(id,teacher,kind,data)`、`campus_submissions(id,task,student,request,digest,data)`、`campus_reviews(id,submission,data)`、`static_sites(repo,active)`、`static_deployments(id,repo,data)`、`static_files(deployment,path,mime,bytes)`；另有来源及发布运行记录。 |
| 举报库 | `project_reports(id,repo,incarnation,reporter,status,version,...)`；`project_report_events(report,version,status,actor,note,created)`。内部备注只供有权角色查阅。 |

备份需覆盖门户持久库、配置和密钥，同时覆盖 Gitea 数据库、仓库对象、附件及实际使用的独立存储。SQLite 离线备份要停止写入并处理 WAL/SHM。先恢复到隔离目录，再检查健康状态和实际数据。手册见[部署与复现](deployment-guide.md)。
