# B Star、关注和用户资料读取实施计划

> 使用 brainstorming / writing-plans / executing-plans。延续用户全量B、自主连续执行授权，当前会话串行执行、不委派；学校SSO排除，只本地提交，不推送部署，不动真实环境。

**Goal:** 交付本人Star/取消Star、关注/取消关注、可见个人用户最小资料读取三个后端子项；累计按24＋3记，不把F11整体结项。

**Architecture:** Gitea唯一真相源、原四scope不扩权，新读/写独立默认关闭，写依赖读。只操作登录者自己的关系，不接收actor/token/外部URL；关系用原生固定GET的204/精确404判断，403不当不存在。快照绑定actor与目标ID/规范名/当前可见性/关系，双预检非CAS、单次PUT/DELETE、写后回读及最后授权；派发后任何失败503未知，不重试/补偿。资料只投影id/login/name/description，不透传邮箱、头像URL、活动或人员权限字段。

**Tech Stack:** TypeScript、Fastify、Gitea28.2.0、Node test、Playwright。

## 方案与边界

- 采用原生关系标量查询/用户最小投影；不选本地关系副本（双真相源），也不枚举完整关注/Star列表来猜单项状态（分页/隐私/资源风险）。404须固定认证GET且前后目标/当前身份仍成立，不能从普通适配器隐藏403推断false。
- Star是本人偏好，不要求repo write；有当前read即可，归档可用。不能借Star扩大仓库访问/订阅，撤权后即使原生保存Star也不返回私有目标。
- 用户目标必须当前原生可读、个人User、规范login和精确ID。本人可读自己的最小资料；其它用户仅public可见性，limited/private明确隐藏，不猜原生权限，也不透传邮箱/头像/URL。关注仅其它public个人用户，不支持自关注/组织账号；这些限制不代表完整社交或组织关注完成。
- Star/关注非原子：最后预检后原生客户端仍能并发改变关系；没有CAS，不保证只改变“这一版本”的关系。原生行为可能产生活动/通知，不能承诺无副作用；不提供任何群发/批量/自动关注。
- 无新UI、活动流/贡献图、关注人/Star列表、计数或第三方资料抓取；不读取资料中的URL、不执行仓库代码。

## Batch 1：原生能力核验

Files: `scripts/verify-social-gate.ts`、`scripts/verify-collaboration.ts`。

1. 新虚构用户/私有仓库、原四scope；实测只读成员Star读写/归档/撤权、精确204/404、读scope写拒绝、重复/错误If-Match、订阅/refs不变。
2. 关注/取消、自关注、可见性实际变更及public/limited/private读取行为；记录schema不等于行为。无新组织写scope/管理员代办。
3. 保存原生结论再冻结契约，失败/NO_GO不得当功能完成。能力不足则明确待办，不用假成功替代。

## Batch 2：三项后端与测试

Files: `server/social.ts`、`server/social-routes.ts`、`server/social.test.ts`、`shared/social.ts`、`shared/contracts.ts`、`server/gitea.ts`、`server/app.ts`、`.env.example`。

1. `WEB_SOCIAL_ENABLED=false` / `WEB_SOCIAL_WRITE_ENABLED=false`，GET `/repos/:id/star`、POST同路径 `{expectedRevision,confirm:true,nonAtomic:true,starred:boolean}`。
2. GET `/social/users/:login` → 最小资料；GET `/social/following/:login`、POST同路径 `{expectedRevision,confirm:true,nonAtomic:true,following:boolean}`。
3. 先失败测试：默认关闭/依赖/严格flags和body/query/HEAD、精确grant/身份/CSRF/维护、目标身份/可见性变化、私有仓库撤权、伪403/404、未知状态、no-op/旧版本、派发后失败单次未知、ID-only审计/审计失败。
4. 最小实现并绿，复用现有当前身份/MetadataContext与审计，不改旧资料、订阅、排行榜、组织或OAuth策略。受影响和全服务/build通过，本地提交。

## Batch 3：真OAuth、回归与累计台账

Files: `scripts/verify-social-portal.ts`、`docs/backend-social-foundation.md`、新证据目录、B全量计划/完成台账。

1. 新真实四scope OAuth双context验证三接口、只读/归档Star、关注/取消/私密资料、旧revision/拒绝、原生关系与refs/订阅/其它用户不变；无page.route、业务表种行或mock上游。
2. 新API没有UI，只验证旧页面兼容和撤权清私有内容/退出；审计只读核对。最终服务/build、完整主浏览器后课程/Pages严格串行；307份历史证据先备份、另存本次报告、逐字节恢复。
3. 原始成功/失败日志、JSON、源码指纹/SHA256随Git；检查本轮监听关闭、原两文档SHA/mtime/junction/共享依赖不变，最终clean。
4. 明确累计24＋本轮实际完成子项；F11其它活动/贡献/发现及完整UI/非作者/生产仍未完成。不能用子项与23大包相加算百分比。

## 执行结果（2026-11-12）

- 三批均完成本轮限定验证：原生四组、20新增服务测试/全服务820、构建/类型检查、真四scope双context OAuth六组、206主浏览器后7课程/Pages串行通过；最后只调整截图等待，单独类型检查与真实OAuth再次六组通过，产品源码未改。
- 原生自关注及私密目标关注204、limited资料200，门户独立收紧；settings PATCH忽略visibility，夹具改通过原生用户设置UI准备。失败/发现与最终成功日志都保留，不假定schema即行为。
- 代码947041a、最终验证器12c2832。契约 `docs/backend-social-foundation.md`、回执 `docs/evidence/2026-11-12-b-social-foundation.md`；307历史证据原字节恢复，39份本轮原始文件/397份源码指纹核对，监听关闭/原两文档与共享依赖未变。
- 累计24＋3＝27个后端能力/修复子项，不是完整大包数量或百分比。无新UI/生产启用，不推送部署，不将F11或全B标为完成。
