# Isolated Blame Worker Implementation Plan

> 使用executing-plans串行执行，不委派。用户已确认替代设计；先失败测试，最小实现，再验证。仅本地提交，不启动/修改旧服务，不拉镜像，不部署。

**Goal:** 实现并验证无凭据的离线Blame worker组件，真实隔离门禁通过才接入门户；缺资源不冒称完整功能。

**Architecture:** 独立worker宿主接受固定任务，服务密钥认证、可信registry映射和单并发，预装digest镜像中禁网/只读/限资源计算。门户不执行Git、不持有Docker权限；原生API旧NO_GO保留。

**Tech Stack:** TypeScript、Node、Git porcelain、Docker Linux、node:test。

## 2026-11-12 执行回执

- Task 1 组件代码/单元验证已完成，本地 `8b27c6f`；专项16/16、全服务858/858、构建/tsc通过。Git算法与模拟Docker检查不算真实隔离。
- Task 2 `RESOURCE_UNAVAILABLE`，未完成：Linux引擎不可用，获准预装digest镜像未配置；只读检查脚本已实现，不启动引擎/不pull/build。
- Task 3 未开始：真实隔离未GO，不接入门户或新增假成功/拒绝接口。
- Task 4 受限交接见 `docs/evidence/2026-11-12-blame-worker.md`，保存失败/成功日志、417旧证据只读摘要、含ops的源指纹和环境核对；新增业务完成0，累计28不变。

## Task 1：worker组件（先做）

Files: shared/blame-worker.ts、ops/blame-compute.mjs、ops/blame-worker.ts、server/blame-worker.test.ts。

1. 严格任务/响应校验及摘要、可信仓库映射和容器参数先写失败测试。`npx tsx --test server/blame-worker.test.ts` 应缺模块失败。
2. 最小实现：每任务只读objects挂载，fresh bare metadata、拒绝alternates、不加载原仓config，固定SHA+literal path，原生blob/正文摘要、完整有界祖先及porcelain逐行核对；不输出作者/正文。
3. 用全新.runtime虚构Git仓库测UTF8/空行/末尾换行/CRLF/空文件/不同提交/merge/rename；这些是直接Git算法测试，不是容器隔离验收。不运行仓库代码。
4. 独立HTTP服务：固定POST/服务认证、严格有界请求、可信registry、单并发/无队列、超时清理自有容器/无法确认清理停止接单；无用户URL/token/command/path和无镜像拉取。
5. 专项→`npm test`（基线842）→`npm run build`，修正后重复，冻结源并本地提交。

## Task 2：真实隔离门禁（资源条件）

Files: scripts/verify-blame-worker-runtime.ts。

1. 只读检查Docker Linux引擎与管理员指定预装digest镜像；不启动Docker/VM、不pull/build。
2. 资源可用才在全新fixture验证真实容器mount只读/禁网/资源上限、输出及私库refs不变、超时清理；须有成功证据，不以参数单测替代。
3. 当前引擎不可用：保存RESOURCE_UNAVAILABLE报告，保留Task 2未完成，不扩大宿主执行，不伪造镜像或成功回执。

## Task 3：门户接入（仅隔离GO后）

Files: server/file-blame.ts、server/file-blame-routes.ts、shared/file-blame.ts、server/app.ts、.env.example、专项及真OAuth脚本。

1. 前后身份/凭据/权限/仓库身份，严格commit/path/GET-HEAD、原生blob/正文证明；一次服务计算，无自动重试，严格回执绑定/完整性；默认关闭，不扩scope/无新UI。
2. 先红测后实现，真实四scope双context OAuth及最终206浏览器再7课程串行；历史证据保全。没有Task 2成功不得把Task 3算完成。

## Task 4：受限交付

Files: docs/backend-blame-worker.md、docs/evidence/2026-11-12-blame-worker.md、新原始目录及全量台账。

1. 分清组件测试通过、真实隔离未验证和完整Blame未交付；无成功门禁累计仍28，不以组件/拒绝接口增加业务完成数。
2. 保存成功/失败日志、RESOURCE_UNAVAILABLE、源码指纹/原始SHA256；417旧证据只读前后校验。环境/原两文档SHA-mtime/共享依赖不变，原始证据磁盘/index/HEAD校验，本地提交clean。
