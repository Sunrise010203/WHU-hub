# B：本人组织/团队只读清单

更新：2026-11-07。用户已明确批准[设计](superpowers/specs/2026-11-07-organization-read-design.md)及仅全新虚构夹具的独立provisioner，按[计划](plans/2026-11-07-organization-read-backend.md)实施。两条默认关闭的读取接口，不是组织管理、有效权限计算或F14/B全量完成；没有UI或生产启用。

## 1. 接口与投影

| 门户GET接口 | 共享类型及唯一字段 | 来源 |
|---|---|---|
| `/api/portal/v1/orgs?page=1` | `PersonalOrganization {id,login,name}` | 固定本人`/api/v1/user/orgs`；login来自原生name，显示名来自full_name，允许空显示名，不制造角色或名称 |
| `/api/portal/v1/teams?page=1` | `PersonalTeam {id,orgId,name}` | 固定本人`/api/v1/user/teams`；orgId来自经过验证的organization.id，不是仓库权限 |

响应`PageResult<T> {items,page,hasMore}`；固定limit20，page规范正整数1–10000，默认1。仅page参数，未知/重复、非规范数字、userID/URL/limit拒绝。GET及自动HEAD不接受正文、非零Content-Length或Transfer-Encoding，允许Content-Length:0，HEAD无正文。合成示例见[契约示例](contracts/organizations.examples.json)。

不返回total、成员名单/人数、邮箱、简介、网站/头像/原生URL、邀请、permission/units、团队仓库绑定或全局组织目录。无详情或写入口。组织login限100字节规范ASCII字母/数字及后续点/下划线/连字符；组织显示名≤4096字节、团队名非空≤255字节，严格有效Unicode并拒绝C0/DEL/C1控制字符。

## 2. 读取与撤权语义

1. 当前登录、当前原生用户、服务端会话有效后，读取本人的固定分页路径；不接受sudo或他人身份，不跟随或透传响应URL。
2. 单次原生响应沿用4MiB/10秒传输限制，严格UTF-8/JSON，数组最多20项，ID为安全正整数，重复ID或任一坏项整页拒绝。不会过滤坏项或跨页拼接来制造完整结果。
3. 第二次读取同一本人页，核对精确ID集合及投影值；团队还核对所属组织ID/login/显示名。忽略集合内部偶然排序变化，但不忽略改名、归属、增删或畸形数据。任何变化409，没有部分页。
4. 最后一次列表await后，再核对当前本人ID/login和内存会话存活。登出/过期/身份变化不返回在途私有数据；不提供HTTP请求间的原子成员快照。
5. `Cache-Control: no-store, private`、`Vary: Cookie`，无组织/团队缓存或第二套成员数据库。稳定撤权后的新列表不再包含旧项是合法当前结果；**原生403/404/故障本身不能改为空列表**。

hasMore仅在两次整页均核验通过后，按满20项保守给出；无总数、跨页快照/稳定排序或去重承诺。组织与团队是两份独立本人集合：当前页不包含某orgId不代表已失权，也不应为了补名字扫描所有页。A不得据列表项授权仓库写入或显示有效角色。

## 3. 实际原生观察

- 原生6组通过：21个私有组织及21个普通成员私有团队的本人分页均20/1/0，完整ID集合一致；真实四scope及通知五scope读取相同。
- 独立非成员的两份本人集合为空，私有组织详情404；普通组织成员不能读取另一个隐藏私有团队详情（403），本人团队清单不包含该团队。
- 作为某组织owner的用户，本人团队清单实测只有本人加入的`Owners`，不是该组织所有可管理团队。owner可管理不等于直接团队成员，列表不推导角色继承或有效仓库权限。
- 本夹具中移除用户唯一团队资格后，原生也移除了其组织资格（`orgMembershipRetained:false`）；恢复团队资格才重新出现。不能假设组织资格必然独立保留，或用旧组织名兜底。
- 改团队名称和组织full_name立即反映当前值；本批不承诺原生组织login可改名，未尝试用未声明字段改名。组织资格撤销后两份列表均移除旧项，详情404；删除本批新组织后owner的本人记录也消失。

仅这些观察适用于实测Gitea28.2.0夹具；schema声明不等于真实门禁，不将其它版本或空mock列表当相同行为。

## 4. 开关、OAuth与测试身份隔离

`WEB_ORGANIZATION_READ_ENABLED=false`，仅接受字面true/false，非法启动失败。关闭时已登录请求503、未登录401；demo即使开启也422，不模拟组织持久化。

