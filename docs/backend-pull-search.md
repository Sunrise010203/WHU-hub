# 跨仓 PR 关键词搜索（只读）

> 2026-11-14兼容补充：[可选条件筛选](backend-discussion-search-filters.md)已新增独立默认关闭开关；关闭和不带新query时仍沿下述旧契约，原记录保留，不追溯改写。

F12限定后端切片，不是完整代码/评论搜索、导航或新搜索UI。Gitea是唯一真相源，无新索引、数据库、后台作业、产品写或OAuth scope。学校SSO排除。

## 接口

独立严格布尔开关`WEB_PULL_SEARCH_ENABLED=false`，不依赖或开启普通Issue搜索。真实Gitea模式，原精确四scope不变。`GET/HEAD /api/portal/v1/search/pulls`仅接受：

- `q`：必填非空UTF8，最多200字节，无C0/C1/DEL控制符；trim后交给原生关键词语义，不承诺标题包含或完整全文索引。
- `state`：open（默认）、closed、all；不接受merged参数。closed包含未合并关闭和已合并。
- `page`：默认1，无前导零十进制1..10000；原生每页固定20。

重复/未知query、actor/repo/type/limit/URL、GET/HEAD正文及传输标记拒绝400。HEAD成功空正文。未登录/退出401，关闭503，Demo422；沿用私有`no-store, private`。

合成响应示例：

```json
{"pulls":[{"repository":{"id":10,"owner":"example","name":"project"},"id":51,"number":3,"title":"Example PR","state":"closed","updatedAt":"2026-11-12T00:00:00Z","merged":true}],"page":1,"hasMore":false,"nonAtomic":true}
```

`id`是原生全局Issue alias ID，**不是PR数据库ID**；`number`是仓库内讨论编号。`merged`必须原生boolean，true仅能与closed共存。不返回正文、作者、邮箱、URL、head/base/源仓分支、draft或total。不读取PR源仓分支，也不因此提供Diff或审核授权。文本可能自含个人信息，不承诺内容脱敏；A应按纯文本渲染并在退出/切换身份时清缓存。

## 当前授权与变化

固定`/api/v1/repos/issues/search?type=pulls`。三个相同窗口观察夹两轮当前`/issues/:number` alias投影核对；最小仓库身份、id/number/title/state/updatedAt/merged必须一致。严格完整UTF8 JSON；最多20条，无重复全局ID或同仓编号，拒绝普通Issue混入、缺失/畸形PR元数据、矛盾merged、无效状态/时间/路径/ID。旧普通Issue API形状与开关不变。

每个命中须当前read、明确PR单元及归档状态；归档可读，Issue单元关闭不阻止PR读取。关闭PR单元后原生搜索仍可能含残留命中，门户主动拒绝。最终窗口后再复核本页所有仓库及actor/token/精确grant/本地会话。403/404或变化整页失败，不静默省略/补扫/返回部分成功；不能用索引命中代替当前授权。

沿用共享搜索错误码：输入`INVALID_ISSUE_SEARCH`400，畸形`INVALID_ISSUE_SEARCH_RESPONSE`502，观察变化`ISSUE_SEARCH_CHANGED`409。PR单元关闭`PULL_UNIT_DISABLED`422，未知单元502；原生403/404沿隐藏策略404，429等沿既有适配器映射。失败清除旧结果，409可提示用户重新搜索，不自动重试。

## 边界与交接

顺序读取非原子，最后检查之后仍可能变化；没有权限/索引快照或跨页一致性。`hasMore`仅表示该页恰好20条，不保证下一页有数据，不是精确总数。最多3次搜索、40次alias详情及多次当前仓库/身份检查；单次上游10秒超时/响应限额不等于整体deadline、取消、全局并发/速率或生产容量保证，C需独立预算。

默认关闭；无新UI、非作者签收或生产启用。F12代码/评论搜索、定义引用与Blame真实隔离等仍缺，不能称全B完成。验证、冻结源码与本地发布状态见[本批回执](evidence/2026-11-12-pull-search.md)。
