# 运行、备份恢复与正式开放

## 当前边界

正式部署地点与形式尚未确定。可选择学校提供的物理服务器、虚拟机或其他经批准的服务环境；本项目不强制 Linux 虚拟机。开发运行与真实校内开放是不同验收状态。

门户默认仅在本机 `127.0.0.1:4180/4181` 运行。开发用 Gitea 可选原生程序（SQLite）或独立容器样例（PostgreSQL）。SQLite 只用于本地功能验证；不能因此声称正式 PostgreSQL 备份与承载已经验证。

## 原生开发 Gitea

在项目根目录运行以下命令；下载程序以脚本锁定的版本和校验值为准。

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\download-gitea.ps1
node scripts/native-gitea.mjs
```

保持服务运行，另一个终端执行 `node scripts/seed-native.mjs` 创建开发样例。Gitea 地址 `http://127.0.0.1:3180`。此方式使用新的开发数据，不能拿测试账号对外开放。真实初始化文件及凭据保存在被忽略的本地目录，不要上传或在截图中展示。

执行 `node scripts/apply-local-theme.mjs` 为已有虚构测试账号选择校园主题；新建账号使用默认主题。在服务运行时再次执行启动脚本会检测 3180 端口并退出，不修改运行中的配置。Windows 开发脚本使用本机 `C:/Users/Lenovo/Git`；在其他机器上按实际 Git 路径调整此处开发脚本，正式部署不依赖该路径。

接着执行 `npm run build` 和 `npm run dev:gitea`，真实联调门户在 `http://127.0.0.1:4280`，直接由接口服务提供构建页面。示例 4180 与真实 4280 使用不同的开发会话 Cookie 名称。用户测试凭据只位于 `.runtime/native-gitea/local-credentials.json`，禁止放到交付包和前端中。

本次本地恢复演练已有实际证据 `docs/evidence/local-restore.json`。重做时先核对 `.runtime/native-gitea/pid.json` 的进程与可执行文件确属本项目，停止该测试实例，然后运行 `node scripts/verify-restore.mjs`。脚本拒绝在 3180 仍运行时复制，会生成独立备份、校验和恢复目录，在 3182 做读写验证并停止恢复实例。结束后手动在独立终端运行 `node scripts/native-gitea.mjs` 恢复原实例。不要把这一开发脚本用于未经核对的正式服务器。

## 可选 Compose 样例

`ops/compose.yaml` 尚未执行正式环境验收。其用途仅为准备一套独立 Gitea/PostgreSQL 开发环境，门户仍按 README 启动。

```powershell
Set-Location ops
Copy-Item .env.compose.example .env.compose
# 编辑 .env.compose，填写审核过的固定镜像版本/摘要与独立密码。
docker compose --env-file .env.compose -f compose.yaml config --quiet
docker compose --env-file .env.compose -f compose.yaml up -d
docker compose --env-file .env.compose -f compose.yaml ps
```

不要用 `latest`。镜像变量为空会拒绝启动。样例按 PostgreSQL 16 系列的数据挂载方式编写，改变主版本前核查官方升级和数据目录要求。不要在常规输出中打印展开的完整配置，其中含密码。

只有 Gitea 的 `3180` HTTP、`3222` SSH 映射到本机回环；数据库没有主机端口。不要把端口改成所有网卡后直接当作正式开放。首次初始化按选定版本要求创建管理员并核对配置；普通师生不得拥有管理员权限。

## 正式配置核对

1. 确定域名、HTTPS、校园访问边界、管理员与故障联系方法。
2. 门户设置 `MODE=gitea`、`NODE_ENV=production`、真实 HTTPS `PORTAL_ORIGIN`/`GITEA_URL`、独立 OAuth 客户端凭据。禁止把 `.env` 放到静态目录。
3. 通过受保护的反向代理映射 `/api`、`/auth` 到后端；前端静态文件位于构建目录。限制后端直接暴露，验证 HTTPS 重定向及 Cookie 属性。
4. 当前门户会话只在单个服务进程内存中保存。先按单实例部署并说明重启会退出登录；需要多实例时新增加密共享会话与令牌存储并重新验收。
5. Gitea 默认私有，关闭任意注册，全站要求登录，Actions 默认关闭。验证网页、API、原始文件、归档下载和 Git HTTP/SSH 都没有匿名/越权旁路。
6. 学校认证以稳定身份编号绑定；在测试账号离校/停用场景中验证网页会话、访问令牌和 SSH 密钥都失效。不能只关闭门户入口。
7. Gitea 主题由 `ops/gitea-custom` 提供时，先核对目标版本的 `CUSTOM_PATH` 和资源路径，再复制并配置主题。升级后必须复测页面，不直接覆盖官方程序代码。

