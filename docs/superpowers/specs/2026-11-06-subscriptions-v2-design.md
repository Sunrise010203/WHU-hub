# 本人两态Watch与Issue订阅设计

日期：2026-11-06。**IMPLEMENTED / ISOLATED_VERIFIED；A/C REVIEW PENDING**。用户回复“可以 按这个方案进行”，批准两态替代原三态方案；旧[三态NO_GO](../../backend-subscriptions.md)及证据保留。不是通知中心、F10或B全量完成。

## 冻结范围

前缀`/api/portal/v1/repos/:id`，六接口成功均200，仅当前登录本人：

| 方法/路径 | 输入 | 输出 |
|---|---|---|
| GET `/subscription` | 无查询/正文 | `{state:'none'|'watching'}` |
| PUT `/subscription` | `{state:'watching'}` | `{state:'watching'}` |
| DELETE `/subscription` | 无查询/正文 | `{state:'none'}` |
| GET `/issues/:number/subscription` | 无查询/正文 | `{subscribed:boolean}` |
| PUT `/issues/:number/subscription` | 无查询/正文 | `{subscribed:true}` |
| DELETE `/issues/:number/subscription` | 无查询/正文 | `{subscribed:false}` |

拒绝ignored、其它枚举/字段、任意userId/login、未知/重复查询、不允许的正文。ID为规范安全正整数，请求体4KiB，响应沿用适配器4MiB流式预算。不把取消关注等同于静默，也不推导作者、参与者、提及或邮件投递规则。

## 授权与状态解码

- 当前read即可调整本人偏好，不要求write；归档仍允许。Issue先验证普通Issue，PR复用编号404，不开放跨ForkPR消费。
- 原生本人用户名来自当前已验证身份；稳定用户ID/login、仓库ID/ownerId/命名空间/可见性/归档状态在请求前、写前和返回前复核。会话撤销、改名/转移及失去read不输出状态或继续写入。
- 现有request对403/404的安全隐藏不变；只为**仓库本人Watch GET**增加专用适配入口，保留真实404为空候选，真实403仍拒绝。只有经新门禁确认的原生“未关注”404结构与前后当前仓库read检查同时成立时才输出none；其它404结构拒绝。错误/解析失败不转为空状态。
- 原生200必须有合法互补布尔字段并匹配已验证组合；畸形/冲突字段502，合法ignored=true状态422，不能伪装为none或watching。写入只使用原生普通Watch PUT/DELETE，不发送无效ignored字段。
- Issue check只接受已验证的布尔组合，缺失/冲突拒绝。首次订阅及取消原生201、重复200；门户均回读校验后200。

## 写入与组件

独立订阅服务/路由、共享响应类型；复用现有会话、CSRF/Origin、即时仓库授权与私有审计。不重构元数据服务，不加数据库、缓存、scope、队列或邮件服务。`WEB_SUBSCRIPTIONS_ENABLED=false`，demo拒绝真实能力。

每请求最多一次目标变更，写前复核、原生操作、回读验证、最后复核及ID/动作审计。网络/意外成功码/回读不符/最后复核或审计失败409 `SUBSCRIPTION_WRITE_UNCERTAIN`，可能已执行，不重试、不补偿覆盖、不承诺回滚或跨请求事务。明确原生拒绝保留安全错误协议。

## 批量验收

1. 新原生门禁确认两态、404实际结构、只读本人/所有者隔离、重复操作、归档、普通Issue/PR区分及撤权；不重写旧三态门禁。
2. 先失败测试后实现六接口，覆盖默认关闭/demo、登录/CSRF、严格输入/容量、403与404区别、畸形/高级状态、权限/身份/命名空间及会话变化、单次写入和不确定结果。
3. 新实例真实OAuth双身份覆盖六接口和负向场景；完整harness保留旧24组及1006文件Diff，新增原生/OAuth组。测试/构建后冻结源码，修复后新实例重跑。
4. 更新API、合成示例、交接、证据与B台账。19份旧JSON证据及186张历史截图不覆盖；独立浏览器套件若未隔离输出则NOT_RUN。无真实模型、OSV、Runner或项目执行。

实际`.env`、旧凭据/实例/数据库不访问；无子代理、其它会话、提交、推送或部署。A/C非作者评审和生产批准仍PENDING。收件箱/未读/已读/提及/忽略/通知投递及F10其它能力仍未完成。

## 最终结果

六接口实现并经最终新夹具`.runtime/phase2-isolated-1793962540044`验证：服务277/277（新33）、辅助28/28、构建通过；完整隔离26组通过，包含新增原生4组与真实OAuth6组。10份受测源码指纹匹配，19份旧JSON证据与186张历史截图未覆盖。见[交付](../../backend-subscriptions-v2.md)及[证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-subscriptions-v2-20261106.json)。
