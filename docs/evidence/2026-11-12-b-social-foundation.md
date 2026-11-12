# B 连续批次回执：Star、关注与最小资料

## 交付与累计口径

- 基线37c654c，分支`codex/b-social-foundation-20261112`；49371b4计划、947041a实现/测试/原生及OAuth验证器、12c2832强化稳定阅读器截图等待及资料文本边界说明。产品代码在947041a后未改；最后修改仅验证器等待与文档，单独类型检查并重跑真OAuth。
- 三个后端子项：本人Star/取消Star、关注/取消关注、普通个人最小资料读取；五条API及两个默认关闭开关，无新UI，无本地关系副本，OAuth原四scope不变。
- **从用户布置整体规划开始，沿用此前归并口径，累计24＋3＝27个已实现并验证的后端能力/修复子项。** 不是27个完整功能大包；全量台账23个归并工作包覆盖F01–F27，不能与27相加或据此算完成百分比。544→820服务测试（新增276）也不是功能完成比例。
- 计划`docs/plans/2026-11-12-b-social-foundation.md`、契约`docs/backend-social-foundation.md`。学校统一登录排除；仅本地提交，没有推送合main、部署或启用真实开关。

## Batch 1：原生核验与发现

全新Gitea28.2.0实例`.runtime/phase2-isolated-1794460722042`，scope明确SOCIAL_NATIVE_ONLY，四组通过：

1. 私库read成员Star/取消，归档仍可操作；关系GET为204/404，read:user低权限fixture写403，重复PUT204、错误If-Match仍204。Git refs与订阅状态未变，不承诺没有活动/通知副作用。
2. 撤销私库成员后仓库GET、关系GET和取消Star均404；门户必须当前授权，不从旧关系推导访问权。后续真OAuth证明重新授予read时原生仍保留Star。
3. 本人follow/unfollow，低scope写403、重复PUT204、错误If-Match仍204；原生自关注竟然204。门户主动拒绝自关注，仅支持其他public个人User。
4. limited目标资料对已登录他人200，private资料404，但两者原生关注/关系GET都204。门户对limited/private均隐藏，不直接复刻原生宽松行为。普通用户资料active可能隐私脱敏为false，不据此错误拒绝所有用户。

`PATCH /user/settings`虽然200但不支持visibility，public→limited和limited→private请求都保持原状态。最终探测通过原生用户设置UI改变虚构用户可见性，独立读回验证，没有管理员代办、扩产品scope或业务表种行。

初次验证器调用了不存在的removeMember方法，改用固定原生成员删除；随后错误假定settings有visibility/可写，三次探测保留失败日志/JSON，按实际schema及UI行为修正验证器，没有放宽产品隐私规则。最终原生报告与此前五份发现快照均保留。

## Batch 2：最小实现与先行测试

Star只要求当前仓库read，归档允许；普通个人资料只投影id/login/name/description，自身私密资料可读，其余limited/private隐藏，Organization/Bot拒绝。只操作当前actor，不接收actor/token/URL。独立邮箱/URL/活动/管理字段不透传；name/description为用户自填文本，不承诺内容脱敏，A须按纯文本展示且不得自动加载链接。

固定认证关系GET仅将**实际404**作为false；403即使适配器隐藏成门户404也整体失败，200/202等异常成功状态502。读取两次观察并最终重验身份/目标授权。revision绑定actor/凭据/目标不可变ID/规范名/可见性/关系，POST显式confirm和nonAtomic、双预检、no-op/旧版本409、单次固定PUT/DELETE及写后回读/最后授权。ID-only审计；派发后任何失败（含审计失败）503 `SOCIAL_WRITE_UNCERTAIN`，不重试、不补偿。

**不是CAS。** 最后预检后的原生并发写/撤权窗口不能消除，无法提供原子权限快照或没有事件/通知的保证；需要这些保证的环境不得启用。

新增20项测试（循环情形不叠加计数）。最初14项因缺路由全红；首版12/14，两个验证器预期修正为实际路由规范化404与重命名revision409。后续补精确scope/身份借用/凭据替换/途中退出/ID-only及审计失败；OAuth既有拒绝scope应502而非403的测试预期修正，保留失败日志，未修改既有OAuth策略。最终专项20、全服务820/820和TypeScript/Vite通过。

## Batch 3：真实 OAuth、旧页面与完整回归

最终新实例`.runtime/phase2-isolated-1794461009147`，真实精确四scope、两个context、静态门户，无page.route、上游mock或业务表种行，六组通过：

1. 规范login及四字段最小个人资料，额外邮箱/URL/管理字段不透传，自关注拒绝。
2. read非owner通过本人OAuth Star/取消，原生状态吻合，owner自己的Star不受影响。
3. 关注/取消原生状态一致，反向关系不变，旧revision和no-op409。
4. 原生UI切换limited/private后其他人资料及关注接口404；本人仍可读私密最小资料，恢复public后可取消原关系。
5. 归档可Star/取消，其他actor的revision和CSRF拒绝；Git refs、Watch状态/数据原样。
6. 375px已有阅读器真正加载README与私有内容，无横向溢出；撤权后关系404、刷新清私有内容，重新授权看见保留的Star并可取消，退出后401，无pageerror。持久审计只读核对共10条（6次Star、4次关注），只有数字ID及bool/操作。

早期成功OAuth报告与首轮截图等待不足的报告均保留。最后仅加强验证器，等待README稳定呈现后重跑六组；最终移动截图已查看，**仅验证既有仓库阅读UI，不是新社交UI验收**。

- 820服务、构建及最终原生通过后，206主浏览器（3.3分钟）再7课程/Pages（15.0秒）严格串行通过。主浏览器是既有demo/mock回归，不替代真OAuth；最后验证器等待调整后类型检查/真OAuth再次通过，产品和浏览器源码未变。
- 307份历史证据先备份，本轮报告另存，然后原字节恢复。4180/4480/4482/4603/4492测试监听均关闭；原两文档SHA256及mtime、node_modules junction/原共享安装均未变，原static10.1.7、当前隔离安装10.1.10。
- `docs/evidence/b-social-foundation-20261112/`保留39份原始文件及SHA256SUMS，397份最终源码/测试/示例配置指纹；原始字节由.gitattributes保护，交付同时核对磁盘与Git blob。未包含真实.env、token/密码、DB、app.ini或安装目录。

## 剩余范围

F11仍IN_PROGRESS：完整个人主页、贡献图、活动流/私有活动过滤、关系列表/计数、新UI与非作者产品签收未完成；不把本切片当整个社交域结项。可靠Issue依赖写、模板/子任务/重复/批量、Projects、安全审核隔离、实际Fork同步、Release UI/附件/发布隔离、可靠通知及全表其它B职责继续保留。A/C非作者签收不由作者代替。
