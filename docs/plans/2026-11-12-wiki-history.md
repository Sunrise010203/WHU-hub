# Wiki page history implementation

用户要求直接继续B开发、不再展示方案等待决策；在既有全量F13职责内串行推进只读历史。学校SSO排除，独立工作区/新虚构实例、仅本地提交，不推送部署，不扩scope。

**Goal:** 交付默认关闭的当前原生Wiki页面完整有界提交历史API，不冒称历史正文/恢复/重命名支持。

**Architecture:** 复用WikiContext授权/单元/身份/仓库绑定；原生revisions为唯一来源。独立WEB_WIKI_HISTORY_ENABLED依赖WEB_WIKI_ENABLED；GET/HEAD无正文/query。只投影SHA与有界提交message，不返回author/email/URL。最多100提交/6页，两次完整观察及前后当前页/授权核对；不截断，不承诺CAS。

**Tech Stack:** TypeScript/Fastify/Gitea28.2.0/node:test/真实OAuth。

执行记录：源提交30ddde7；新增专项11/11、受影响33/33、全服务869/869、构建/tsc通过；最终原生4组/精确四scope双context OAuth4组通过，52条历史真实跨页。最终浏览器/课程及444历史保全结果见 `docs/evidence/2026-11-12-wiki-history.md`。新增限定能力1，累计29；非全F13/B结项，仅本地提交，Blame资源依赖不变。

1. 全新实例原生门禁验证真实schema、分页/计数/目标页归属、read/归档/禁用/外部/撤权、refs不变；通过才实现。
2. 先写失败测试：开关/严格输入/脱敏、完整分页/预算/异常count/重复/缺失/正文上限、前后身份权限及当前页变化。
3. 最小实现shared/wiki.ts、server/wiki.ts/wiki-routes.ts与.env.example；无新UI/DB/写操作。运行专项/全服务/构建。
4. 新实例精确四scope双context真实OAuth覆盖历史输出/普通read/归档/禁用/撤权/退出/无产品写审计，旧Wiki操作兼容；最终主浏览器再课程串行，保存新证据后恢复444历史文件。
5. 冻结受测源本地提交，文档/台账/失败成功原始日志、源码指纹/摘要/环境与Git字节核对后交付。原生能力失败即保持缺口，不以mock结项。
