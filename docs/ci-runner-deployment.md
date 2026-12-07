# WHU-hub 基础 CI 与独立 Runner 部署指南

本文档说明如何为 WHU-hub（门户 `https://hub.whu-hub.cn` 与代码服务 `https://git.whu-hub.cn`）开启完整的基础 CI 流水线能力，并将隔离的 `act_runner` 部署到独立的腾讯云广州 Runner 宿主机（`42.193.242.155`，2 核 / 2 GB / 40 GB SSD / 3 Mbps）。

---

## 1. 整体架构与安全边界

```mermaid
flowchart LR
  User["师生浏览器"] -->|"HTTPS"| Portal["WHU-hub 门户 (hub.whu-hub.cn)"]
  Portal -->|"OAuth 用户令牌 / REST API"| Gitea["Gitea 后端 (git.whu-hub.cn)"]
  Runner["广州 Runner 宿主机 (42.193.242.155)\nact_runner (主动出站长轮询 HTTPS)"] -->|"仅出站 HTTPS (443)"| Gitea
  Runner -->|"受限临时容器 (1.5 CPU / 1.2G RAM / 无特权 / 无 docker.sock)"| Job["CI 任务容器 (whu-hub/ci-base:2026)"]
```

- **出站单向通信**：广州 Runner 仅主动向 `https://git.whu-hub.cn` 发起 HTTPS 出站请求拉取任务与回传日志，**不需要对外开放任何 CI 入站端口**（防火墙可保持仅 SSH 管理）。
- **多租户容器隔离**：`ops/ci-runner/config.yaml` 强制配置 `privileged: false`、`valid_volumes: []`、`docker_host: ""`、`--cap-drop=ALL`、`--security-opt=no-new-privileges:true`、`--pids-limit=256`，任务容器内无法访问宿主 Docker Socket 或提权。
- **2 GB 小内存宿主机优化**：
  - `capacity: 1`：单并发串行调度，杜绝多任务并发 OOM。
  - `2 GB Swap`：初始化脚本自动挂载 `/swapfile`，防止峰值编译（如 `npm ci` / `cmake`）触发系统 OOM Kill。
  - **轻量预置基础镜像（`whu-hub/ci-base:2026`）**：预先内置 `git`、`node 22`、`python3`、`pip`、`venv`、`make`、`curl`，避免 3 Mbps 带宽每次拉取数 GB 官方镜像。
- **门户双重校验**：
  - 通用网页文件上传（`server/web-changes.ts`）仍禁止随意修改 `.gitea/workflows/*`。
  - 通过门户 `/repo/:id/builds`（「构建诊断 -> 工作流与模板」）创建的模板工作流，会走专用端点 `POST /api/portal/v1/repos/:id/ci/workflows`，强制做 YAML 语法校验、拒绝 `privileged: true` 与 `docker.sock` 挂载，并写入项目安全审计日志。

---

## 2. 第一步：在 Gitea 服务端开启 Actions

1. 登录部署 `https://git.whu-hub.cn` 的服务器，备份原 `app.ini`。
2. 将 [gitea-actions.ini.snippet](../ops/ci-runner/gitea-actions.ini.snippet) 的 `[actions]` 配置合入 `app.ini`（若已有 `[actions]` 且之前设置了 `ENABLED = false`，改为 `ENABLED = true`）：

```ini
[actions]
ENABLED = true
DEFAULT_ACTIONS_URL = github
ZOMBIE_TASK_TIMEOUT = 10m
ENDLESS_TASK_TIMEOUT = 20m
ARTIFACT_RETENTION_DAYS = 14
LOG_RETENTION_DAYS = 30
```

3. 重启 Gitea 服务并检查 `/api/healthz` 返回正常：
   - 若为 systemd 部署：`sudo systemctl restart gitea`
   - 若为 Docker Compose 部署：`docker compose restart gitea`
4. 使用管理员账号登录 `https://git.whu-hub.cn`，进入 **站点管理（Site Administration） -> Actions -> Runners**，点击 **Create new runner**，复制生成的 **Registration Token**。

