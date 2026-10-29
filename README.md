# 珞珈代码 · Luojia Forge

面向武汉大学师生的代码协作平台开发版本。采用独立门户＋Gitea：门户负责首页、项目列表与代码阅读，Gitea 负责代码存储、成员、讨论和修改审核。当前目录从零建立，不依赖既有项目或历史部署。

**本版本用于本地开发与验收；正式部署、学校统一登录和开放日期尚未确定。完成建设与验收后统一向师生开放，不采用分批开放方案。**

## 快速启动

**Windows 日常使用：双击本目录的 `双击启动网站.cmd`，网页就绪后会自动打开浏览器。请保留启动窗口，关闭窗口或重启电脑后需要重新启动。已经运行时再次双击，只会打开现有网站。**

`127.0.0.1` 表示你自己的电脑；只有本机网站程序运行时才能访问。依赖已安装后，日常启动不需要重新安装，也不需要覆盖 `.env`。

准备 Node.js 22.12 或更新的受支持版本，以及 npm。在本目录运行：

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

已有 `.env` 时保留现有文件。默认使用 `MODE=demo`，浏览器打开 [http://127.0.0.1:4180](http://127.0.0.1:4180)。接口服务监听 `127.0.0.1:4181`。开发脚本同时启动前端与接口，按 `Ctrl+C` 停止。

演示模式使用随代码提供的示例身份和仓库，用于检查页面与权限分支，**不会建立真实 Gitea 仓库，也不代表已经接入学校账号**。建库、讨论、审核等真实写操作需要 Gitea 模式。正式环境禁止演示模式。

## 已提供的开发交付物

| 部分 | 内容 |
|---|---|
| 门户 | 首页、项目列表、代码浏览、帮助与界面状态 |
| 接口 | 当前用户、按身份读取项目、目录与固定提交版本的文件 |
| 集成 | Gitea 适配与服务端授权，具体可用范围以实际测试记录为准 |
| 设计 | 官方品牌来源、本项目视觉提案、组件与响应式约定 |
| 协作 | 三人六阶段分工、任务卡、验收清单、用户与维护指南 |
| 运维准备 | 可选 Compose 样例、备份恢复步骤、未启用的工作流模板 |

共享数据契约位于 `shared/contracts.ts`。接口说明见 [docs/API.md](docs/API.md)。

## 检查与构建

```powershell
npm run build
npm test
npm run test:e2e
```

Windows 浏览器测试默认使用已经安装的 Microsoft Edge；其他系统使用 Playwright Chromium，可执行 `npx playwright install chromium` 安装运行时。具体已执行结果记录在 [docs/acceptance.md](docs/acceptance.md)，不能把测试文件存在视为测试通过。

## 本次交付与真实联调

- [交付说明与当前完成状态](docs/delivery.md)
- [桌面工作台截图](docs/evidence/screenshots/02-workbench.png)
- [代码浏览截图](docs/evidence/screenshots/04-code-browser.png)
- [手机代码阅读截图](docs/evidence/screenshots/06-mobile-code.png)

本机示例入口是 `http://127.0.0.1:4180`，真实 Gitea 联调门户是 `http://127.0.0.1:4280`，底层 Gitea 是 `http://127.0.0.1:3180`。后两者仅在相关进程运行时可用，使用本次新建的虚构测试账号，尚未接学校登录。

重启真实联调环境时，在第一个终端启动 `node scripts/native-gitea.mjs`；第二个终端执行 `node scripts/seed-native.mjs`、`node scripts/apply-local-theme.mjs`，然后运行 `npm run dev:gitea`。首次使用先执行 `scripts/download-gitea.ps1`，修改前端后先执行 `npm run build`。具体步骤见 [运行说明](docs/operations.md)。

本地生成的测试账号凭据在 `.runtime/native-gitea/local-credentials.json`，只供开发者在本机查看；不会写入前端、交付压缩包或验收报告。示例入口无需密码，可直接选择示例身份。

## 接入真实 Gitea

1. 准备独立开发用 Gitea；可用现成实例或自行安装，服务器形态由团队后续确定。`ops/compose.yaml` 只是可选示例，本轮未执行 Docker 部署。
2. 为 Gitea 设置默认私有、要求登录才能查看、关闭自行注册；测试新建仓库、Git 下载与网页/API 是否遵守权限。
3. 在 Gitea 创建门户 OAuth2 应用，回调地址、环境变量和授权范围按 [docs/API.md](docs/API.md) 配置。不要把客户端密钥放入前端或提交到代码仓库。
4. 将 `.env` 中 `MODE` 改为 `gitea`，填写 Gitea 地址和 OAuth 客户端凭据，重启服务。
5. 使用至少三个真实测试账号验证：项目所有者、项目成员、非成员。完成创建、上传、邀请、讨论、审核、分享与撤回分享。
6. 学校身份接入需学校提供真实认证协议、客户端配置、稳定身份编号与停用流程；尚未完成时只使用开发测试账号，不对外宣称学校统一登录已经可用。

正式环境还需 HTTPS、安全会话、域名、备份、管理员与容量复测；请按 [docs/operations.md](docs/operations.md) 执行。不要把本地回环地址配置直接作为正式配置。

## 团队交付导航

- [三人六阶段实施分工](docs/team-plan.md)
- [任务卡 CSV](docs/tasks.csv)
- [品牌依据与 UI 设计规范](docs/design.md)
- [师生使用指南](docs/user-guide.md)
- [接口约定](docs/API.md)
- [运行、备份、恢复与开放条件](docs/operations.md)
- [验收与证据记录](docs/acceptance.md)

UI 采用珞珈蓝与珞珈绿。智慧珞珈登录后界面规范尚待授权核对；本项目界面属于设计提案，不是学校已经审批的官方产品。
