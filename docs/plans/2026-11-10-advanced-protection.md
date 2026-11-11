# Advanced Protection Implementation Plan

> 使用 executing-plans 延续用户批准的全量 B 计划，当前独立工作区顺序执行，不委派、不提交或部署。

**Goal:** 验证并接入原生 CODEOWNERS 审核及签名提交约束；仅实际生效的能力进入独立默认关闭的管理接口。

**Architecture:** Gitea 是规则和合并结果权威。推荐原生规则最小 PATCH，保留既有规则其余策略；不自建规则解释器或假装门户预检能控制 Git 通道。自算 CODEOWNERS 会与原生模式语义冲突，故不采用；只显示源码不能完成强制策略，故不作为替代完成。

**Tech Stack:** TypeScript、Fastify、Gitea28.2、Node test、Playwright OAuth。

## Task 1：原生执行门禁

Files: `scripts/verify-advanced-protection.ts`、`scripts/verify-collaboration.ts`。

1. 新虚构私有仓库及账号；保存保护schema和完整原生rule字段。
2. CODEOWNERS只写固定测试文件；无审核/非owner审核合并拒绝，明确owner审核后同head普通合并成功。准备审核仅fixture，不开放危险review POST。
3. require_signed_commits开启时无签名head合并拒绝，关闭后同head成功；检查管理只读/写非admin拒绝，PATCH是否保留其它字段、分页与非CAS语义。
4. Run `node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --advanced-protection-gate`。无法证明生效的项保留NO_GO，不以schema存在代替强制验证。

## Task 2：失败测试与有界实现（门禁通过的子集）

Files: 新 `shared/advanced-protection.ts`、`server/advanced-protection.ts`、routes/test，app注册和默认false开关。

1. 先写缺模块失败测试，再实现读取/更新。绑定repo/branch/rule及完整hash；要求repo admin、非归档，限制可完整证明的单一精确保守规则，不修改通配/绕过allowlist规则，不重置其它选项。
2. 明确confirm/nonAtomic/expectedRevision，CSRF/Origin/维护，会话/权限及规则前后复核；原生PATCH一次、核对只有允许字段变化；后派发失败未知，不重试或回滚。
3. 字段畸形/分页截断/重排/撤权/logout/未知结果/保留其它策略测试。原生不具备CAS，不能宣称强一致。不能把检查context名称当可信CI发布者绑定。
4. Run专项、全服务、构建；缺乏实际签名正例不得宣称完整签名信任链或Git双通道验收。

## Task 3：真实OAuth与交接

Files: 新OAuth验证、接口/证据、全量台账。

1. 全新OAuth账号验证admin成功、非admin拒绝，准确rule字段保留、stale与撤权、故障注入未知核对，不通过门户提交审核。
2. 先服务/构建，再主浏览器，最后课程/Pages完全串行；源码指纹/旧证据恢复/原服务健康。
3. GO子集与原生限制分别记录，无新UI/真实环境配置/提交/推送/部署。C的签名信任链、Git协议通道和可信CI发布者、A/C签收继续单列；全F07/B未完成。

## 2026-11-11 收尾结果与范围修正

- Task1实际GO仅CODEOWNERS：缺owner/非owner审核405、明确owner批准后同head200。签名要求可拒绝unsigned，但禁用后正向merge回执仍405，原因未证实；签名写策略维持NO_GO，不实现或重试merge以凑通过。
- Task2的19项测试及受限接口已完成；只PATCH `block_on_codeowner_reviews`，单精确保守规则、源码/head/hash及权限前后复核、非CAS确认、结果未知不重发。基础PUT对advanced规则仍409。
- Task3原生/OAuth在全新 `.runtime/phase2-isolated-1794382693742/` 重新验证：原生3组观察/GO边界，真正OAuth6组通过。已补接口 `docs/backend-codeowner-protection.md` 和证据 `docs/evidence/2026-11-11-codeowner-protection.md`；候选合集从包验证结果另见随包acceptance，历史Pages695/200/7覆盖同源码不代替新环境重验。
- CODEOWNERS管理子集完成作者验证；原计划“签名关闭后同head成功”未实现目标，明确保留未完成，不将整项高级保护或全F07标完成。没有新UI、真实环境开关变化、提交/推送/部署。
