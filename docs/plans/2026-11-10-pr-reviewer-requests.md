# PR Reviewer Requests Implementation Plan

> 使用 writing-plans / executing-plans 延续用户已批准的全量B计划，当前工作区顺序执行，不委派子代理。

**Goal:** 补足同仓库及直接Fork PR个人审核人请求的读取、添加和撤销；不冒充审核提交或完整F06。

**Architecture:** Gitea为唯一权威。先验证原生PR字段/请求接口和现有OAuth，再新增严格固定路由、明确确认、双版本预检、双仓库授权及写后核对；不新增业务库。

**Tech Stack:** TypeScript、Fastify、Gitea28.2、Node test、Playwright OAuth。

## 设计取舍

- 推荐固定的个人审核人请求生命周期，区别于审核结果和批准资格。原生已持有状态，无需第二数据库；不借普通Issue负责人冒充reviewer。
- 不复用危险的集合review POST（会提交旧行草稿），不改为删除草稿或换身份。团队审核、自定义角色、草稿/行线程/建议及实际冲突解决仍保留全量缺口。
- 优先从精确PR读取请求集合，不靠遍历审核历史猜“正在请求”。未知字段、原生字段缺失或容量不完整就拒绝；不能过滤后假称完整。
- 新读写开关独立默认关闭，写依赖读。添加/撤销只针对一个精确login+ID、显式confirm；完整集合revision仅是预检，不是CAS，必须明确nonAtomic确认，派发后未知不重试/不回滚。
- 写者需目标仓库write且双仓库read；不因为PR作者身份扩权。仅个人审核人，未证明teams语义的集合不悄悄丢团队。无需申请新scope/管理员凭据。

## Task1：原生门禁

Files: `scripts/verify-pr-reviewer-requests.ts`、`scripts/verify-collaboration.ts`。

1. 全新虚构实例，记录当前schema中PR requested reviewer字段及POST/DELETE签名。
2. 同仓与无关内容独立的直接Fork PR，添加/读取/撤销审核人，记录只读请求者、作者自请求/无权限账号的真实行为及草稿审核保持未提交；原生只读201，门户另以write规则拒绝。
3. 同时只读核对draft/线程声明，未验证能力不得从标题或schema存在推断为交付。
4. Run `... scripts/verify-collaboration.ts --pr-reviewer-requests-gate`；门禁通过才进入产品。

## Task2：红灯、后端与契约

Files: `shared/pr-reviewer-requests.ts`、`server/pr-reviewer-requests.ts`、独立路由与测试；注册app/shared并新增.env.example默认false。

1. 测试严格输入、双版本/集合revision、只读/越权/关系/封闭PR、login+ID、无效/重复集合、未知结果、撤权/logout、开关/CSRF/维护及零审核提交。
2. 跑专项确认红灯，再最小实现。复用既有mapPull/adapter/安全access，不重构相邻模块。
3. 全服务和构建通过后才跑浏览器；构建不与静态目录页面测试并行。

## Task3：真实OAuth、回归与交接

Files: 独立OAuth验证脚本、`docs/backend-pr-reviewer-requests.md`、证据及全量台账。

1. 全新真实OAuth多账号，同仓/跨Fork请求与撤销、只读拒绝、双权限、过期revision/版本、撤权、logout；确认没有review POST或旧草稿发布。
2. 记录故障注入与自然原生结果的区别；新入口默认关闭，不改现有.env/数据/运行服务。
3. 全服务/构建/既有浏览器/课程Pages、diff检查、源码指纹和运行清理；保存日志，检查点报告。
4. 不提交/推送/部署，不配置虚构Git身份，不代签A/C。F06、后续B职责及学校登录排除边界不变。

## 执行进展

- Task1完成：最终原生4组，个人请求集合/候选/CRUD及PENDING行草稿保持已验证；draft编辑和线程仅schema观察，不算产品交付。
- Task2完成：红灯后实现，最终25专项、637全服务及构建通过。自检补充动作数组拒绝、已满集合零派发、null团队拒绝及源Fork自身PR模块关闭的验证。
- Task3完成：真实OAuth6组通过，回执丢失为实际原生写入后的明确注入；最终来源 `.runtime/phase2-isolated-1794314683282/`。页面套件完全串行：最终浏览器200（4.3m）、课程/Pages7（18.8s）通过；`scripts/test-server.mjs`也会隐式重建共享dist，初轮并行199/200的404及trace保留。源码指纹/diff通过，运行端口已清理。
- 本批检查点完成，待反馈；个人请求默认关闭、没有UI/部署，F06及全B范围仍未结项。
