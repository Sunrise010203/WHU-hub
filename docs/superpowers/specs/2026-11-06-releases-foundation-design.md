# B：Release基础读取与草稿创建设计

日期：2026-11-06。状态：**USER_APPROVED / IMPLEMENTED / VERIFIED_LIMITED**。用户在本设计后的“是”已确认本批范围；三接口及最终真实OAuth/回归已完成，不扩大到发布/编辑/附件/删除。对应总计划F18，不代表Release或B全量完成。

## 1. 目标与方案比较

先形成门户内“查看已发布版本/本人有权查看的仓库草稿 → 选择已有标签和完整提交 → 填写说明 → 创建草稿 → 读回核对”的基础后端闭环。Gitea仍是唯一权威来源，不新增数据库、OAuth scope或附件服务。

| 方案 | 取舍 |
|---|---|
| **推荐：3接口基础切片＋先行原生门禁** | 可独立推进，不依赖附件存储；先交付读取/草稿，不把未审内容公开风险隐藏在普通PATCH里 |
| 直接接入完整Release编辑/发布/删除/附件 | 接口看似现成，但涉及草稿隐私、附件、标签副作用、并发发布和不可逆操作；当前未冻结设计，不实施 |
| 永远只跳转原生Gitea | 实现最少，可作为已有入口；不能完成门户业务任务，不能因此声称F18完成 |

相比上一份对接清单中的“基础Release＋显式发布”候选，本设计**明确将发布留在后续独立切片**：原生PATCH没有在已保存schema中声明与完整草稿内容/附件快照绑定的条件更新。仅写前对比、进程锁、写后检查不能保证不会发布别人期间加入的内容。要改变这一边界，须另行评审，不能在本批自动放宽。

## 2. 首批范围与接口

前缀`/api/portal/v1/repos/:id`。独立开关`WEB_RELEASES_ENABLED=false`，控制全部3接口；开关严格true/false。仅真实Gitea适配器支持，关闭503，显式开启的demo422；不伪造Release或草稿。

| 方法/路径 | 输入 | 成功响应 |
|---|---|---|
| GET `/releases?view=published&page=1` | view为published/drafts，默认published；page规范正整数1–10000 | `PageResult<RepositoryRelease>`，每页20 |
| GET `/releases/:releaseId` | 规范安全正整数ID；无查询/正文 | `RepositoryRelease` |
| POST `/releases` | `{tagName,tagObjectSha,commitSha,name,body,prerelease}`，所有字段显式必填 | 201，`RepositoryRelease`，必须`draft:true` |

GET和自动HEAD禁止正文及Transfer-Encoding，允许无正文Content-Length: 0。POST不接受查询参数或未知字段，不接受draft、author、URL、target_commitish、附件、发布时间或force等原生透传字段。仓库/Release ID不得隐式转换不规范数字；拒绝重复query、数组和不安全整数。

候选共享类型：

```ts
interface RepositoryRelease {
  id: number;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  author: User;
  tag: { name: string; objectSha: string; commitSha: string };
}
interface ReleaseDraftInput {
  tagName: string;
  tagObjectSha: string;
  commitSha: string;
  name: string;
  body: string;
  prerelease: boolean;
}
```

tag只表示响应期间核对的观察值，不是原生Release永久锁定的提交。附注标签objectSha与commitSha必须区分；禁止将分支同名当标签或将任意target_commitish当固定SHA。不返回assets、原生URL、archive/download URL或未声明字段。

### 列表协议

- published视图要求read，并向原生明确请求排除草稿；drafts视图要求当前write，向原生明确请求草稿。
- 原生过滤语义必须先实测。若返回页混入不匹配状态，整体拒绝，不能过滤后仍冒充原生分页；不全库遍历拼页，不返回假总数。
- 固定limit20，满页保守hasMore=true，允许下一页为空；不保证跨页事务快照。
- 每项的Release身份、布尔状态、作者与标签必须有效；重复ID、错状态、畸形记录、失去权限或预算超限整体报错，不返回部分页。
- 历史Release若标签已不存在或标签对象无法验证，返回明确不支持/上下文错误，不伪造commitSha、不静默跳过。这一限制必须向A说明，不称为历史Release全兼容。

## 3. 权限与隐私

- 全部接口先验证登录及当前仓库read。草稿列表/草稿详情、草稿创建还要求当前write；read-only用户访问草稿详情统一404，不泄露名称、说明、作者、tag或附件信息。
- 已发布详情允许read；归档允许读取。创建要求明确`archived=false`，缺失归档标记不能按未归档处理。
- 按当前仓库ID解析ownerId/owner/name/可见性，原生路径由服务端构造。Release ID必须来自该仓库路径且与返回ID一致，禁止任意全局ID或上游URL探测。
- 读取输出前、创建写前/写后复核当前用户ID/login、会话、仓库身份和权限。草稿内容输出前再次确认write，不能只在最初检查一次。
- 原生权限仍是最后防线；不使用管理员代办，不扩产品OAuth scope，不缓存跨用户内容。所有响应含`no-store, private`。
- Release正文仅作为普通文本数据，前端继续使用安全Markdown渲染；本批不向模型、漏洞源或其他服务发送内容。

