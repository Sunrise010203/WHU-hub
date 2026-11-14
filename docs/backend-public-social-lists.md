# 他人公开个人账号 following/followers 窗口

> 2026-11-14另有独立默认关闭的[公开用户仓库动态窗口](backend-public-activity.md)，不是本关系接口的扩展或完整活动/贡献系统；本页旧批次范围保留其当时事实。

> 后续另有独立默认关闭的[他人public User完整有界计数](backend-public-social-counts.md)，不改变本接口形状或范围；旧批次的未完成描述保留其当时事实。

这是F11的一项限定后端能力，不是完整关系图、计数、活动流或完整社交产品。复用Gitea作为唯一关系源，无新UI、业务库、缓存、后台任务或依赖。学校SSO排除。

## 开关与接口

`WEB_SOCIAL_PUBLIC_LISTS_ENABLED=false`，严格true/false；依赖`WEB_SOCIAL_LISTS_ENABLED=true`及其social read依赖。不启关系写，不扩原四scope。仅真实Gitea模式，当前有效登录、受支持精确grant必需；Demo422、关闭503。旧本人窗口/计数/关注关系接口和HTTP形状不变。

在`/api/portal/v1`下：

- `GET/HEAD /social/users/:login/following?page=1`
- `GET/HEAD /social/users/:login/followers?page=1`

login为1..100 ASCII字母数字开头及字母数字/点/下划线/连字符，大小写输入映射原生规范名。只接受可省略的规范十进制page，1..10000；不接受重复page、limit/actor/URL/其它query、GET/HEAD正文或传输标记。不提供POST。所有响应`no-store, private`，成功HEAD空正文但执行全部观察，不能用于廉价轮询。

返回`PublicSocialList`（`shared/social.ts`）：

```json
{"user":{"id":8,"login":"source","name":"Source","description":"Public text"},"users":[{"id":2,"login":"viewer","name":"Viewer","description":"Public text"}],"page":1,"hasMore":false,"windowComplete":true,"nonAtomic":true}
```

`user`是关系来源，不是当前viewer；`users`保持原生窗口顺序，仅最小个人资料id/login/name/description。无email/avatar/URL/原生总数/排除数量或原因，name/description仍是用户主动填写的文本，不能保证去除个人信息。

## 来源和候选隐私

来源必须是**他人当前public普通User**。private/limited、Organization/Bot、原生不可见/不存在及本人来源均404；本人继续使用旧`/social/following|followers`，不能从新接口绕过本人/他人的隐私边界。来源ID、规范login、公开状态、type及最小资料必须在观察间一致；错误/变化不返回部分窗口。

每窗口原生最多20候选。每个候选独立读取当前资料，两轮资料观察必须一致；只投影原生候选与当前资料均为public User的成员。实际资料404、已知private/limited/Organization/Bot、来源自己的自关注条目省略。**公开viewer可以在他人图中出现**，这是与旧本人窗口排除本人语义的区别；viewer私密时没有隐私豁免，即使本人原生资料200也省略。

只对固定资料GET的真实404作省略；403不能借普通adapter隐藏成404后当省略，沿用已验证的`readSocialListProfile`。损坏/未知类型、错配ID/login、重复候选或超原生20条整窗口失败，不把坏数据过滤成成功。

`hasMore`仅按原生窗口长度==20给出，可能下一页为空；不是过滤后长度、总数或保证有下一条可展示账号。`windowComplete`仅表示当前原生窗口没有被省略的候选，不是完整方向/全图证明。过滤后不补位、不多抓后页，不可用可见长度推算原生/他人关系总数。

这两个覆盖提示会透露原生窗口是否满、是否存在省略项，**不是隐藏关系存在性或防差分推断的匿名化保证**。不返回省略身份/原因/数量，不等于没有任何关系元数据泄露；如业务要求连此类覆盖信息也隐藏，不得启用本契约。门户过滤也不替代Gitea其它原生通道的隐私治理。

## 观察、安全与错误

绑定整个请求的actor ID/规范名/token/精确grant/本地会话。首次读取来源，三个原生关系窗口前分别重验同一公开来源；窗口之间两次候选资料核验。之后逐个重验计入成员（含viewer）仍public且最小资料相同，再次复核来源与当前身份才返回。来源即使空窗口也必须最终复核，不能在中途私密后返回“可用空集合”。

非法参数/正文400，未登录/退出/凭据或受支持grant变化401，缺grant403；旧/缺CSRF的POST可能先403，无POST入口404。来源或权限不可用404，观察变化409，坏上游502、429为503。资料文本最多name1024/description16384 UTF8字节，严格JS字符串Unicode/控制符校验；原生JSON损坏/空正文或畸形窗口502，非200不当空。没有原生字节级UTF8快照承诺，不将本接口说成目录原始字节解析器。

只读，产品不发关系/仓库写请求，不抓取任何资料中的链接；按纯文本展示，不解释HTML或自动载入远端资源。退出/换身份清来源、窗口和分页状态，404/409/失败清旧结果，不显示成0条成功或继续展示旧关系，不自动轮询。

最多68个固定资源GET：5次来源资料、3次原生窗口、两轮各20个候选资料、最终至多20个计入资料；另有多次当前身份核验。单次原生超时/响应容量继续适用，无整体deadline/取消/全站并发/速率或生产容量签收。page上限不代表枚举10000页已获容量批准。

这是非原子观察，存在ABA、跨页变化、顺序读后隐私变化及最后复核后的窗口；不承诺实时关系图、跨请求快照或原子撤权。必须原子保证的环境不得启用。没有他人计数/完整图、组织关系、活动/贡献图、批量/推荐或新UI；非作者与生产仍待签收。

Gitea28.2.0原生实测：他人两方向21条窗口20/1/0含viewer；来源设limited/private后，原生关系页仍200且含20条，因此门户不能信任原生列表已做公开隐私过滤。实际取消两方向关系并明确恢复；产品真实OAuth同样验证。证据见[本批回执](evidence/2026-11-13-public-social-lists.md)。默认关闭，仅本地提交，不自动push/合main/部署。
