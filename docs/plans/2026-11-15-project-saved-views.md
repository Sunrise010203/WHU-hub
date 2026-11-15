# Projects保存视图实施计划

**Goal:** 补F09个人及仓库共享查询定义的持久化，不缓存或复制原生卡片。
**Architecture:** 独立默认关闭开关，依赖VIEW/LOGIC/READ；Node SQLite专用配置库，绑定Gitea origin、仓库id/owner/name和Project编号。个人仅创建者读写；共享当前仓库读者读、当前写者管理。固定当前身份/凭据/精确grant，操作前后实时授权及原生Project存在性核验；apply复用完整projectView，不把数据库当业务授权源。
**Tech Stack:** TypeScript/Fastify/node:sqlite/Node test/隔离Gitea真实OAuth，无新依赖。

沿用户要求自主实施、无子代理、仅本地提交。学校SSO、A/C前端、真实.env/业务库/旧服务、push/合main/部署均排除。历史2453份证据先逐字快照。

## 契约与取舍
- WEB_PROJECTS_SAVED_VIEWS_ENABLED=false，true依赖WEB_PROJECTS_VIEW_LOGIC_ENABLED=true及VIEW/READ。禁用不打开或创建DB。生产必须显式绝对持久PROJECT_VIEWS_DB_PATH；开发默认.runtime/project-views.sqlite，测试默认:memory:。
- /api/portal/v1/repos/:id/projects/:projectId/saved-views：GET/HEAD分页20；POST创建{name,visibility:'personal'|'shared',query:原view字符串值对象}。单个/:viewId GET/HEAD；POST /update {revision,name,query}；POST /archive、/restore {revision}；GET/HEAD /apply。query规范化后保存与返回，where仍为JSON字符串。schemaVersion=1，UUID，revision正安全整数；name最多160UTF8字节，无控制字符。
- visibility、creator、repo/project不可更新，避免私有视图被无意公开。无永久删除，用archive/restore可逆替代；归档视图可读不可apply。列表默认archived=false，可明确archived=true，page<=10000，无截断假完整。
- 每个Project每个个人及共享域最多100条（含归档）；事务化数量限制，SQL revision CAS；同名可存在，不靠标题唯一识别。更新返回完整新revision。无客户端create幂等键，丢失响应须先列表核对，不能盲目重试。
- 所有读取需当前原生Project可见；个人修改不需仓库写但归档仓库不允许配置修改；共享创建/更新/归档恢复需当前write。只存查询，不验证查询所指label/column是否仍存在；apply依现有实时视图语义返回空或404/422等，禁止降级忽略条件。
- 持久scope绑定仓库id/ownerId/owner/name：更名/转移后旧定义不可访问，不自动迁移。仅origin不能识别同源Gitea重装后id复用，须停机隔离旧配置库，不得直接关联新实例。备份需停门户并与Gitea同一恢复点，包含SQLite WAL；本批不改变现有自动备份脚本或声称生产恢复验收。
- 请求前后均核验实际dispatch与独立刷新身份、token、grant/仓库/Project单元。配置写后终检/审计失败409 SAVED_VIEW_WRITE_UNCERTAIN，可能已生效；只读核对，不盲重试。原生与SQLite不是分布式事务，响应之后的原生撤权不能消除，该边界明确保留。

## 步骤与验证
1. 保存历史证据；新测试先红：CRUD、个人隔离/共享写权限、CAS、分页/容量、archive/restore、严格输入/CSRF/默认开关、重启/origin、撤权与注销终检。
2. 最小实现shared契约、store、routes、app注册和.env.example；复用projectView与项目解析，绝不新增原生写或scope。专项测试/类型通过后源码冻结本地提交。
3. 全服务/Projects专项/类型构建；隔离原生及真实OAuth CRUD和跨身份apply/撤权/重启，既有view回归；未经实测不计新交付、不把全B标完成。
4. 源码指纹/历史SHA保全，新证据-text+SHA256SUMS+Git原始index校验；更新契约/状态/台账/交接/回执，清理仅本轮实例。本批完成才67→68限定能力，非完整包、全B或生产完成。