## 4. 标签与创建副作用

1. 仅选择**已经存在的标签**，客户端同时提交当前核对的objectSha及commitSha。服务端精确解析tag命名空间与提交对象，前后必须匹配。
2. 不创建、移动或删除标签/分支，不编辑现有Release，不复用同名草稿，不补偿删除。原生POST必须始终显式`draft:true`，不得由客户端决定。
3. 原生Release创建可能具备自动造tag或处理已有草稿的副作用：必须用新实例门禁验证草稿创建、同tag冲突和“校验后tag被删除”的场景。若draft创建仍会造/改ref或更新旧草稿，草稿创建判NO_GO，**不靠提前GET、进程锁或事后删除冒充安全**。
4. 一次门户请求最多一次目标原生POST；返回201、读回同一Release ID/说明/作者/草稿状态/预发布标记与标签观察值后，再做最终授权复核和私有审计，全部通过才返回201。
5. 审计仅操作者/仓库/Release ID、tag与SHA及动作，不保存正文或令牌；审计失败不报确定成功。
6. POST已发出后的网络、意外成功码/正文、读回不符、标签/身份变化、最后复核或审计失败，结果可能已写入，返回409 `RELEASE_WRITE_UNCERTAIN`。要求按同一仓库/tag/已知ID重新GET核对；没有ID时可在drafts视图人工查找，不能更名重发或自动清理。
7. 明确且经门禁确认未写入的原生拒绝可以保留安全错误；不能把所有403/404/422/500一概当作绝对无副作用。不保证HTTP多步操作的原子性、全局幂等、名称唯一或永久版本锁。

## 5. 输入、容量与错误

- 请求体64KiB；name trim后1–256 UTF-8字节；body保留原内容，0–32KiB UTF-8，允许换行/Tab，不允许NUL、不完整Unicode及非文本控制字符；prerelease必须boolean。
- tagName沿用已有严格ref名称与NFC校验，不接受完整ref前缀、URL或复合比较表达式；两个SHA必须完整40位十六进制并规范小写。
- 原生传输沿用4MiB流式上限；读取单项名称最多1KiB、正文最多64KiB、作者字段沿用严格ID/login/显示名预算，超限整体拒绝。
- 400 `INVALID_RELEASE_REQUEST`；401会话；403写权限/CSRF；404资源/草稿隐私隐藏；409归档/上下文或标签过期、明确冲突及`RELEASE_WRITE_UNCERTAIN`；413容量；422模式/标签类型/原生不支持；502畸形/异常上游；503禁用/上游忙。
- 具体错误码与对应原生状态由实施前门禁核验，不透传原生私有正文/URL，不把故障当空列表、无草稿或成功。

## 6. 必须先通过的原生门禁

仅用全新隔离Gitea28.2.0、虚构owner/write/read身份及当前产品相同scope；不读取旧实例或已有凭据。门禁内使用的CLI测试PAT不代替后续真实OAuth验收。

1. 已有轻量/附注tag、同名分支/tag、固定SHA与大小写/编码映射正确。
2. draft创建真实保存draft=true，保留本次说明/预发布标记；不会造/改tag、branch或复用旧草稿；同tag重复创建不修改原Release。
3. tag缺失/移动/校验后删除时的原生副作用逐项记录；存在违反本设计的副作用即NO_GO，不静默降低约束。
4. published/drafts过滤的实际含义、read/write/owner列表和详情隐私；混合各21条跨20条分页，验证无丢失、无伪造分页。
5. 归档、撤权、跨仓ID、禁用Release单元等行为；门户强约束不能依赖原生碰巧拒绝。
6. 额外观察原生既有草稿发布的正文/附件并发与副作用，只用测试数据；**不因此开放产品发布接口**，无可信条件更新就保持该后续能力未交付。

任一读取子能力或创建子能力NO_GO须单独报告。不能用mock、schema声明、临时加大scope或反向清理获得GO；涉及修改已确认范围需再次确认。

## 7. 批量实施与验收顺序（批准后执行）

