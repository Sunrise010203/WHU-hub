# WHU-hub · 珞珈代码

WHU-hub 是面向武汉大学师生的代码与文档协作平台。在同一个项目里，团队可以托管 Git 仓库、管理任务、评审代码和文档，并按需要提交课程成果、申请校内分享或发布静态网站。

**项目官网：[hub.whu-hub.cn](https://hub.whu-hub.cn/)**

[站内帮助](https://hub.whu-hub.cn/help) · [师生使用指南](docs/user-guide.md) · [下载 VS Code 扩展（v0.23.2）](https://hub.whu-hub.cn/downloads/whuhub-native-workbench-preview-0.23.2.vsix)

## 开始使用

1. 打开在线门户，用已激活的珞珈代码账号登录。首次使用时，按「注册校内账号」的提示用本人 `@whu.edu.cn` 邮箱注册并激活。
2. 在「我的项目」创建成员可见的项目，或打开团队邀请你加入的项目。顶部可以切换「文档协作」和「代码协作」；两种工作台共用同一项目、成员和权限。
3. 在项目内上传文件、推送 Git 提交或发起审核。想让其他校内同学发现项目，从「发布审核」提交申请；如果只想预览平台，可先运行下方的本地演示。

![珞珈代码官网实拍：全部功能页、文档／代码协作切换与任务审核入口](docs/evidence/screenshots/online-tools.jpg)

## 平台功能

| 场景 | 可以做什么 |
| --- | --- |
| 代码托管与评审 | 使用 Git 克隆和推送，或从网页编辑、上传文件和 ZIP；搜索代码，浏览固定提交、分支、标签、历史和逐行差异；在独立分支发起 PR、请求评审并按权限合并。支持 Fork 和 Release。 |
| 文档协作 | 在项目内阅读 Word 和 PDF、查看历史版本和比较差异。已初始化且启用文件审核的项目可上传首份 Word（`.docx`），保存待审版本并邀请队友审核；采用后才进入当前文件列表。 |
| 团队与项目管理 | 使用 Issue、里程碑和看板跟进工作，通过自定义字段与保存视图组织任务；在组织、团队、讨论区、Wiki 或通知收件箱中协作。 |
| 校内分享 | 项目可先仅对成员可见，再提交固定版本供发布审核。获准的版本进入「校内分享」；后续版本送审期间，上一个批准版本保持可读。多级审核按部署配置启用。 |
| 课程作业与揭榜挂帅 | 教师发布任务或榜题，学生从私有项目选择固定提交与文件交付。教师可查看独立快照、反馈或验收；榜题支持学生先认领再提交。 |
| 静态网站（Pages） | 从合规项目的分支目录或固定提交部署，也可直接上传静态 HTML 或 ZIP；提供部署日志、版本回滚与撤下。Pages 面向公网，须满足公开资格，不运行后端代码，也不替项目执行框架构建。 |
| CI 与构建诊断 | 在项目「构建诊断」查看 Gitea Actions 的运行、作业、步骤和脱敏日志；有权限时可使用工作流模板或触发运行、重跑与取消。执行工作流需要启用 Actions 并注册独立 Runner。 |
| 保护规则与审计 | 项目管理员可按配置设置分支保护和合并必需检查，对固定提交进行凭据与依赖的静态检查，并查看审计记录。 |

### AI 助手与 Coding Agent

- **AI 助手**用于编程问答、理解代码、分析 Issue、总结 PR 和诊断构建日志。它在用户发起分析时使用相关上下文，不写仓库或代为批准。实例管理员需先配置模型服务。
- **[在线 Coding Agent](https://hub.whu-hub.cn/coding-agent)** 在启用后可针对有写权限的仓库和选定分支拟定多文件修改。先查看进度和 Diff，再明确确认创建独立分支与 PR；不会直接写默认分支或自动合并。
- **VS Code 本地 Coding Agent** 随 Windows x64 的 VSIX 提供。按[安装教程](https://hub.whu-hub.cn/help?topic=coding-agent)配置自己的兼容模型后，可在本地文件夹使用，无需门户账号或 Git 仓库；支持行内编辑、差异查看和撤销。与门户配对的团队协作工作台是独立的可选预览功能。

在线功能以部署版本、实例开关和账号／项目权限为准。校内项目发布、Pages 公网托管和代码 PR 合并是不同的操作。

## 官网功能实拍

以下为登录官网后的操作界面，截图仅展示功能区域。

### 创建项目

![创建项目表单：选择个人、课程、科研或开源场景，并填写项目名称和说明](docs/evidence/screenshots/online-project-create.jpg)

### 工作区代码搜索

![工作区搜索的代码页签：选择项目范围并按关键词查找代码片段](docs/evidence/screenshots/online-code-search.jpg)

### 在线 Coding Agent

![在线 Coding Agent 的入口，展示对话改代码、Diff 审阅和创建 PR 的工作流说明](docs/evidence/screenshots/online-coding-agent.jpg)

### 静态网站发布（Pages）

![静态网站托管页：从分支自动发布、选择 Pages 项目及下载起步模板](docs/evidence/screenshots/online-pages.jpg)

## 本地运行

需要 **Node.js 22.13.0 或更高版本**、npm 和 Git。获取源码：

```bash
git clone https://github.com/Sunrise010203/WHU-hub.git
cd WHU-hub
```

### 方式一：演示模式（不需要 Gitea）

Windows PowerShell：

```powershell
npm.cmd ci
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
npm.cmd run dev
```

macOS / Linux：

```bash
npm ci
test -f .env || cp .env.example .env
npm run dev
```

保持 `.env` 中的 `MODE=demo`，打开 [http://127.0.0.1:4180](http://127.0.0.1:4180)。开发 API 监听 `127.0.0.1:4181`。用示例身份即可体验界面；演示写入保存在内存中，重启后重置，不会创建真实 Gitea 仓库。已有 `.env` 时先核对模式，不要覆盖原配置。按 `Ctrl+C` 停止服务。

### 方式二：本机真实协作（Windows）

从源码目录运行 `npm.cmd ci` 后，双击「双击启动真实协作.cmd」，或运行 `node scripts/start-collaboration.mjs`。首次需要联网下载依赖及 Gitea。启动后打开 [本机门户 :4280](http://127.0.0.1:4280)，用「查看本机测试账号.cmd」提供的虚构账号登录。本机 Gitea 监听 `127.0.0.1:3180`，本机创建的 Git 数据保存在工作区的 `.runtime/` 中。

若要使用已有 Gitea 或在其他系统部署，按[部署与复现手册](docs/deployment-guide.md)配置 `MODE=gitea`、门户来源和 Gitea OAuth 应用；OAuth 回调为门户来源加 `/auth/callback`。

## 架构与自托管

门户使用 React、TypeScript 和 Vite；Fastify 服务端负责会话、权限复核和业务 API。Gitea 保存 Git 仓库、原生账号、Issue 和 PR；门户使用 SQLite 保存教学、发布审核、Pages 等业务状态。[系统架构](docs/architecture.md)说明了它们的分工和数据流。

| 路径 | 职责 |
| --- | --- |
| [src/](src/) · [public/](public/) | 门户界面、静态资源与 VSIX 下载 |
| [server/](server/) · [shared/](shared/) | Fastify API、Gitea 集成、业务存储和共享类型 |
| [ops/](ops/) · [scripts/](scripts/) | Compose、独立 Runner、启动、部署预检及备份恢复工具 |
| [tests/](tests/) · [docs/](docs/) | 浏览器验收、用户指南、接口与运维说明 |

[开发 Compose](ops/compose.yaml)提供 Gitea 和 PostgreSQL；[生产 Compose](ops/compose.production.yaml)只启动门户，需要独立 Gitea 和 HTTPS 反向代理。生产使用 `MODE=gitea`，给公开 Pages 配置独立来源，并将密钥和持久化数据放在源码目录之外。发布前按[生产运维手册](docs/production-operations.md)完成预检、备份与恢复演练，并核对 `/health` 和 `/ready`；运行 CI 则另见 [Runner 部署指南](docs/ci-runner-deployment.md)。

## 开发检查

安装依赖后，可按需要运行：

```bash
npm run build        # TypeScript 类型检查和前端生产构建
npm test             # 服务端测试
npm run test:e2e     # 常规浏览器测试
npm run test:campus  # 教学与 Pages 浏览器专项
```

Windows 的常规浏览器套件默认用 Microsoft Edge；其他系统可用 `npx playwright install chromium` 安装 Chromium。真实协作、校园发布和外部服务接入的复现条件见[验收与演练说明](docs/review-rehearsal.md)。

## 文档导航

| 读者 | 推荐阅读 |
| --- | --- |
| 学生与项目成员 | [师生使用指南](docs/user-guide.md) · [站内帮助源文档](docs/help.md) |
| 教师与审核员 | [课程、揭榜与 Pages](docs/campus-workflows.md) · [校内发布审核与运维](docs/publication-governance-operations.md) |
| 开发者与维护者 | [系统架构](docs/architecture.md) · [API 约定](docs/API.md) · [保护规则与审计](docs/automation-security.md) · [部署手册](docs/deployment-guide.md) · [生产运维](docs/production-operations.md) · [CI 与独立 Runner](docs/ci-runner-deployment.md) |

反馈问题时请附上所在页面、复现步骤和脱敏截图，不要提交真实凭据、模型密钥或私有项目内容。
