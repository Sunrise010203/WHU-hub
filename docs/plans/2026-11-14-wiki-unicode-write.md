# Unicode Wiki Lifecycle Implementation Plan

**Goal:** 完成现有Wiki生命周期的受限Unicode名称创建、正文编辑和历史保留式删除，补F13已知Unicode只读缺口。

**Assumptions:** 沿用户自主连续执行授权，不再索取已授权低风险B业务方案批准，不委派。原Gitea唯一数据源/四scope/非归档当前write；删除沿已有明确confirmHistoryRetained语义，不是历史擦除。无真实配置/旧服务/业务DB/A-C页面修改，只本地提交。

**Architecture:** 新默认false `WEB_WIKI_UNICODE_WRITE_ENABLED`须同时依赖Wiki write及Unicode read，不隐式开启任何能力；沿已有POST及输出形状，写的完整目录/页/返回JSON统一严格Unicode codec与UTF8。关闭时旧ASCII策略完全保留。新建仅NFC首字母、后续字母/组合标记/数字、≤200 UTF8字节（不猜复杂title→slug）；编辑仅原标题为同一Unicode词组加单空格、空格换短横线精确等于name，不能客户端更名；删除沿Unicode只读名称子集、当前页快照和历史保留确认。unavailable仍只允许显式Home初始化。所有写保留原单次派发、多轮完整观察/其它页summary/身份精确grant、派发后未知503不重试/回滚/恢复；无CAS/事务/原子撤权/持久幂等。

**Tech Stack:** TypeScript/Fastify/node:test/Gitea/Playwright。

1. 新`scripts/verify-wiki-unicode-write-gate.ts`与CLI：全新虚构实例普通writer真实创建多语NFC名/编辑日文空格标题不更名/删除Unicode当前页并Git直接核对历史字节；只读/归档/单元关闭/撤权、重复与错误If-Match、Home和普通Git refs不变。若原生映射不满足则保留真实失败、调整可证明的子集或NO_GO，不用双写补偿。
2. 新`server/wiki-unicode-write.test.ts`先红：flags依赖/旧策略、混合目录真实三个生命周期、名称/标题/编码边界、unknown/bad UTF8/总量、旧revision/跨actor、late及postdispatch权限/凭据/单元/状态/审计失败。修改仅`.env.example`、`server/wiki.ts`、`server/wiki-routes.ts`及`server/gitea.ts`的固定raw404 GET opt-in名称策略复用现有流程；辅助请求数不增加，不动更名/历史正文NO_GO。
3. 新真实四scope双context OAuth脚本验证原生产品写而非mock：普通writer创建/编辑/删除Unicode、两处native201/200/204后fixture撤权未知保留、标签外不相关页/普通refs保留、私库撤权/退出/原生历史字节；旧ASCII生命周期、Unicode只读及历史OAuth兼容复验。
4. 源码本地冻结提交，专项/全服务/类型构建/原生/OAuth与工作台回归；历史证据先备份逐SHA恢复，保留全部失败/诊断/最终证据、源码manifest/cleanup/凭据模式扫描/SHA256SUMS/index原始字节。更新契约、台账/矩阵/路线/AC和回执，成功才累计53+1，不按接口/测试重复计数。无新UI/全浏览器/课程/非作者/容量/生产签收，不能宣称F13或全B完成。
