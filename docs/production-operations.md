# 第六阶段：部署与运维工具

2026-11-12 C 补充：[当前运行、安全与恢复手册](c-runtime-operations-20261112.md)及[同轮实测记录](evidence/2026-11-12-c-runtime.md)。新增生产功能依赖/持久库检查、受管理备份恢复、独立验收入口与 Agent 证据门禁；下文的旧阶段事实保留原适用范围，不视为最新完整结论。

本阶段交付**单节点部署模板与经过临时数据测试的工具**，不是已上线生产环境。没有连接生产服务器、启用公网、迁移真实数据、启动 Runner 或操作现有 Gitea 服务。

## 1. 部署前检查

- 使用已核验的 Node 26+ Linux 镜像摘要构建：`docker build -f ops/Dockerfile --build-arg NODE_IMAGE=registry/node@sha256:… -t YOUR_IMAGE .`。发布到团队镜像仓库后取得门户镜像摘要。运行镜像包含 tsx（当前项目服务直接运行 TypeScript）；构建不会读取 `.env`、`.runtime` 或真实数据，`.dockerignore` 使用白名单。
- 复制 `ops/production.env.example` **到 Git 仓库外**，补齐 HTTPS 门户/Gitea 地址、Gitea OAuth、持久路径 `/data/security.sqlite`、监控 token 等。OAuth 回调必须匹配 `https://门户/auth/callback`，Gitea 强制登录、注册策略和分支保护需单独设置。
- 只读助手和 Coding Agent 都可禁用；`AGENT_ENABLED=false` 是初始安全值。启用 Agent 需要独立沙箱，参见 `coding-agent.md`。
- 将环境变量通过受保护方式注入进程，执行 `npm run ops:preflight`。**不会自行读取 `.env`**，也不输出配置值、连接网络或部署服务。也可用 Node 支持的 `--env-file=/protected/production.env --import tsx scripts/production-preflight.ts` 显式指定已授权配置。输出仅包含检查项及通过/失败。
- 检查通过仅说明配置静态约束满足，不能证明 OAuth/模型凭据有效、证书可续期、备份可恢复、资源容量足够或公网安全。镜像审核、服务器访问、DNS/TLS、告警通知和 SSO 等仍需管理员实际准备。

## 2. 单节点部署

`ops/compose.production.yaml` 只启动门户，**不接管已有 Gitea/PostgreSQL**。设置 `PORTAL_IMAGE`（固定摘要）、`PORTAL_ENV_FILE`（仓库外绝对路径）、`PORTAL_DATA_DIR`（专用目录），先 `docker compose -f ops/compose.production.yaml config --quiet`，确认后才由管理员执行部署。不要把展开后的配置贴到日志/聊天。

数据目录需要 UID/GID 1000 可写且其他账号不可读。容器非 root、只读根、cap-drop、资源限制；仅绑定宿主 `127.0.0.1:4181`。参考 `ops/Caddyfile.example` 配置宿主 TLS 代理，替换域名/邮箱；防火墙禁止公网直达 4181。Gitea 使用单独 HTTPS 服务和备份计划。不要把现有开发数据库直接挂入生产。

仅支持一个门户实例：OAuth 会话/限流/任务锁仍在进程内，重启后需重新登录。运行前应验证 HTTPS Secure Cookie、OAuth、私有仓库权限、模型外发政策、PR 新分支流程与备份恢复。滚动多副本、分布式 Git、对象池、代码搜索集群和学校 SSO 尚非本阶段交付内容。

WHU-hub 裸域跳转：在 DNSPod 给 `whu-hub.cn` 添加主机记录 `@`、类型 `A`，指向承载 `hub.whu-hub.cn` 的 Caddy 公网 IPv4。备份生产 Caddyfile，将 `ops/whu-hub-redirect.caddy` 中的站点块追加到生效的 Caddyfile 顶层，校验配置后平滑重载 Caddy。待 DNS 生效、Caddy 签发裸域证书后，分别访问 `http://whu-hub.cn/login?from=apex` 和 `https://whu-hub.cn/login?from=apex`，确认两者均直接返回 `308`，且 `Location` 为 `https://hub.whu-hub.cn/login?from=apex`。

WHU-hub 生产门户（systemd）的只读通知：将 [通知配置](../ops/whu-prod-notifications-readonly.conf) 安装到 `/etc/systemd/system/whu-prod-portal.service.d/99-notifications-readonly.conf`，确认该服务的 `EnvironmentFile` 没有覆盖其中的开关，再执行 `systemctl daemon-reload` 和 `systemctl restart whu-prod-portal.service`。确认 `/ready` 正常、重新登录时申请 `read:notification` 而不是 `write:notification`。未读总数和标为已读保持关闭。回退时只移除这个配置文件，再重新加载并重启同一个服务。

