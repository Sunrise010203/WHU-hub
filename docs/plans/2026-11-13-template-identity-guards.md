# Issue Template Identity Guard Implementation Plan

**Goal:** 验证并修复既有Issue模板读取在刷新身份与固定请求身份不是同一引用时的凭据/精确grant一致性缺口；不新增业务能力或接口，累计仍52。

**Architecture:** MetadataContext持有用于固定原生请求的identity，refresh返回的identity可以是新对象；模板helper必须在初始及每次access同时核对两者的actor/token/精确受支持grant，不只核对刷新结果。复用已有actor digest，不改全局MetadataContext或其它模块，不增加存储/开关/scope。不是生产漏洞利用证明、事务撤权或ABA防护。

**Tech Stack:** TypeScript/node:test/Fastify/Gitea/Playwright。

1. 失败先行：独立服务回归，固定identity与刷新身份分离；初始不一致（token/grant）不派发，两个观察后固定凭据/支持grant变化必须401且不调用proof callback。稳定新对象/集合顺序正常读取；旧摘要及forms/Markdown proof消费者均覆盖，不以只变刷新对象的旧测试代替。
2. 最小修复issue-templates.ts两处准入，不改HTTP或模板投影/规则/创建行为。专项全量、类型及全服务、构建通过后冻结源码。
3. 全新原生/真实四scope OAuth复验模板read、forms、表单submit及Markdown应用；服务身份分离夹具不声称全部真实OAuth注入。既有工作台回归前备份历史证据，新输出另存逐SHA恢复。更新既有契约/台账/当前状态/AC、保留全部红与原始输出，凭据模式与SHA/index字节核验后仅本地提交。

用户持续执行目标不改变边界：学校SSO排除，不委派，不触A/C页面、真实.env/DB/既有服务/共享依赖；不push/合main/部署、不扩权/不可逆或真实外部执行，不代签非作者/容量/生产。不重复把守卫修复算新能力，不能标记全B完成。
