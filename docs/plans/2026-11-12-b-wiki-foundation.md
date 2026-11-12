# B Wiki 原生适配实施计划

> 用户确认Wiki列表/正文、创建/编辑/删除与权限/归档/真实OAuth范围。使用writing-plans/executing-plans，串行执行、不委派；学校统一登录排除，只本地提交，不推送部署，不碰真实环境。

**Goal:** 实现原生Wiki最小后端生命周期，不将Issue改名或宣称独立Discussions已完成。

**Architecture:** Gitea唯一内容真相源；不自建Wiki表、不抓取外链或执行Markdown。复用MetadataContext实时仓库授权，读取需read、写入需write且非归档/原生Wiki单元启用，无扩OAuth scope。读写分别默认关闭。原生实测后冻结合法名称/分页/返回模型；不猜slug转换或CAS。双快照预检、单派发、写后回读/最终授权、ID/摘要审计；派发后失败503未知，不重试/补偿。原生不足或有未解决破坏性行为的操作不得伪装完成。

**Tech Stack:** TypeScript、Fastify、Gitea28.2.0、Node test、Playwright。

## Batch 1：原生门禁 → verify: 新实例可重现实际行为

Files: scripts/verify-wiki-gate.ts、scripts/verify-collaboration.ts。

1. 新虚构账号/私库，原四scope；保存Wiki swagger、page/list字段、未初始化404语义、仓库Wiki开关与external字段。
2. 实测Home/普通页创建、read读取与write编辑/删除、base64、名称规范化/重复、分页、错误If-Match、修订sha/删除状态。主仓库refs与其它Wiki页不受影响。
3. 实测归档/关闭Wiki单元/撤权与只读scope；记录失败而非按schema断言成功。Wiki git历史保留、初次创建副作用等明确公开。
4. 能力门禁通过后冻结最小契约；名称若原生有复杂转换则仅接受不变的安全子集，不允许客户端重命名/路径穿越/任意URL。

## Batch 2：测试先行与最小实现 → verify: 专项/全服务/构建

Files: shared/wiki.ts、shared/contracts.ts、server/wiki.ts、server/wiki-routes.ts、server/wiki.test.ts、server/app.ts、server/gitea.ts、.env.example。

1. WEB_WIKI_ENABLED=false / WEB_WIKI_WRITE_ENABLED=false，write依赖read；GET /repos/:id/wiki/pages与/pages/:name，POST /pages创建、POST /pages/:name编辑、POST /pages/:name/delete删除。
2. 仅投影名称/正文/修订摘要，不返回作者邮箱、clone/外链URL；正文为有界UTF8纯Markdown，不加载链接。拒绝外部Wiki、未知单元状态/非法上游格式、超限与部分列表。
3. 先写失败测试：默认关闭/依赖/strict flags，严格query/body/HEAD/容量/CSRF/维护；read/write/admin差异、归档/禁用、不可变仓库/actor/凭据、名单/正文变化、原生403不能当删除或空成功、身份/session途中撤销。
4. 创建基于完整清单预检，编辑/删除基于当前内容+精确修订；显式confirm/nonAtomic，删除明确不可自动恢复。派发后异常、回读不一致或审计失败均未知503，单次原生调用，无补偿。
5. 核对其它页面与主Git refs，专项→npm test（基线820）→npm run build；本地分批提交，不开放UI或真实开关。

## Batch 3：真OAuth与保全 → verify: 最终源证据/Git摘要/clean

Files: scripts/verify-wiki-portal.ts、docs/backend-wiki.md、docs/evidence/2026-11-12-b-wiki-foundation.md、新原始证据目录、全量计划/完成台账。

1. 新真实四scope双context验证列表/正文/创建编辑删除，read拒绝、writer成功、归档/禁用/撤权/退出、旧revision/no-op和原生数据/其它页/主refs不变。无上游mock/page.route/业务表种行，ID/摘要持久审计只读核对。
2. 只验证已有页面兼容，不冒称新Wiki UI；构建、真OAuth、206主浏览器、7课程/Pages严格串行。348份历史证据先备份、本轮另存、原字节恢复。
3. 保存所有成功/失败日志、JSON、源码指纹/SHA256；检查测试监听关闭、原两文档SHA/mtime/junction/共享依赖不变，磁盘/index/HEAD摘要一致并最终clean。
4. 原累计27个后端子项，本批按实际交付能力明确归并，不拆接口凑数量，不将F13/B全量结项。独立Discussions、完整Wiki历史/附件/重命名/UI/非作者/生产仍单列。


## 执行结果（2026-11-12）

- Batch 1完成：最终原生四组通过，实际title必填/codec/分页/404/外部Wiki/非CAS/历史保留边界见契约；此前失败原样保留。
- Batch 2完成：ca3d095，22新增专项、842全服务/构建及最终类型检查通过。首次真OAuth发现mock缺title约束，按真实拒绝先复现再修复；不接受客户端rename、复杂codec派发前拒绝。
- Batch 3完成：真实四scope双context OAuth八组/10条摘要审计、206主浏览器后7课程/Pages串行通过；348份旧证据恢复、44份原始证据及403源码指纹保全，测试监听/他人文档/共享依赖检查通过。回执 `docs/evidence/2026-11-12-b-wiki-foundation.md`。
- 本批限定Wiki基础生命周期按1个子项计，累计27→28；F13仍IN_PROGRESS。仅本地提交，未推送合main/部署/启用真实开关，学校SSO排除。完整Wiki/独立Discussions与其余全B缺口不结项。
