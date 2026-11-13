# Wiki Historical Body Native Gate

**Goal:** 核实当前原生REST是否能用固定SHA读取同名页面的旧正文，不把当前页/历史清单冒充历史正文。不新增恢复/写入/权限/UI/数据库。

**Architecture:** 已有真实Wiki schema的当前正文接口无ref声明，历史接口只提供提交摘要。本批在全新虚构实例创建明确不同的两个版本，记录schema、有效旧SHA和不存在SHA的ref行为及refs/撤权。只有确实返回旧正文并绑定SHA、拒绝不存在版本后才考虑产品接入；不支持则NO_GO、不计能力完成，并继续其它独立B业务。

**Tech Stack:** 既有Gitea28.2.0隔离harness、TypeScript/assert，精确原四scope。

基线为已包含阶段发布与A界面更新的`214d8aa`。用户要求连续直接开发，不重复展示方案等待确认。真实配置/业务库/旧服务/共享安装不动，不委派；仅新虚构夹具写入，不推送部署。

1. 新增`scripts/verify-wiki-revision-gate.ts`及harness单独`--wiki-revision-gate`入口，禁止掉入完整联调或把NO_GO当产品通过。
2. 运行并保存原生结果；失败原样保留，若ref被忽略或无法区分当前页则无新产品接口/开关，不修改旧Wiki读取。
3. 保留门禁证据与缺口；继续F12跨仓PR搜索的独立原生门禁、失败先行实现和最终验证，不重复既有普通Issue搜索计数。