Gitea 配置依据：[官方配置说明](https://docs.gitea.com/administration/config-cheat-sheet/)；OAuth 依据：[官方授权说明](https://docs.gitea.com/development/oauth2-provider/)。

## 备份范围与一致性

默认目标：每日备份，保留 7 份日备份和 4 份周备份，保存到独立存储。恢复点目标为 24 小时，恢复时间目标为 4 小时，均需实测确认。

必须包含：数据库、Git 仓库、LFS、大文件/附件、发布文件、包与已启用的 Actions 产物、Gitea 配置、OAuth/加密秘密、SSH 主机密钥、主题和门户配置。只备份数据库不能恢复完整平台。

Gitea 标准备份要求停止写入以避免数据库与仓库错位。[官方备份恢复说明](https://docs.gitea.com/administration/backup-and-restore/) 本项目采用维护窗口流程：

1. 记录版本、时间、仓库/用户/Issue 数量及一组提交编号；通知维护窗口。
2. 阻止新访问与写入，停止门户与 runner，确认没有运行中的推送/合并任务，停止 Gitea。数据库保留运行，以便使用对应版本的原生 `pg_dump`。
3. PostgreSQL 导出一致性归档，完整归档静止的 Gitea 数据目录。SQLite 方式需在 Gitea 停止后复制数据库及完整数据目录。
4. 备份独立保存的秘密与配置，生成文件大小和 SHA-256 清单，加密复制到异机存储，限制读取者。
5. 检查备份可读取后启动 Gitea、门户和获准的 runner；检查登录、读写与健康状态；记录维护耗时。
6. 删除旧备份由受控保留策略处理，不与备份创建混在一个未经核对路径的删除命令中。

针对可选 Compose，数据库导出示例（在 `ops` 目录；需先执行上述停写步骤）：

```powershell
docker compose --env-file .env.compose -f compose.yaml stop gitea
New-Item -ItemType Directory -Force -Path .\backups | Out-Null
docker compose --env-file .env.compose -f compose.yaml exec -T db pg_dump -U gitea -d gitea -Fc -f /tmp/gitea-db.dump
docker compose --env-file .env.compose -f compose.yaml cp db:/tmp/gitea-db.dump ./backups/gitea-db.dump
```

该段只导出数据库，**还必须归档 Gitea 数据卷及外部配置**。使用经过审核的卷备份工具在 Gitea 停止期间将完整 `gitea_data` 归档至同一备份批次；卷名由 `docker volume ls` 和 Compose 项目名称核对，不能猜测。为每批次建立独立目录，避免覆盖上一份成功备份。Windows 不要用旧版 PowerShell 的文本重定向保存二进制数据库归档。

## 恢复演练

恢复演练在单独空环境进行，不覆盖运行中的平台：

1. 使用备份清单验证所有文件 SHA-256，与备份时相同的程序、数据库和主题版本启动空环境。
2. 禁用对外邮件、Webhook、Actions 和定时同步，避免演练环境向真实系统发送事件。
3. 恢复数据库归档、Git/LFS/附件等数据及配套配置/密钥；修正恢复环境域名、网络与文件权限。
4. 启动后比较用户、仓库、提交和讨论记录；实际登录，下载和上传新提交，阅读 Issue/PR 和附件。
5. 验证三个身份的私有/分享边界与撤回分享，再检查关键链接。
6. 记录恢复起止时间、容量、结果和问题，附脱敏日志；只有真实成功执行才在验收表写 PASS。

**当前文档存在不代表演练已经通过。**正式环境的 PostgreSQL/对象存储恢复需要单独验收，不能被原生 SQLite 小样例恢复替代。

## 自动测试与监控

模板放在 `ops/workflows`，未激活；隔离资源验收前保持 Actions 关闭。详见该目录 README。不要在运行平台数据库或保存备份的主机上执行任意用户代码。

至少监控门户/Gitea 可用性、接口错误与响应时间、磁盘、备份结果与任务积压。磁盘 70% 发起容量安排，85% 限制新增大体量写入并处理空间。确认告警能到达实际维护人员，不仅是显示在仪表盘上。

容量验收从既定场景开始：200 个网页用户平均 5 秒一次操作，同时 10 路 Git 上传/下载；测试仓库约 10,000 文件，常用被读文件小于 200 KiB。记录网络、机器、缓存条件与 p95；常规页面目标 2 秒、缓存文件 0.5 秒、未缓存文件 1.5 秒、非预期服务器错误低于 1%。目标未实测不得宣称已达标。

## 升级、回退与开放条件

升级前在预发布环境使用脱敏/隔离数据测试，保留完整一致性备份和旧版本。数据库结构迁移后回退需恢复匹配的数据与程序，不能简单换回旧二进制。

正式开放必须完成：校方负责人和至少两名管理员、正式访问入口、真实学校认证、品牌与界面确认、私有/分享/停用权限、最终环境容量、异机备份与恢复、维护和支持说明。通过后统一向师生开放；部署条件未落实则交付开发版本与待办，不宣称上线。
# 0.2.0 本机一键运行补充

Windows 真实协作开发环境可双击项目根目录的 `双击启动真实协作.cmd`，或执行 `npm run dev:collaboration`。请安装 Node.js 与 Git for Windows；首次缺少 Gitea 时会从官方固定版本地址下载并校验 SHA256。已有 Gitea 程序不会重复下载。

入口依次完成网页构建、3180 代码服务、首次测试数据、4280 门户。遇到未知端口占用或认证不匹配时停止，不自动结束其他进程。重复运行不重新初始化数据，也不恢复已撤销的成员授权。已有服务会复用；只有本次入口新启动的进程纳入停止处理。

测试账号通过 `查看本机测试账号.cmd` 在本机主动查看；不要把该窗口截图、`.runtime`、测试凭据或任何 `.env` 上传到 GitHub。本功能不提供正式账号注册或学校认证替代方案。

Git 路径默认从系统安装位置发现，也可通过本机环境变量 `LOCAL_GIT_PATH` 指定完整 `git.exe` 路径。应保留 Git for Windows 自带的 `bin/sh.exe`。备份恢复、Actions 隔离、正式环境与开放条件仍按下文执行。

---