## 3. 探针、监控和维护

- `/health`：轻量进程存活，不查询依赖。
- `/ready`：维护模式返回 503；Gitea 模式固定请求其 `/api/healthz` 并验证健康状态为 `pass`（兼容强制登录配置；2.5 秒上限、5 秒缓存、并发合并）。只暴露 ready/not-ready，不暴露内部 URL/错误。它不是用户 OAuth、模型和沙箱端到端检测。
- `/metrics`：需 `Authorization: Bearer METRICS_TOKEN`，未配置或错误 token 返回 404。Prometheus 文本含 uptime、维护标记、按 HTTP 方法/路由**模板**/状态类别计数与耗时累计；不把用户、仓库 ID、原始 URL、查询参数或 token 当作标签。无磁盘/数据库/安全队列/模型用量指标，需运维额外采集。
- `ops/prometheus.example.yaml` 与 `ops/alerts.example.yaml` 是私网监控和告警规则样例，不会自动创建通知或监控服务。公网 Caddy 示例主动隐藏 `/metrics`；私网采集 token 从受保护文件读取。
- `MAINTENANCE_MODE=true` 重启后拒绝新写 API/登录/扫描 Webhook，保留读接口、探针和退出登录。**它不停止已启动任务、扫描计时器或数据库写入，不能据此直接在线复制数据库。** 安全备份必须停止所有相关进程。维护前通知团队，结束后恢复 false 并重新做 smoke test。

## 4. 离线备份与恢复演练

`scripts/offline-backup.ts` 仅操作显式提供的路径，不读取默认配置、执行项目脚本或连接网络。**先停止门户、Gitea、Runner、自动任务和数据库写入者**；SQLite 主库与 `-wal/-shm`、Gitea repositories/LFS/attachments/config 应作为停机后的完整源目录一起备份。`--stopped` 是操作员确认，不是自动停机/一致性检测。不能用此脚本直接复制运行中的 PostgreSQL 数据目录；PostgreSQL 应使用其版本匹配的官方停机/逻辑备份，连同 dump 文件纳入备份。

示例（路径全部替换为专用实际目录）：

```powershell
npm run ops:backup -- --stopped --source portal=E:\service\portal-data --source gitea=E:\service\gitea-data --source config=E:\service\protected-config --output E:\backups\forge-2026-11-04
npm run ops:restore -- --input E:\backups\forge-2026-11-04 --output E:\recovery\forge-drill-2026-11-04
```

父目录必须已存在，输出目录必须**不存在**。不删除/覆盖现有目录，不自动启动恢复后的服务。备份含路径/大小/权限/SHA-256 manifest；恢复先校验全部文件，再复制到全新隔离目录并复核哈希。拒绝穿越、重叠目录、符号链接/junction、设备、重复路径与损坏文件。失败时保留未完成目录，**无完成 manifest 的备份不可恢复**；人工调查后再处理，脚本不自动递归清理。

备份格式**未加密**，配置/仓库可能含密钥；应使用加密磁盘、专用 ACL 和受控离线/异地加密副本，不要上传 Git 或聊天。manifest 校验只能检测意外损坏，不提供对攻击者的签名认证，需可信离线保管。加密任务密钥还需独立密钥管理备份。Windows POSIX mode 不代替 NTFS ACL；Linux 恢复默认收紧文件到所有者权限，UID/GID、ACL、目录共享权限和可执行位需要按目标服务账户核验，不保存任意安全扩展属性。

每次演练应在**独立隔离环境、独立端口、独立数据库**启动同版本服务，关闭外发 Webhook/Agent/Runner，确认登录、仓库读写、PR、实际开放协议和数据库完整性。本节早期自动化测试只使用临时假数据；后续真实 Gitea 及门户多库隔离恢复见上方 C 实测记录，不能外推为生产 PostgreSQL、LFS 或跨机灾难恢复验收。涉及运行用户代码的 Runner/Agent 仍须另有真正隔离的执行环境。

## 5. 上线与回滚清单

- [ ] 环境配置静态预检通过，镜像与依赖审核完成；证书、域名、OAuth 与防火墙实际验证。
- [ ] 数据目录和密钥权限检查；独立沙箱安全审核（若启用 Agent）。
- [ ] 停机备份 + 异地加密副本 + 隔离完整恢复验证；记录恢复耗时和可接受 RPO/RTO。
- [ ] 私网监控与真实告警接收人配置，磁盘容量/数据库/沙箱宿主机监控补齐。
- [ ] 切换前保存旧镜像摘要及匹配数据备份；数据库变更不能只回滚镜像，需恢复匹配备份。
- [ ] 内部完成权限/CSRF/私有代码泄漏/分支保护及已承诺 CI 的验收；最终部署与校方条件通过后，统一向全校师生开放，不按试点逐批扩大学校开放范围。
