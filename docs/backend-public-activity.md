# 公开用户仓库动态窗口

F11 的一个限定后端能力，不是完整主页、贡献图、私有活动页或关注聚合流。Gitea 为唯一数据源，无新 UI、业务表、缓存或后台任务。

## 开关与 HTTP

- `WEB_PUBLIC_ACTIVITY_ENABLED=false`，只接受 true/false；开启依赖 `WEB_SOCIAL_ENABLED=true`。不隐式启用 lists、counts 或任何写开关，不增加 OAuth scope。
- 当前有效登录及精确受支持 grant 必须持续有效；真实验收使用原四 scope。匿名 401、关闭 503、已登录 Demo 422。
- `GET/HEAD /api/portal/v1/social/users/:login/activity?page=1`。不是仓库子路由。
- login 使用既有 1..100 ASCII 规则；输入大小写映射原生规范名。page 可省略，仅规范十进制 1..10000；拒绝重复 page、其它 query、GET/HEAD 正文和 transfer-encoding。无 POST；全局 CSRF 守卫不变。
- 响应 `Cache-Control: no-store, private`，HEAD 无正文但执行全部核验，不适合廉价轮询。

```json
{"user":{"id":2,"login":"member","name":"Member","description":"Public text"},"activities":[{"id":91,"type":"comment_issue","createdAt":"2026-11-14T06:00:00.000Z","repository":{"id":10,"owner":"owner","name":"project"}}],"page":1,"hasMore":false,"windowComplete":true,"nonAtomic":true}
```

`shared/public-activity.ts` 定义 27 个显式类型，与实测 Gitea Activity schema 一致。只返回动作 ID/类型/规范 UTC 时间和当前仓库最小导航；不返回内容、Issue/PR 标题、评论、分支/ref、原生 URL、email/avatar、计数或私密目标。仓库导航不是动作详情链接，不得伪装成已经实现详情或贡献图。资料 name/description 是用户文本，不能保证用户没有主动填写个人信息；A 应按纯文本显示，不解释 HTML、不自动加载外部资源。

## 可见性与覆盖语义

来源必须是当前 **public 普通 User**，本人也不豁免。private/limited/Organization/Bot 或不可见来源 404，不能返回“成功空流”。

固定原生 GET `/api/v1/users/:login/activities/feeds?only-performed-by=true&page=N&limit=20`；不允许客户端改变 only-performed-by。原生 `user_id` 是接收者，`act_user_id` 是执行者；两者及 `act_user.id/login/type` 都须对应来源。拒绝重复或非严格递减 ID、坏日期/日历、错误身份/字段类型；时间不要求随 ID 单调。未知动作类型 422，不猜测映射。

以下条目过滤、不补位、不公开原因或数量：原生 `is_private=true`、嵌入仓库 private、已删除的 `repo:null`、当前仓库私密/不可访问/门户生命周期不可用、相关 unit 明确关闭。即使 viewer 是仓库 owner/admin 也不展示私密事件。当前授权访问继续走门户统一 repository access，然后固定 ID bytes GET 交叉核验，不绕过隔离/不可用守卫。

Issues 的四类操作要求 has_issues；PR/评审十类要求 has_pull_requests；publish_release 要求 has_releases；commit/tag/branch/mirror 七类要求 has_code；create/rename/star/watch/transfer 为基本仓库动作。所需 unit 缺失或非布尔是 502，不当成关闭。归档公开仓库可读，归档状态仍参与观察一致性。

实测仓库 public→private→public 后旧动作仍保留 `is_private=true`，哪怕嵌入/当前仓库已 public，**必须继续隐藏**；重新公开不恢复旧动作。新 public 动作可重新出现。原生对本人和他人的窗口也不同，不声称跨 viewer 相同。

`hasMore` 仅表示原生窗口长度等于 20，可能下一页为空；`windowComplete` 仅表示当前原生窗口没有过滤项，空原生窗口为 true。二者都不是完整历史证明，禁止累加可见条目推算原生总数。覆盖提示会透露窗口是否满和是否存在被过滤项，**不是隐藏事件存在性、反差分推断或匿名化保证**；要求连覆盖信息也不可泄露的环境不得启用。

## 一致性、安全与容量

绑定 actor ID/login/token/精确 supported scope set；scope 排序变化允许，换 token/受支持 grant 变化 401，缺失/不支持 grant 403。每次 bytes GET 前后核验当前会话。来源共五次观察；三次同页 feed，中间两轮每仓库当前资格观察，最终复核全部计入仓库，再复核来源和身份。同轮相同仓库缓存，多个事件不会逐条重复查询。

比较字段是投影动作 ID/类型/规范时间/私密标记/仓库身份，不绑定被丢弃的原始 content/comment/ref 等字段。来源绑定最小资料与当前 public User 状态；当前仓库绑定 ID/owner ID/login/name/private/archived 和所需 unit。变化 409；源隐私撤销 404。source/feed/固定仓库第二次读都以 bytes 严格 UTF8 JSON 解码；额外仓库 bytes GET 是对统一 access 的补充，不改旧 adapter 行为。

仓库查询 404（包括 adapter 隐藏的 403）视作不可展示仓库；source/feed 的 403/404 则整请求 404。上游 429→503，坏数据/5xx→502，超过 20 原生行→413；失败不返回部分动态或假空成功。不得据此把其它旧列表的 403 当作真实 absence。

最多 128 个固定资源 GET＝5 source＋3 feed＋20 唯一仓库×每轮 access/bytes 两 GET×三轮，另有多次身份 API 核验。沿既有单请求超时/响应容量上限，没有整请求 deadline、全站并发/速率/生产容量签收。page 上限不代表批准批量遍历全部页。产品零原生 API 写；测试 fixture 的造事件、改隐私/角色与恢复是独立原生请求，不属于产品写入。

这是非原子顺序观察：最后一次读取后仍可能变化，存在 ABA、跨页漂移，不能保证实时原子撤权或不可变全历史。要求原子保证的环境不得启用。退出/切换身份、404/409/失败必须清旧资料/动态/分页状态，不自动重试、轮询或显示成零条成功。

## 交付范围

[验证回执](evidence/2026-11-14-public-activity.md)。本批只本地提交，默认关闭，不 push/合 main/部署。新增 1 个限定能力，累计 55 个后端能力/修复子项，不是 55 个完整包。完整主页/贡献、私有活动及更细粒度目标授权/详情、跨用户聚合、更大关系图/完整类型计数、新 UI、非作者和生产容量签收仍未完成；学校 SSO 排除不等于其它身份职责取消。
