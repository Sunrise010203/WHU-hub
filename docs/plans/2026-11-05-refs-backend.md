# 分支与标签后端 Implementation Plan

> 使用 executing-plans 逐项执行。用户确认上一批契约后启动；不代表 A/C 独立签收或生产批准。

**Goal:** 实现带类型分页列表、精确解析与固定 SHA 新建分支/标签，保持旧 branches 接口兼容。

**Architecture:** 复用现有用户 OAuth/会话、securityAccess、CSRF、维护门禁及安全审计。Gitea 是 ref 的权威来源，新建只调用一次原生 POST，任何不确定结果停止且不重试；Demo 只读已有样例分支，禁止新建。

**Tech Stack:** TypeScript、Fastify、GiteaAdapter、Node test、真实隔离 Gitea 与 OAuth/Playwright。

## 实施与验证步骤

1. 新增 `server/refs.test.ts`，先验证模块缺失时红灯。覆盖严格参数、UTF-8/NFC/Git 名称、固定 SHA、分支/标签同名、附注对象、分页、空仓、权限/撤权、重名/并发、异常/超时及审计失败。
2. 新增 `server/refs.ts`，提供最小 list/resolve/create 服务；分页固定 20，满页保守 hasMore；列表核对标签目标提交，精确解析附注链最多 4 层，不跟随任意 URL。
3. 在 `shared/contracts.ts` 添加已确认的 RefKind/RepositoryRef/RefCreateRequest/RefCreateResult；新增 `server/ref-routes.ts` 并在 `server/app.ts` 注册三条路由。`WEB_REFS_ENABLED=false`，读取不受写入开关控制。
4. 定向测试转绿，再完整 `npm test` 与 `npm run build`。不修改其他功能的校验器/接口形状，不重构相邻代码。
5. 新增 `scripts/verify-refs.ts`，集成到原隔离联调；使用全新私有仓库与两个真实 OAuth 身份验证创建/读取/重复/过期/并发、原生保护、只读与撤权、元数据审计及旧接口兼容。只在该新隔离门户启用 ref 开关。
6. 运行 `npm run verify:collaboration`；保留失败尝试及脱敏报告。无 UI 改动，不将历史 43 项浏览器回归当成本批测试。
7. 更新 API/契约/合成夹具，新增 `docs/backend-refs.md` 与 `docs/evidence/backend-refs-20261105.json`；运行 JSON、链接和 diff 检查，确认原有截图与其他协作者修改保留。

证据目录：`E:/WHU-hub/review-20261105-b-refs-backend/`。不读取已有凭据/环境文件，不部署、不创建执行器、不运行项目代码/真实模型、不提交/推送。

## 成功标准

目标 ref 唯一且指向用户固定提交；附注对象 SHA 与 commit SHA 分开；同名不同 kind 不串用；失败不覆盖/强推/自动清理；新建后不可确认则 503 unknown；每次响应前复核当前授权。原有协作、网页文件提交和原生探测全量回归。

缺少独立评审、分布式幂等、所有传输撤权、生产压力与安全运行条件时，继续默认关闭新建，不能宣称整个 P2 或 GitHub 功能对齐完成。