> [!NOTE]
> 在已有仓库（如之前创建的仓库）中，若仓库级未自动出现 `Actions` 标签，进入仓库 **Settings -> Units** 或 **Settings -> Actions -> General** 勾选启用即可；新建仓库在 `[actions] ENABLED = true` 后默认支持 Actions。

---

## 3. 第二步：配置并启动广州 Runner 宿主机（42.193.242.155）

1. **检查防火墙**：确认腾讯云控制台防火墙无需为 Runner 额外放行任何入站端口（保留仅允许管理员 IP 访问 22 端口即可）。
2. 将仓库中的 `ops/ci-runner/` 目录上传到 Runner 宿主机（例如 `/opt/whu-ci-runner/`）：
   ```bash
   sudo mkdir -p /opt/whu-ci-runner
   # 将 ops/ci-runner/* 复制到 /opt/whu-ci-runner/
   ```
3. 运行一次性环境初始化脚本（自动配置 2 GB Swap、安装 Docker、配置日志轮转、创建 `whu-ci-net` 网络、构建 `whu-hub/ci-base:2026` 并安装每日磁盘清理 cron）：
   ```bash
   cd /opt/whu-ci-runner
   chmod +x setup-runner-host.sh
   sudo ./setup-runner-host.sh
   ```
4. 配置 Runner 注册凭据（注意权限隔离，切勿提交到 Git）：
   ```bash
   cp .env.runner.example .env.runner
   chmod 600 .env.runner
   # 编辑 .env.runner，将 GITEA_RUNNER_REGISTRATION_TOKEN 替换为第 2 步获取的 Token
   ```
5. 启动 `act_runner` 容器并观察日志：
   ```bash
   docker compose -f compose.runner.yaml up -d
   docker compose -f compose.runner.yaml logs -f
   ```
   日志出现 `runner registered` 与 `polling tasks` 后，回到 `https://git.whu-hub.cn` 的 **站点管理 -> Actions -> Runners**，应能看到 `whu-gz-runner-01` 显示为 **Idle / Online**（绿色在线）。

---

## 4. 第三步：更新门户并可选启用自动安全扫描 Webhook

1. 将包含本次 CI 功能的候选版本构建并部署到 `https://hub.whu-hub.cn`，启动后确认 `/health` 与 `/ready` 返回 HTTP 200。
2. **（可选）打通静态检查自动触发**：若希望 `push` / `PR` 自动触发 `luojia/secrets` 和 `luojia/dependencies`，可在门户生产环境文件中补齐 `AUTOMATION_TOKEN`（非管理员机器账号 PAT）、`AUTOMATION_WEBHOOK_SECRET`（>= 32 位密钥）和 `AUTOMATION_REPO_IDS`，参见 `ops/production.env.example`。

---

## 5. 端到端验收清单

1. 在测试仓库进入门户 **构建诊断（`/repo/:id/builds`）** -> 切换到 **工作流与模板**，确认不再提示“尚未启用 Actions”，并能看到模板卡片。
2. 选择 **基础验证工作流** 或直接使用 [verify-runner-ci.yml](../ops/ci-runner/verify-runner-ci.yml) 创建工作流文件 `.gitea/workflows/ci-basic.yml`。
3. 观察 **运行记录** 标签页状态从 `排队中` -> `运行中` -> `通过`（8 秒自动轮询刷新）。
4. 展开该运行的任务明细：
   - 确认步骤状态清晰、Runner 名称显示为 `whu-gz-runner-01`。
   - 点击 **查看脱敏日志** 可直接阅读构建日志。
   - 点击 **AI 诊断此任务** 可直接拉起右下角 AI 助手进入 `Gitea Actions` 日志预览模式。
5. 提交一个测试 PR 并在 `/repo/:id/security` 开启 `main` 分支保护，验证 `ci/test` 状态回写后可解除 `PR 检查门禁` 阻塞并允许合并。

---

## 6. 回滚预案

- **停用 Runner**：在广州服务器执行 `cd /opt/whu-ci-runner && docker compose -f compose.runner.yaml down`。
- **关闭 Gitea Actions**：将 Gitea `app.ini` 的 `[actions] ENABLED` 改回 `false` 并重启 Gitea；门户 `/repo/:id/builds` 会自动降级为只读提示与手动日志 AI 诊断模式，不影响门户其他功能。
