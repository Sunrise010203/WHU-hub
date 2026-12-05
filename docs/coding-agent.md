# 第五阶段：受控 Coding Agent

已实现的是**人工控制的单次任务闭环**，不是无人值守多智能体平台：任务（可关联 Issue）→ 固定提交文本快照 → 模型多文件提案 → 人工审核 → 远程隔离验证 → 再次确认 → Gitea 新分支及 PR。不会写目标分支，不自动合并，不自动运行本机终端。

## 使用

1. 管理员先按 `.env.example` 配置 `AI_*`、`AGENT_ENABLED=true`、绝对路径 `AGENT_DB_PATH`、`AGENT_ENCRYPTION_KEY`。数据库父目录需预先存在，服务账号独占访问；不可位于静态文件目录，不与安全审计库共用文件。
2. 使用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` **自行生成**加密密钥；与备份分开安全保管。不得粘贴到聊天或提交 Git。改变密钥会导致原任务不可解密，服务拒绝启动。
3. 在独立沙箱主机部署验证器，然后填写 `AGENT_VERIFIER_URL=https://…/verify` 与独立随机 `AGENT_VERIFIER_TOKEN`（至少 32 字符）。没有验证器仍能生成提案，但不能验证或发布。不要复用模型/Gitea/监控 token。
4. 有项目写权限的用户打开“Coding Agent”，选择目标分支、描述小任务、填写最多 8 个可修改文件（每行一个，可新增/删除），可选关联 Issue 编号。确认向模型外发后生成提案。
5. 对照左右完整文件检查每处变化；确认向沙箱外发后点击“确认并隔离验证”。通过后再确认“创建新分支和 PR”。正常 Code Review、完整 CI、分支保护仍不可省略。

## 支持边界

- 快照最多 1000 条清单、80 个文本文件、512 KiB 总内容，单文件 48 KiB。模型修改最多 8 个文件、192 KiB 新内容；模型响应另受 64 KiB 回答上限约束。非文本与敏感/生成路径不发送；超限、符号链接、子模块或疑似凭据会拒绝。**这是受限快照，不是完整仓库构建。** 凭据识别是尽力检测，不是 DLP 保证，外发前仍需检查仓库。
- 禁改密钥、隐藏路径、部署/CI、脚本、依赖清单、锁文件；路径必须为安全 ASCII。暂不支持自动安装依赖、TypeScript 编译、Python 构建、工具循环或自动修复重试。
- 当前验证 profile 固定为 `node-test`，只执行安全快照中 `*.test.js/mjs/cjs` 的 Node 内置测试；没有测试会拒绝。依赖必须在已审核镜像中提供，或项目仅使用 Node 标准库。测试可能不足或被误改，**通过不代表业务正确或漏洞清零**。
- 同一用户与只读 AI 共用每分钟 5 次/同时 1 次预算。验证最长 90 秒。一小时内且目标分支 SHA 未变的成功验证才允许发布；否则创建新任务重新审核验证。
- 任务仅作者可见且每次重新检查项目写权限。AES-256-GCM 加密快照和提案；用户 OAuth token 只留在会话内，不进入任务库或沙箱。审计仅记录任务 ID、事件、用户 ID 和基线 SHA；审计库也需持久化。
- 只部署**单个门户实例**（会话和并发锁尚未分布式化）。最多保存 1000 个任务，网页列出最近 50 个；目前没有自动保留期/删除 UI。管理员应离线备份并按组织数据保留制度归档，不能随意删改活跃库。
- 发布先用 `old_ref_name=固定基线 SHA` 创建唯一的 `agent/task-随机UUID` 分支（已有分支则拒绝），然后用 Gitea 原子多文件 contents API 一次提交全部修改，仅写任务分支、`force_push=false`。创建 PR 前复核提交父版本和分支头，PR 返回后再核对 head SHA。发布超时/重启/PR 创建异常进入“结果待人工核对”，**不自动重复、不覆盖、不删除远程分支**。可能留下没有修改的任务分支；在 Gitea 核对任务分支/PR，可人工继续审查或关闭，不要盲目重复发布。
- 对外 UI 不展示任意测试日志，只显示可信绑定的结果摘要；完整排错应由隔离主机管理员使用受控临时诊断环境完成。参考验证器默认丢弃原始日志，避免凭据/无限输出泄漏。

## 独立验证器参考实现

`ops/agent-verifier.ts` 是可部署参考实现，**本地验证没有运行 Docker/仓库代码**。在专用、可销毁 Linux VM 上安装受维护 Docker 与此代码所需运行时，预先审核并拉取包含 Node 的镜像，以 `registry/image@sha256:…` 固定摘要。

设置 `VERIFIER_TOKEN`、`VERIFIER_IMAGE`，可选 `VERIFIER_PORT`（8091），执行 `npm run agent:verifier`。服务仅监听该 VM 的 loopback；用 TLS 反向代理转发 `/verify`，防火墙仅允许门户出口，限制 1 MiB 请求并将代理响应超时设为至少 100 秒。不要把 Docker socket 暴露到网络或挂进项目容器。

协议请求 `{version:1,profile:'node-test'|'python-test'|'cpp-build',nonce,digest,baseSha,files,tests,includeOutput?}`；响应必须原样绑定 version/profile/nonce/digest/baseSha，`passed` 必须 boolean（多语言 Copilot Agent 模式下 `includeOutput` 返回经凭据脱敏的 2 KiB 内日志用于自动修复）。门户只向管理员固定的 HTTPS 地址发送数据，禁止重定向，不发送模型/用户 token；验证器单任务并发，拒绝超限或任意命令/profile。
- `node-test`：使用 `VERIFIER_IMAGE` 执行 `*.test.js/mjs/cjs`。
- `python-test`：使用 `VERIFIER_PYTHON_IMAGE` 执行 `unittest` 或指定 `*.py`。
- `cpp-build`：使用 `VERIFIER_CPP_IMAGE` 调用 `g++ -std=c++17 -O2 -Wall` 编译并运行。

容器无网络、非 root、只读根、无 capabilities、no-new-privileges、默认 seccomp、64 PID/256 MiB/1 CPU、tmpfs 工作区、固定 Node bootstrap、60 秒测试/75 秒容器超时、无宿主目录挂载、禁止隐式拉镜像。任务后尝试强制移除容器。**容器不是微虚拟机，仍共享内核；无法防御所有内核漏洞。** 不可信多租户生产环境需要额外 VM 生命周期销毁、网络边界、镜像扫描、宿主补丁与资源监控；不要在个人电脑、门户或 Gitea 宿主机运行它。

工业级 Firecracker/KVM 调度、跨语言构建、分布式锁、自动 Issue→PR 标签触发不在本阶段安全交付范围内，不能宣称已经具备 GitHub 全量 Agent 基础设施。
