# 本人组织/团队清单：下一切片确认稿

日期：2026-11-07。状态：**USER_APPROVED / IMPLEMENTED / LIMITED_NATIVE_AND_PORTAL_VERIFIED**。用户明确回复“批准”，覆盖本人两条只读清单及仅全新虚构夹具的独立write:organization provisioner；产品OAuth仍仅read:organization。属于R03/F14，不是组织管理全量完成，非作者/UI/生产验收仍PENDING。

## 1. 当前依据

已有直接仓库成员权限，尚无完整组织/团队继承和管理业务。现有产品OAuth包含read:organization。仅读取已保存Gitea28.2.0 schema，确认声明`GET /user/orgs`、`GET /user/teams`及page/limit；尚未对本切片作新请求探测，不把声明或已有scope当可行性证明。

## 2. 三个方案

- **推荐：先做本人组织/团队只读清单**。两条读取API，无新产品scope、无写入、无人员名册；先证明本人集合与隐私边界，后续再做管理。
- 直接做完整组织管理：包含邀请、角色/继承、团队成员和仓库绑定，需要组织写权限及不可逆/并发/撤权设计，本批不夹带。
- 继续使用原生入口：零新门户业务，但必须保留F14缺口，不冒称门户组织管理已经完成，也不增加任意跳转代理。

## 3. 推荐边界

候选`GET /api/portal/v1/orgs?page=1`与`GET /api/portal/v1/teams?page=1`，固定limit20、page1–10000，禁止未知/重复query及GET/HEAD正文/Transfer-Encoding，允许Content-Length:0。候选开关`WEB_ORGANIZATION_READ_ENABLED=false`；无demo假数据、无写入口。

只返回经核验的组织ID/login/名称、团队ID/orgID/名称等最小标识。不要邮箱/人员名单/原生URL/仓库列表/邀请内容，也不推导有效仓库权限、直接成员身份或继承角色；Gitea当前用户团队集合是否含owner继承项需门禁明确，不能凭列表项给写权限。

固定本人`/user/orgs`、`/user/teams`，不允许传userID或sudo；读取前后当前用户/会话复核，同页重读验证ID集合/所属组织和投影内容。变化409，畸形、重复、超限或任何无法核验项整页失败，无过滤后的假完整页。private/no-store，无成员缓存/第二套组织数据库、无总数或跨页快照保证。

普通产品登录仍精确四scope，通知开启环境五scope不变。**不向产品OAuth添加write:organization**，不修改已有成员/仓库权限裁决。

## 4. 必须先批准的隔离夹具资源

验证真实私有组织、两个团队、不同成员/owner、21项分页及撤权需要创建/配置虚构组织。推荐仅在全新离线Gitea实例使用独立、短期、虚构账号的fixture provisioner，其scope为现有四项中将read:organization替换为write:organization；不含all/admin，不与产品OAuth身份混用、不写令牌到证据。

该provisioner只为本次具名新夹具创建组织/团队、配置成员及撤权/删除测试；不访问旧数据库/凭据/实例，不发邮件、不运行Actions/SSH/模型或项目代码，结束后停止自建子进程。**用户已明确批准该额外测试权限；仍须与产品身份分离，不能扩大为生产或产品组织写入。** 不能用空列表/mock代替隐私验收。

## 5. 成功门禁及实现顺序

1. 新实例按获批方式准备虚构组织/团队，实际产品四/五scope与隔离provisioner分离；用真实OAuth证明本人集合，非成员不见私有组织/团队。
2. 核对直接/继承/owner集合语义，权限撤销后本人列表/详情不保留旧内容；同名改名/删除和分页20/1/0，不拼接全库、不假设所有团队都有相同权限。
3. 若原生本人集合/分页/隐私无法支撑契约则NO_GO，不先做UI、不通过扩大产品scope或管理员代理解决。
4. GO后写具体实施计划和失败测试，最小实现默认关闭的两接口；保留原四scope完整回归、通知五scope验证及旧业务，新增A/C契约和脱敏证据。

本切片不含邀请/退出、增删成员、角色继承变更、组织/团队创建编辑删除、仓库绑定或身份治理；这些仍是B后续职责，不转给A/C后称F14完成。

## 6. A/C与用户确认

- A/AB11：只读列表、分页、空/失败/撤权态；不显示任何管理/邀请/有效权限开关。UI与真实页面验收待后端门禁之后。
- C/BC11：复核本人集合/隐藏团队、继承不作权限决策、测试provisioner与产品身份分离；非作者验收不能由B代签。
- 自检：含/不含范围明确，未把schema当实测，fixture写权限与产品只读权限分开，无代码/开关或新grant，没有承诺F14/B全部完成。

**批准记录：** 用户于2026-11-07回复“批准”，确认该只读切片及仅用于全新虚构组织夹具的独立write:organization provisioner。产品OAuth继续仅read:organization，不改变生产或现有权限；按[实施计划](../../plans/2026-11-07-organization-read-backend.md)推进，原生关键门禁失败则NO_GO，不扩大scope或用管理员代理绕过。

## 7. 批准后的实际观察与实现

原生6组及真实门户OAuth9组已通过，两条默认关闭读取接口和25项专项测试已实现；此前schema-only/未探测段落是设计时依据，不代表当前仍无门禁。当前契约见[交付说明](../../backend-organizations.md)，最终兼容回归及源指纹见[本批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-organizations-20261107.json)。

21个私有组织/21个本人私有团队分页20/1/0；非成员不见私有资格，隐藏团队非成员详情403；owner本人团队只有加入的Owners，不代表全部可管理团队。移除唯一团队本夹具也移除组织资格，不能假定保留。普通四scope、通知五scope及同client关闭恢复四scope均精确核验，原仓库读取正常。产品身份组织写入原生403，独立provisioner未成为产品身份。

实现固定本人同页两次读取、集合/投影及所属组织复核、最后当前用户/会话校验；任一坏项/变化整页拒绝，零原生产品组织写入。无UI、有效角色推导、邀请/退出或管理接口，无生产启用或scope扩大。作者自查和非作者/容量验收分开，本切片不代表F14/B全量完成。