**产品OAuth没有新增scope**：仍精确`write:user write:repository write:issue read:organization`，通知明确开启时只额外使用既已批准的`read:notification`。开启组织只读开关不改变授权URL、callback精确核验或既有仓库权限裁决。

只有`--organizations-gate`/`--organizations-portal`独立分支，在全新离线Gitea实例创建单独虚构账号`sandbox-org-provisioner`，使用获批的`write:organization`替换read:organization；不含all/admin，不成为任何产品会话，不把token写入证据。它只创建/配置/撤销/删除本批具名虚构组织/团队。普通完整28组与通知独立回归不生成该账号或grant。产品read身份原生组织创建/团队编辑均实测403。

本批没有读改实际.env、旧凭据/数据库或生产；无邮件、SSH、Actions、真实模型/Runner或项目执行。关闭模块即可停止列表读取，不自动代用户回收原生OAuth授权，也不更改已有成员。

## 5. 错误与恢复

| HTTP / code | 含义与A动作 |
|---|---|
| 400 INVALID_ORGANIZATION_REQUEST | 非法query/读取正文，修正请求，不自动猜测参数 |
| 401 LOGIN_REQUIRED / SESSION_EXPIRED | 重新登录并清除私有列表缓存 |
| 404 NOT_FOUND | 原生当前读取拒绝或资源不可用，不伪造空态或泄漏详情 |
| 409 ORGANIZATION_CONTEXT_CHANGED | 两次本人页集合、投影或归属变化，允许用户重新GET，不显示旧结果 |
| 413 ORGANIZATION_TOO_LARGE / RESPONSE_TOO_LARGE | 数量/传输超限，整页失败，不提高limit或部分展示 |
| 422 UNSUPPORTED_ORGANIZATION_READ | demo不支持，不展示假成功 |
| 502 INVALID_ORGANIZATION_RESPONSE / 适配器故障 | 畸形/不完整上游或连接问题，保留错误态，不改为空清单 |
| 503 ORGANIZATION_READ_DISABLED / UPSTREAM_BUSY | 模块关闭或原生限流，显式禁用/暂态错误，不冒充空清单 |

无写入、不确定写恢复或自动补偿。原生已移除的本人资格不再显示是预期读取结果，不用旧内容、管理员令牌或组织全局列表兜底。

## 6. 验证与A/C交接

原生门禁6组和独立真实门户OAuth9组已通过；仅后者验收两条产品接口，含普通四scope、同client通知五scope及关闭恢复四scope、原仓库读取兼容、真实HTTP输入拒绝、改名、撤权、退出和零产品组织原生写入。25项新增专项通过；完整原四scope28组、通知独立6/8及当前共享界面回归的最终结果统一记录在[本批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-organizations-20261107.json)，不叠加子组计数、不把mock当组织UI或生产验收。

最终普通完整28组已在`.runtime/phase2-isolated-1794007009019`通过，保留1006文件Diff；通知独立6/8在`.runtime/phase2-isolated-1794008066108`通过。全服务497/497（基线469＋本批25＋共享任务3）、辅助33/33、类型/独立构建及两轮共享mock浏览器各77/77通过。完整回归169份选定源/配置和补充最终测试前扩展的181份源/配置均未变化；不是全部checkout文件冻结声明。34份旧JSON与298张历史PNG保全，初始缺模块RED也保留。

```powershell
node node_modules/tsx/dist/cli.mjs --test server/organizations.test.ts
node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --organizations-gate
node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --organizations-portal
```

独立原生端口4580、组织门户4491；端口被占用就停止，不操作现有进程。构建和报告使用新外部目录，历史JSON/PNG不覆盖，详细源指纹以证据为准。

- **A / AB11（PENDING）**：两份本人只读清单、分页、空/故障/变化/撤权、私有缓存清理，真实OAuth页面/手机/键盘验收。无管理/邀请/退出/人员或有效权限控件，不根据owner团队推导写权限。
- **C / BC11（PENDING）**：非作者复核本人集合、隐藏团队/owner语义、scope不变和fixture provisioner隔离、严格传输/最终会话、升级兼容及拟启用环境运行预算。作者不代签。
- **作者自查限制**：两次列表读取及多次当前身份检查有固定请求放大，单次4MiB/10秒不是独立整页deadline或每用户并发预算；本机通过不是容量/限流验收，C需确认延迟/取消/限流/资源预算后由获授权维护者决定是否启用。

组织/团队创建编辑删除、邀请/退出、成员/角色继承管理、仓库绑定及F14其余业务仍由B后续负责，不能把测试provisioner当产品管理功能。完整差距见[B台账](backend-b-completion-ledger.md)；本切片不代表B全部完成，也不是只剩等待A/C。
