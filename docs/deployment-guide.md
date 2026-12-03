# WHU-hub 部署与评审复现手册

评审优先走 Windows 本机真实 Gitea 路线。从新目录启动空数据库和虚构账号，可以验证首次登录，也能保留旧环境。交付包的导出、复验记录及演示顺序见[评审演练与交付复现](review-rehearsal.md)。此前测试提交和结果见[分工⑥验收记录](testing/task-06-docs-acceptance.md)。

## 1. 准备

- Windows 本机路线需要 Node.js ≥22.13、npm、Git for Windows。首次安装依赖及下载 Gitea 需要网络。验收所用 Gitea 版本为脚本固定的 28.2.0。
- Linux 容器路线另需 Docker 和 Compose 插件。Node、Gitea、PostgreSQL 镜像由维护者固定到已核验版本或摘要。Windows 路线不依赖 Docker。
- 从团队提供的评审提交获取源码。在新的目录操作，确保没有继承线上 `.env`、测试数据库、凭据或另一套服务。可用 `git rev-parse HEAD` 记录基线；下载源码归档时记录 GitHub 提交链接和包编号。

## 2. 从空目录到首次登录

1. 在源码根目录的 PowerShell 运行 `node --version`、`npm --version`、`git --version`，确认可执行。
2. 运行 `npm.cmd ci` 安装锁定依赖。双击「双击启动真实协作.cmd」，或在当前目录运行 `node scripts/start-collaboration.mjs`。后者加 `--no-browser` 可手动打开页面。入口会构建网页、在缺少时下载并校验 Gitea、初始化虚构测试数据及 OAuth。
3. 看到「真实协作测试已就绪」后，打开 [本机门户](http://127.0.0.1:4280)。Gitea 监听本机 3180，门户监听 4280。如果端口已被另一套服务占用，请先确认其用途，使用干净机器或由该服务的维护者停止；不要覆盖已有数据目录。
4. 双击「查看本机测试账号.cmd」，选择虚构学生账号。点门户的「登录协作平台」，在 Gitea 填本机账号密码，按页面提示授权。看到工作台后打开「我的项目」。
5. 保留启动窗口。结束后按 Ctrl+C 或关闭本次启动窗口。本机数据留在 `.runtime/`，需要全新一轮时使用新的项目目录，不删除旧测试数据。

复验成员请登记提交号、设备、`/health`、`/ready`、首次登录结果及首个断点。把脱敏证据和记录附到[复测记录](testing/repository-reading-p1.md)。在同一套本机隔离站内，Windows 可运行 `node scripts/verify-repository-reading.cjs` 测量已登录的仓库首页和代码页，并核对固定文件和访问权限。

另一个「双击启动网站.cmd」入口运行本机演示，可不注册直接切换示例用户。它用于看页面，不能作为真实 OAuth 或持久化证据。文档专项入口「双击启动文档试用.cmd」目前在本基线有空简介种子冲突，见[验收记录](testing/task-06-docs-acceptance.md)。首次登录复现请使用本节的普通入口。

## 3. 自检与常见断点

在同一源码目录执行。真实门户启动后再执行最后两行。

```powershell
npm.cmd run build
npm.cmd test
Invoke-RestMethod http://127.0.0.1:4280/health
Invoke-RestMethod http://127.0.0.1:4280/ready
```

`/health` 检查门户是否响应；`/ready` 检查当前配置的关键依赖是否就绪。此路线预期分别为 `status=ok, mode=gitea` 和 `status=ready`。完整测试非零退出时记录首个失败和日志路径。查阅本轮已知基线结果，保留新失败，不把它们算成通过。

| 实际现象 | 先检查 |
| --- | --- |
| 依赖安装失败 | Node/npm 版本、网络和锁文件；保留原报错 |
| Gitea 或门户端口被占用 | 核对是否属于旧工作区，按上面的端口说明处理 |
| OAuth 回调失败 | 确认应用注册的完整回调等于门户来源加 `/auth/callback`，端口也要一致 |
| 健康通过、就绪失败 | 核对 Gitea 连通性、持久化目录和已启用功能的前置条件 |
| 无法注册或收激活邮件 | 本机隔离关闭注册；线上 SMTP 和校邮策略由第 ⑤ 包核验 |

## 4. 分开运行 Gitea 与门户

本地一键路线会自动生成配置。手动试验时应先启动 Gitea，创建测试用户和保密 OAuth 应用，然后启动门户。用自建测试应用的值替换下方示例。选择 Gitea 的对外入口，浏览器与门户都必须能访问。

```dotenv
NODE_ENV=development
MODE=gitea
HOST=127.0.0.1
PORT=4280
PORTAL_ORIGIN=http://127.0.0.1:4280
GITEA_URL=http://127.0.0.1:3180
GITEA_CLIENT_ID=replace-with-your-test-app-id
GITEA_CLIENT_SECRET=replace-with-your-test-app-secret
```

从源码根目录执行 `npm run build` 后，使用 `npm start` 启动门户。在 Gitea 注册回调 `http://127.0.0.1:4280/auth/callback`。线上使用部署负责人确认的 HTTPS 地址，密钥写进受保护的环境文件。发布审核、AI 及附加写功能按环境配置，保留默认关闭直到对应验收完成。

若目标实例允许自助校邮注册，由第 ⑤ 包在 Gitea 配置邮箱域限制、确认邮件与 SMTP。验收时分别记录校邮成功激活、校外邮箱和未激活账号被拒，并确认 OAuth 返回后可使用门户。若学校统一身份认证另行部署，单独验证该入口。仓库中的示例配置没有真实邮件凭据。

## 5. 生成并验证 Gitea 登录主题

在交付源码目录运行 `node scripts/stage-gitea-brand.mjs .runtime/gitea-brand-stage https://hub.whu-hub.cn`，得到要部署的资源和模板。Windows 真实协作启动脚本自动执行同样的生成步骤。

在已有环境，按[Gitea 主题部署说明](../ops/gitea-custom/README.md)与现有自定义模板做对照后合入，重点检查登录、注册及 OAuth 返回。保留原配置文件和注册准入设置。

## 6. 容器与既有线上服务

| 文件 | 提供什么 | 还需准备 |
| --- | --- | --- |
| [开发 Compose](../ops/compose.yaml) | PostgreSQL 与 Gitea，端口仅绑定本机 | 在独立 `.env.compose` 填 `POSTGRES_IMAGE`、`GITEA_IMAGE`、`POSTGRES_PASSWORD`。用 `docker compose --env-file .env.compose -f compose.yaml config --quiet` 检查，再在 `ops/` 用同一参数启动。门户按第 4 节另起。 |
| [生产 Compose](../ops/compose.production.yaml) | 单实例门户，挂载专用持久目录 | 提供已批准的 `PORTAL_IMAGE`、绝对 `PORTAL_ENV_FILE` 和 `PORTAL_DATA_DIR`。Gitea 和 TLS 代理由维护者独立部署。 |
| [Portal Dockerfile](../ops/Dockerfile) | 接受固定 `NODE_IMAGE` 构建门户 | 构建上下文仅放行显式声明的源码、帮助文档和构建检查所需的示例数据。按生产运维手册构建，并验证镜像可启动及 `/ready` 后方可用于容器发布。 |

已有 systemd 站点应按其当前单元、反向代理和持久化位置操作。先记录旧提交、构建及回退点。将候选构建在独立目录；对照[生产运维](production-operations.md)执行预检，并按实际使用的库、Git 数据及密钥做一致备份。确认配置和数据兼容后，只切换需要更新的服务，检查进程版本、`/health`、`/ready`、公网入口及测试账号登录。异常时退回原发布目录；若存在不可逆的数据迁移，应按预案恢复匹配的备份。

已有部署和校邮配置由第 ⑤ 包管理。本手册供复现与核对；旧的部署记录可用于定位历史回退点，不能代替本轮签收。
