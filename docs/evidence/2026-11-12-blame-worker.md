# B 进展回执：独立只读 Blame worker 组件

## 结论

**组件验证通过，真实隔离门禁未完成，门户 Blame 不可用。** 用户已批准[独立 worker 设计](../superpowers/specs/2026-11-12-blame-worker-design.md)，执行[计划](../plans/2026-11-12-blame-worker.md)。基线 `5bb9555`，设计/计划 `56e274f`，本地组件提交 `8b27c6f`，分支 `codex/b-blame-worker-20261112`。

本批新增业务完成数0，累计仍28个能力/修复子项，不是完整大包数。F12 从原生方案未实现进入替代组件开发/资源依赖，**不是 F12 或全 B 完成**。原生 API [NO_GO](2026-11-12-file-blame.md) 保留，不以文件级历史假装逐行 Blame。

## 本批实现与验证

严格任务/响应及完整摘要绑定、可信仓库映射、单并发内部 HTTP 服务、独立离线计算器和 Docker 生命周期封装已实现。无 OAuth 传入计算器，无网络/checkout/仓库代码执行；只挂单仓 objects，创建全新 bare 元数据。固定提交的普通 blob、Git/SHA256 摘要、严格 UTF8、正文/行数、完整最多128祖先和逐行归属核对，失败不截断。配置及信任/TOCTOU/清理边界详见[组件交接](../backend-blame-worker.md)。

| 检查 | 本批结果 |
|---|---|
| worker专项 | 16/16，通过；虚构 Git、HTTP 和 Docker 命令替身 |
| 全服务 | 858/858，通过；基线842＋本批16 |
| TypeScript/Vite构建及最终tsc | 通过 |
| 只读资源前置检查 | RESOURCE_UNAVAILABLE，脚本退出2，符合缺资源语义 |
| 真实容器运行/隔离/硬限制/超时清理 | NOT_RUN，不能用参数/配置替身单测替代 |
| 门户Blame API/开关/UI | 未实现，Task 2未GO，Task 3未开始 |
| 产品真实OAuth、206主浏览器、7课程/Pages | NOT_RUN，不借用旧批结果 |
| 非作者/生产验收 | 未完成，无推送/合main/部署 |

专项包括 old/new SHA、Unicode/空行/无末尾LF/CRLF/BOM/空文件/option-like路径、rename/merge、128祖先成功/129拒绝/缺父对象且不加载原 shallow；错误blob/hash/行/字节数、二进制/非法UTF8/非普通文件/alternates拒绝；不加载原config/replace refs；摘要跨计算器/宿主一致。HTTP错误认证/未知仓/非法超大JSON/伪造回执拒绝，busy和清理不确定后停止接单。模拟Docker覆盖创建/运行失败、配置拒绝、响应绑定、清理失败、清理前所有权核验及不删除非自有容器；不代表真实进程超时或真实隔离已测。

先红日志是缺模块的文件级1失败，不声称16项全红。首轮7项中1项是错误测试预期：新增末尾LF也改变第三行，按Git实际结果修正为新提交，未为迁就测试改算法。随后TypeScript对测试fetch Buffer的类型拒绝，改显式Uint8Array并重跑。后续补BOM用例真实复现1项失败：TextDecoder默认移除BOM导致正文核对拒绝，修正为保留BOM后完整重跑16专项/858服务/构建/tsc。所有失败及修正前通过日志另存，不覆盖成成功。

## 资源边界

只访问固定本地 `dockerDesktopLinuxEngine` endpoint，白名单子进程环境，不使用远程 Docker 配置。当前引擎不可用，获准 digest 镜像未配置；`runtime-preflight.json` 的 `containerExecuted/isolationVerified/portalIntegration` 均 false。没有启动 Docker/VM、拉取/构建镜像或启动容器。

真实 mount只读/禁网/CPU内存PID/超时清理、Docker实际inspect的路径及tmpfs表现仍需获准资源验证；当前严格核验失败关闭，不放宽配置冒称兼容。Git单命令5秒/计算20秒、attach30秒，创建检查和清理另有预算，不承诺整个HTTP30秒。宿主token仅为服务间授权，不能代替未来门户前后用户权限验证。

## 保全

原始目录 `blame-worker-20261112/` 保存成功/失败日志、资源报告、历史前后摘要、cleanup、验证状态、源指纹与 SHA256SUMS。源码指纹包含 **ops/计算脚本/控制器**、server/shared/scripts/src/tests及配置依赖，基于最终受测冻结字节；Git源码blob另记，不将换行规范化误作未测。原始证据逐份验证磁盘/index/HEAD字节一致。

417份历史证据只读SHA256全部一致，没有覆盖/恢复。原两份他人文档SHA/mtime、node_modules junction和共享安装保持；static当前10.1.10/原共享10.1.7。4180/4480/4482/4606/4498/8092无测试监听，虚构Git单测目录已清理。未改真实.env、业务库、旧服务或共享安装。

下一门禁需C提供可用Linux引擎和获准预装digest镜像，真实隔离通过后才实施门户前后授权/默认关闭开关和产品真实OAuth；本批不替用户启动/安装资源，不将资源检查当隔离GO。