1. 保留当前22份历史JSON证据与186张历史截图、当前未提交工作；新增原生门禁及其脱敏报告，先跑门禁再写产品路由。
2. 门禁通过后，先失败测试，再做独立Release服务/路由和共享类型，复用现有适配器、会话、CSRF、即时授权及审计；不重构旧模块。
3. 覆盖严格输入/预算、开关/demo、匿名/只读/归档/草稿/跨仓/撤权、畸形过滤、tag竞态、单次写入与不确定结果。
4. 全新实例真实OAuth双身份验证3接口及负向场景；新harness分组保留已有完整26组与1006文件大Diff，模型/OSV/验证器继续mock，无Runner或项目执行。
5. 完整服务、辅助、隔离构建与浏览器回归；修复后如实重新冻结源码并重跑受影响门禁，不覆写失败证据。
6. 交付API、合成示例、证据与B台账；A/C非作者评审及生产批准继续PENDING。未经过真实验证的条目不得标VERIFIED。

本设计批准后可连续执行这一批，不每完成一个端点再请求确认；突破范围、扩权或引入外部服务时仍须单独确认。

## 8. A/C对接与退出条件

- **A / AB09**：确认已发布列表、write成员草稿视图、标签选择/完整SHA、创建前说明确认、禁用/不确定/失败状态；明确没有编辑/发布/附件/下载控件。现有界面不算这些新控件已完成。
- **C / BC09**：复核草稿隐私、最小scope、原生POST副作用、标签竞态与私有审计/恢复；对已有草稿发布另行提出可信条件更新或审查快照方案，不批准就不开放。
- **B**：原生门禁、3接口、测试/真实OAuth、接口文档及失败修复仍由B完成；不以附件资源未齐阻塞本切片，也不把待设计的发布算作A/C责任。
- 非作者验收、UI接入、拟启用环境和回退未完成时保持默认关闭；不提交/推送、改实际`.env`或部署。

## 9. 设计自检与批准状态

- [x] 比较有限门户切片、直接全量原生接入与原生跳转，选择最小独立业务范围。
- [x] 明确列表过滤、草稿权限、标签双SHA、创建副作用和不确定恢复；没有把预检查当作原子CAS。
- [x] 明确发布/附件/下载/编辑/删除不在首批，F18/B全量差距保留。
- [x] 只根据本次新实例schema描述候选原生API，没有声称新Release请求已验证。
- [x] 用户以本设计后的“是”确认；2026-11-06进入原生门禁与批量实施。
- [ ] A/C非作者评审、真实UI与生产批准。

## 10. 批准后的实施观察（2026-11-06）

全新实例`.runtime/phase2-isolated-1793972100320`的8组原生门禁完成：已有轻量/附注标签草稿不改变ref；同tag重复409且原草稿/refs不变；tag被删除后原生仍可201保存草稿，但不重建tag，故必须写后核对并在失去tag时返回不确定结果。published/drafts原生过滤各21项跨页20/1/0通过；草稿原生read-only详情404。

实际保全基线为22份既有evidence JSON、7份既有contract JSON及196张PNG（包括上一批新增截图）；原计划中的186张是更早基线，新增历史资料同样保留，不覆盖、不删减。

另发现`has_releases=false`时原生列表200、创建201（详情404），故门户必须读取当前`has_releases`并对所有三接口显式拒绝；原生开关不是充分的授权守卫。新增`Repository.releasesEnabled`仅表达原生单元状态，不代表门户开关已开启。未获取明确boolean时失败关闭，不将缺省解释为true。

原生既有草稿经其它调用修改正文/上传合成附件后，PATCH draft:false会一起发布这些未审内容，本批继续无产品发布入口。实际源码沿用原有OAUTH_SCOPES（含write:user），本批未改或增加scope。

产品测试已先失败再实现三接口；最终全新实例`.runtime/phase2-isolated-1793974077342`完整28组通过，含原26组及新增原生/Release门户两组（内部各8/7子组，不叠加计数）。服务411/411、Release专项37/37、辅助28/28、本次共享UI浏览器68/68和构建/类型检查通过；共享Agent测试文件继续并行编辑，不称最新工作区全套冻结验收。详见[交付说明](../../backend-releases.md)及[本批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-release-capabilities-20261106.json)，不能将原生门禁或作者测试当作A/C签收、Release UI交付或生产验收。

### 后续执行修复（范围不变）

契约控制字符含C1 U+0080–009F，正文仅保留Tab/LF/CR；原生draft:true先做read-only隐藏再解析私有字段/ID；确定的重复409仍需最终当前授权复核，否则为写入不确定。异常仓库/owner Unicode在路径编码前拒绝为502，不把编码异常作为内部500。

本批新增12项失败先行测试后49/49通过；新实例`.runtime/phase2-isolated-1793976978416`完整28组（Release8/7子组）通过，实际HTTP覆盖C1拒绝。最新共享浏览器71项中Agent新增3项UI失败已单列，不以早一轮68通过冒称最新全绿。详见[新批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-release-hardening-20261106.json)。无新增功能或scope，仍无发布/附件，A/C非作者验收不变。
