# 独立只读 Blame worker：组件交接

## 当前状态

用户已批准[替代设计](superpowers/specs/2026-11-12-blame-worker-design.md)。本批实现离线计算程序、独立宿主控制器和协议，**不是可启用的门户 Blame 功能**。当前只读前置检查为 `RESOURCE_UNAVAILABLE`：本地 Docker Linux 引擎不可用，且没有配置获准的预装 digest 镜像。没有启动引擎、pull/build、运行容器或部署。

算法直接 Git 测试和 Docker 命令替身测试不能证明真实容器隔离。原生 API 方案的 [NO_GO](backend-file-blame.md) 保留；本批新增业务完成数 0，累计仍 28，F12/全 B 未完成。

## 组件与契约

- `shared/blame-worker.ts`：仅 Node 内部协议，不导出进浏览器 contracts。
- `ops/blame-compute.mjs`：单文件离线计算程序，仅挂载受信程序和单仓 objects。
- `ops/blame-worker.ts`：独立宿主服务，门户不可导入；仅本机回环地址 `POST /blame`。
- `scripts/verify-blame-worker-runtime.ts`：只读前置检查，不执行容器；即使资源可用也只返回 `PREFLIGHT_ONLY`，不是隔离 GO。

任务精确字段：`version=1, nonce, repo{id,ownerId,owner,name}, commitSha, path, blobSha, contentHash, size, lineCount`。nonce 为 48 位小写十六进制；commit/blob 为完整 40 位 SHA；正文摘要为 SHA256。路径是有界、无控制符/绝对路径/穿越的 UTF8 Git 路径，不能指定宿主目录。拒绝任何 URL、命令、OAuth、环境、镜像等额外字段。JSON 请求最多 8KiB，无压缩；正文上限 64KiB/2000 行，完整祖先最多 128 个提交，缺父对象/超限失败，不截断来源。

响应仅 `version, nonce, jobHash, complete=true, lines[{line,commitSha}]`。摘要绑定整个任务和仓库身份；行号从 1 连续、数量精确，不返回作者/邮箱/正文/URL。不支持缓存、排队或自动重试。

计算器创建全新 bare 元数据，不加载原仓 config/refs/shallow/grafts；拒绝 alternates，禁 replace/lazy fetch/hooks/textconv/协议。固定 commit 和 literal path 只接受普通 blob，核对 Git blob SHA、正文 SHA256、字节数/严格 UTF8/行数，再逐行核对 porcelain 正文、连续行号及祖先来源。空文件 0 行，保留 BOM/CRLF，末尾 LF 不增加虚构空行。rename/merge 采用普通 Git blame，不启用 -M/-C/忽略空白。

## 宿主配置与信任边界

组件开发入口为 `npx tsx ops/blame-worker.ts`，**当前不应启动来提供产品服务**。独立宿主由 C 审核后配置：

| 变量 | 要求 |
|---|---|
| `BLAME_STORAGE_ROOT` | 可信绝对存储根，路径及其父目录不得经符号链接/junction 重定向 |
| `BLAME_REPOSITORY_MAP` | 绝对 JSON 文件路径，最多 64KiB；数组条目为 `{repo:{id,ownerId,owner,name}, relativePath:"owner/repo.git"}`，最多 100 仓，身份/目录唯一 |
| `BLAME_WORKER_TOKEN` | 独立服务令牌，32–256 个字母数字/下划线/横线；不是 OAuth，不传容器 |
| `BLAME_WORKER_IMAGE` | 管理员获准且预装的 Linux Node/Git 镜像，固定 `name@sha256:<64hex>`；禁止自动拉取 |
| `BLAME_WORKER_PORT` | 默认 8092，1024–65535，仅监听 127.0.0.1 |

服务 token 是整个可信 registry 的计算授权，不是逐用户授权。worker 不持有 OAuth、不能自行判断用户是否仍有权限，也不把“对象存在”当用户可读证明。未来门户必须前后复核用户/会话/凭据/仓库身份和固定原生文件证明；当前门户尚未接入。服务必须与门户/Gitea 分离部署，访问受保护，远程连接由 C 提供 TLS 代理与网络隔离，不能向浏览器暴露令牌或 Docker socket。

宿主需受信且不可被租户改写。路径检查不是原子映射：检查至挂载间有 TOCTOU，管理员必须保护根目录/映射/程序/镜像。不得承诺抵御有宿主写权限的攻击者。完整对象只来自指定仓库，但不从 refs 推导用户访问资格。

## 隔离与失败语义

只访问固定本地 Docker endpoint，Docker CLI 环境为白名单，不继承 OAuth/Git/远程 Docker 选择变量。`create --pull=never` 使用随机任务名和所有权 label；禁网/IPC、只读 root、非 root、drop ALL/no-new-privileges、1 CPU、256MiB 内存且不额外 swap、32 PID、nofile 128、16MiB noexec/nosuid/nodev tmpfs。仅两条只读 bind：objects 和计算脚本；无原仓 config、其它仓、业务库或 Docker socket。

创建后检查实际 Config/HostConfig/Mounts，不只检查命令参数。严格要求两条精确 bind 和指定 tmpfs；Docker Desktop 路径映射、tmpfs 在实际 inspect 中的呈现以及实际限制是否执行均**尚未验证**。当前保持失败关闭，不因命令替身通过而放宽或宣称兼容。

Git 单命令最多 5 秒，计算阶段总预算 20 秒，单命令输出 2MiB；容器 attach 最多 30 秒/输出 256KiB。image/create/inspect 和清理各有最多 5 秒预算，**30 秒不是整个 HTTP 生命周期上限**。HTTP 读体有超时，单并发无队列。任何任务结果均经严格解析；HTTP 失败统一空 JSON/503，不回显 stderr/私有路径。错误路由或服务认证失败 404，无 CORS。

无论创建/运行/解析是否失败，移除前都重新核对所有权 label，只清理本任务；无法确认所有权或清理成功抛 `BlameCleanupError`，宿主随即停止接单（503），需管理员排查。创建超时可能无法证明容器是否存在，不能冒称清理成功或删除不明容器。

## 未完成的验收门禁

1. C 提供获准预装 digest 镜像和可用 Linux 引擎；没有隐含启动/安装授权。
2. 全新虚构仓库下真实核对挂载只读、禁网、CPU/内存/PID/时间限制、超时清理、对象/refs 不变；真实证据通过才是 Task 2 GO。
3. GO 后才开发门户 API/默认关闭开关及真实 OAuth 前后授权，随后浏览器/课程回归。当前无新增门户路由、开关或 UI。
4. C 非作者安全/容量/生产签收、A 产品接入另列，作者单测不是生产验收。
