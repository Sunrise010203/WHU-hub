# Star、关注与用户最小资料后端契约

> 2026-11-14另有独立默认关闭的[公开用户仓库动态窗口](backend-public-activity.md)，不是本关系接口的扩展或完整活动/贡献系统；本页旧批次范围保留其当时事实。

本切片覆盖F11的三个后端子项，不代表完整个人主页/社交域完成。Gitea是唯一关系真相源，无本地关系表；没有新增UI，也不扩大OAuth原四scope。学校统一登录不在范围内。

## 开关与接口

`WEB_SOCIAL_ENABLED=false`、`WEB_SOCIAL_WRITE_ENABLED=false`；写依赖读，非精确true/false启动失败。仅真实Gitea模式；当前登录及精确受支持grant必需，沿用全局CSRF、维护模式和私有no-store响应。

| 方法 | `/api/portal/v1` 下路径 | 成功响应 |
|---|---|---|
| GET | `/repos/:id/star` | `{repoId,starred,revision,nonAtomic:true}` |
| POST | `/repos/:id/star` | 同上，指定本人Star目标状态 |
| GET | `/social/users/:login` | `{id,login,name,description}` |
| GET | `/social/following/:login` | `{user:{id,login,name,description},following,revision,nonAtomic:true}` |
| POST | `/social/following/:login` | 同上，指定本人关注目标状态 |

两种POST分别要求完整且唯一的字段：

```json
{"expectedRevision":"64位小写sha256","confirm":true,"nonAtomic":true,"starred":true}
```

关注将`starred`替换为`following`，状态均可false。禁止其它字段/query；GET及自动HEAD禁止正文/传输标记；请求上限16KiB。不接收actor、token、URL、任意原生路径或批量对象。

## 授权与隐私

- Star是当前人的偏好：只需当前仓库read，不需write/admin；归档允许。前后实时仓库授权，撤权私库404，不因原生关系仍保留而泄漏目标。Star不授予访问权限，不改变Watch/Issue订阅；不是仓库内容写入。
- 资料仅普通`User`，必须当前原生可读，login大小写输入映射到原生规范login，ID必须有效。其他用户只接受`public`；limited/private隐藏404。本人可读取自己的最小资料，包括私密资料，但不能关注自己。Organization/Bot不支持。
- 不透传email/avatar_url/website/html_url、活动、统计、管理或权限字段，不抓取资料中的任何链接。name/description仍是用户自填文本，可能包含其主动填写的个人信息或链接，不承诺文本脱敏；A须按纯文本展示，不解释为HTML或自动加载链接。`active`等字段会被原生隐私过滤成false，不据此假定用户停用。
- 关注和Star都只能操作当前actor的关系，目标ID/规范名/可见性与actor/凭据及关系纳入revision；不能借用其他人的快照。

## 非原子写入及失败恢复

读取做两次关系/目标观察并最后重验身份/授权。POST做两轮快照预检、no-op与旧revision409，然后仅一次固定PUT/DELETE；回读目标、期望关系并最终重验授权，再记录审计。审计只含数字actor/repo/target ID及操作bool，不保存login/资料/token。

**revision不是CAS。** 原生忽略错误If-Match；最后预检后的原生并发写/撤权窗口无法消除，不承诺原子权限快照、跨通道一致性或没有活动/通知副作用。派发后的任何异常（包括授权/审计/回读失败）统一503 `SOCIAL_WRITE_UNCERTAIN`，可能已经执行，不重试、不补偿；前端只能提示只读核对。需要原子保证的环境不得启用。

关系读取只接受原生204（true）和固定认证GET的**实际404**（false）；403即便被普通适配器隐藏为门户404，也不能作为false快照。200/202等异常成功状态502，禁止默认false或列表枚举猜关系。

## 原生验证结果与范围外

Gitea28.2.0实测：read成员可Star/取消（含归档）；重复PUT204，错误If-Match仍204。撤权后原生关系GET/DELETE404，重新授予read可看到保留的Star。关注自己原生204，limited/private关注原生也204；门户主动收紧。limited资料对已登录他人200，private404。`PATCH /user/settings`接受但忽略visibility，测试通过原生用户设置UI准备隐私夹具，产品不开放visibility写入。

本基础批次未包含Star/关注列表、完整个人主页、贡献图、活动/私有活动过滤、推荐发现、计数、组织关注、批量或自动关注；未实现非作者签收或生产启用。API作者验证和既有页面兼容不等于新社交UI验收。原始报告见[本轮回执](evidence/2026-11-12-b-social-foundation.md)。

后续[本人双向关系窗口](backend-social-lists.md)独立补充following/followers只读清单，不提供他人关系或精确计数。该批已关注夹具的private资料仍200，证明上文private404只是基础夹具观察，并非原生通用隐私保证；门户始终主动拒绝向他人投影非公开资料。
