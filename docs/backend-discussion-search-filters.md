# 跨仓 Issue / PR 条件筛选

F12后端增量，扩展既有两条搜索，不是评论/代码搜索、完整导航或全B完成。Gitea唯一数据源，无新UI/索引/库/依赖/scope/产品写入；只本地提交，不push/合main/部署。学校SSO排除。

## 开关与兼容

严格`WEB_DISCUSSION_SEARCH_FILTERS_ENABLED=false`；启用须至少`WEB_ISSUE_SEARCH_ENABLED`或`WEB_PULL_SEARCH_ENABLED`之一为true，每条路径仍受对应旧开关独立控制，不隐式开启另一条搜索。不配置/关闭时仍拒绝额外query；即使筛选开关打开，不带新条件的旧请求仍走旧契约/解析，不额外要求证明字段。

GET/HEAD `/api/portal/v1/search/issues`、`/api/portal/v1/search/pulls`，旧`q`必填（trim前≤200UTF8字节）、`state=open|closed|all`、`page=1..10000`和20条窗口不变；查询参数只允许单值。未登录401、关闭503、已登录Demo422、正文/transfer-encoding/未知或重复query400，沿全局维护/会话和private/no-store；HEAD成功空正文但完整核验，不是低成本计数接口。

## 新条件（全部可选）

| Query | 语义与格式 |
|---|---|
| `owner` | 精确仓库owner命名空间，不是repo名称/ID；ASCII安全login≤100字节，大小写折叠核验 |
| `created_by` | 当前Issue/PR作者login，同上；不以显示名/邮箱代替 |
| `created` | 仅`true`或`false`；true表示本人创建，false仅不施加此条件，不是“非本人” |
| `assigned` | 同样严格布尔；true表示当前本人分派，false不施加条件，不是“未分派” |
| `labels` | 逗号分隔1..5个唯一精确名称，组内任一匹配；每项≤100UTF8字节、非空、无首尾空白/控制符/坏Unicode，不trim/猜大小写 |
| `milestones` | 同上，组内任一当前里程碑title匹配；不是里程碑ID |
| `since` / `before` | 严格有效`YYYY-MM-DDTHH:mm:ssZ` UTC秒边界，无小数/偏移/日期自动进位；都提供时since须小于before，原生实测包含边界等号 |

各条件组之间取AND，q仍由原生关键词语义决定，不承诺标题包含q或完整全文覆盖。名称本身含逗号、空白歧义、更大列表/其它筛选器不支持。`created=true`和`created_by`只允许同本人（折叠login），他人组合派发前400，不能依赖原生的覆盖优先级。原生时间实际可为`+08:00`；有时间条件时接受严格有效RFC3339秒偏移，按epoch比较，不按字符串字典序；输出updatedAt仍保留原时间字符串。

合成请求：`/api/portal/v1/search/issues?q=bug&assigned=true&labels=triage,urgent&since=2026-11-01T00:00:00Z`。仍返回旧`{issues|pulls,page,hasMore,nonAtomic:true}`和最小条目，**不增加作者/分派/标签/里程碑/正文/邮箱/URL/total**。PR id仍为原生Issue alias ID，不是PR数据库ID；只读搜索不赋予源仓库/Diff/审核权限。所有用户文本不可信，应纯文本渲染；最小title本身可含个人信息，不承诺内容脱敏。

## 独立核验与失败

三个原生窗口和两轮固定讨论详情都独立检查所选谓词，不凭HTTP200认领筛选成功。绑定原有最小摘要/顺序/成员、仓库身份及actor/token/精确受支持grant；新增条件请求另外检查固定context identity与独立刷新identity均一致、actor正ID/规范login。当前每仓read、已知归档与对应Issue/PR单元必需；归档可读，最终窗口后重验全部命中仓库和会话。旧生命周期/回收/隔离守卫不绕过。

按所选条件严格检查用户ID/login（本人ID与login须一致）、完整负责人数组（null为空，最多100、唯一ID和折叠login）、标签（最多100、唯一ID、名称≤1024字节）、里程碑ID/title（≤2048字节）及有效时间。只检查所需证明，不声称绑定/验证所有原生字段。筛选请求的搜索及详情统一严格UTF8 bytes/JSON；不将替换字符或缺字段解释为空。

**原生已实测存在假阳性：** 不存在的标签/里程碑被丢弃，可能退化为未筛选结果；撤权再授权后，assigned搜索可返回当前负责人已为空的Issue。因此任何命中不满足全部条件均整单409 `ISSUE_SEARCH_CHANGED`，不删除该命中后部分返回、不补扫/降级条件或假装空成功。不存在的名称不保证返回200空数组；自然空窗口才是空成功。畸形/缺失/超限证明502 `INVALID_ISSUE_SEARCH_RESPONSE`；403/404整单隐藏404，429沿原503，其它上游错误沿适配器。原生created优先级不能覆盖显式作者条件。

## 交付和剩余

保持20条窗口，hasMore仅表示窗口恰好20条，不保证下一页非空/跨页稳定/精确总数或完整索引覆盖。最多3次搜索和40次固定详情，另多次身份/仓库复核；单请求10秒/响应预算不等于整体deadline/取消/全站速率/并发或生产容量。最后检查后仍可变化、ABA仍可能；无原子搜索/撤权快照。新条件并未修复原生索引或分派关系存储，也不自动修复业务资料、重试失败或记录含关键词审计。

A接入须展示真假布尔/AND与名称OR、UTC和非原子语义，409提示重新搜索且不自动放宽，错误/退出/换身份清私有结果。C非作者/容量/生产签收前保持关闭，不改真实.env。[本批回执](evidence/2026-11-14-search-filters.md)保留全部红绿、原生假阳性和两次OAuth失败。

新增1累计57限定能力/修复子项，不是57完整工作包。完整代码/评论搜索、定义引用、Blame真实隔离、新UI/非作者/容量/生产以及F12/全部其它F域和全B继续保留未完成。
