# 本人关注 / 粉丝窗口只读后端

> 2026-11-14另有独立默认关闭的[公开用户仓库动态窗口](backend-public-activity.md)，不是本关系接口的扩展或完整活动/贡献系统；本页旧批次范围保留其当时事实。

> 后续[他人公开个人关系窗口](backend-public-social-lists.md)另设独立默认关闭接口；它额外验证公开来源、可投影公开viewer且不豁免私密viewer。本接口仍是本人窗口，旧字段/排除本人及分页语义不变。

> 2026-11-13新增独立默认关闭的[本人公开个人有界计数](backend-social-counts.md)；本窗口接口仍不返回总数，字段与分页不变。新计数不代表全类型/实时社交图，旧说明保持其窗口切片边界。

本切片只补F11的本人双向关系读取，不是完整社交图、他人关系图或新UI。Gitea是唯一关系源，不新增数据库、写入、缓存或OAuth scope。学校SSO排除，仅本地提交，不推送、合main或部署。

## 开关与接口

`WEB_SOCIAL_LISTS_ENABLED=false`，要求`WEB_SOCIAL_ENABLED=true`，不依赖或打开`WEB_SOCIAL_WRITE_ENABLED`；均严格接受true/false。保持原精确四scope `write:user write:repository write:issue read:organization`，当前身份、有效grant及本地会话必需。Demo不模拟关系。

- `GET/HEAD /api/portal/v1/social/following`
- `GET/HEAD /api/portal/v1/social/followers`

唯一query为`page`，省略为1，严格十进制正整数1..10000，无前导零/重复参数。每页固定原生20条，GET/HEAD禁止正文及传输标记。不能传actor、login、limit、URL、任意原生路径或token；接口永远读取当前actor自己的窗口。原`/social/following/:login`状态读取/写入不变。

成功JSON（纯合成示例，不是运行证据）：

```json
{"users":[{"id":12,"login":"example-user","name":"Example","description":"Public text"}],"page":1,"hasMore":false,"windowComplete":true,"nonAtomic":true}
```

`hasMore`只表示原生本窗口恰好20条，可能下一页为空；不能当已证明有下一条可见资料。`windowComplete`只表示本窗口每条均能投影，不代表整个列表/关系图完整。省略后不补扫、不凑满、不返回原生total、遗漏数量或原因；即使`users:[]`，也可能`hasMore:true,windowComplete:false`。HEAD成功无正文。所有响应沿用私有no-store，不加产品写审计。

## 可见性与一致性

1. 读取固定认证原生`/user/following|followers?page=N&limit=20`，必须200/数组/最多20条，验证正ID、规范login、已知type/visibility和无重复ID/大小写等价login；保存原生顺序、身份和状态。
2. 每条再读取固定`/users/:login`当前资料，核对ID/规范名，仅当前公开普通`User`可投影。
3. 再读同一窗口并核对完全一致，再进行第二轮当前资料核验；包括省略项的身份/type/visibility/实际404状态，两轮也必须一致。
4. 第三次窗口观察仍一致、两轮投影一致、最后当前actor/凭据/grant/会话复核通过才返回，任何失败均不输出部分资料。

本人、已知Organization/Bot、limited/private、**实际资料404**可省略并令`windowComplete=false`。列表给public但当前资料private也省略；列表非公开但详情public仍保守省略。资料403是整页拒绝，绝不当成404省略；只有适配器固定资料GET保留原始404，通用请求与其它错误映射未放宽。未知/畸形、超长、重复、异常成功状态整页失败，不静默截断/过滤损坏。

最小资料只有id/login/name/description，复用既有name1024字节、description16384字节/严格UTF8与控制符限制。不透传email/avatar/html_url/active/type/visibility/统计/管理字段，不抓取任何资料链接。name/description是用户自填文本，可主动含个人信息或链接；不是正文脱敏，A须按纯文本展示而非HTML。

## 错误与限制

- 非法query/正文400；未登录、退出、actor/token/grant变化401；功能关闭503，Demo422。
- 观察间关系顺序/成员/身份/资料/可见性变化409 `SOCIAL_CHANGED`，整页丢弃后允许用户重新读取。
- 原生403沿既有隐藏策略整页404；重定向/畸形/网络/服务异常502，429为503，不能当空列表；其它原生拒绝沿适配器映射。

顺序复核是有界的观察，不是原子多用户隐私快照；最后一次复核后仍有并发改变窗口，不承诺跨页一致性/稳定分页、立即同步所有通道或整张社交图完整。最多3次窗口和40次候选资料请求，并伴随多次身份核验；沿用单次原生请求超时和响应限额，没有整请求deadline、取消/全站并发/速率预算或生产容量保证。C需独立复核后再考虑启用；不自动重试失败，不用缓存维持旧私有结果。

## 原生事实与未交付项

Gitea28.2.0、21条双向已关注关系，真实分页20/1/0；limited/private资料在已关注者视角仍200、关系窗口仍可包含它们，门户必须主动过滤。匿名原生own-list403，而门户未登录401。之前基础批次的private404仅是其当时未关注夹具的观察，不能泛化。

没有新列表UI、他人关系查看、Star列表、精确关注/粉丝计数、完整主页/贡献图、活动流/私有活动过滤、推荐/全图遍历或原子快照。A/C非作者与生产签收仍PENDING；不把两个接口算两个完整工作包。原始验证与最终计数见[本批回执](evidence/2026-11-12-social-lists.md)。
