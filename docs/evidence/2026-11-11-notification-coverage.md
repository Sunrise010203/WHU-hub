# A 审查 F06：通知覆盖与串行成本验证回执

日期：2026-11-11。作者本地验证；未推送/合并/部署，不代替 A/C 独立签收。用户比较两方案后批准显式部分结果。设计与执行计划见 `docs/superpowers/specs/2026-11-11-notification-coverage-design.md`、`docs/plans/2026-11-11-notification-coverage.md`；接口交接见 [契约](../backend-notification-coverage.md)。

## 1. 实际交付

- 旧精确响应和整页失败不变；显式 `coverage=window` 返回原生窗口覆盖布尔值。仅已确认本人脱敏线程、已确认本人/仓库的Commit或Repository类型可省略，不返回被省略项的任何资源明细/理由/数量。
- hasMore仍看原生是否满20条；没有补扫填满。403/404、暂态错误、未知类型、结构损坏和途中撤权不能省略。全省略不等于空收件箱。
- 三阶段各4worker，失败收束、顺序稳定、身份/授权检查全保留。前端显式协商及严格coverage校验、不完整提示/全省略态、清理私有标题；已读写入器未动。

## 2. 失败先行与回归

随 Git 的 [原始报告目录](notification-coverage-20261111/) 包含日志、JSON、截图和 SHA256SUMS；不是仅引用作者忽略目录。

| 检查 | 结论与原始文件 |
|---|---|
| 后端失败先行 | `red.log`：新协商参数原先400，新行为断言失败；旧测试仍通过 |
| 后端专项 | `unit-final.log`：40/40，较旧28项新增12；省略/未知类型/普通拒绝/最后subject撤权/最终会话/并发4及失败收束 |
| URL边界 | `subject-tests.log`：原映射5/5，未放宽外部URL、跨库或非规范编号 |
| 完整服务与构建 | 最终 `npm-test-final.log`：731/731；`npm-build-final.log`：TypeScript/Vite成功 |
| 前端失败先行 | `browser-red.log`、`browser-red-report.json`：三项新测试均先失败；不是产品回归全绿结果 |
| 完整浏览器 | `browser.log`、`browser-full-report.json`：205/205，4.2分钟，单worker |
| 最终受影响浏览器 | `browser-targeted.log`、`browser-targeted-report.json`：26/26，29.1秒；补375px深色部分页截图及部分页刷新失权清标题 |
| 课程/Pages | 主浏览器及专项结束后才运行 `campus.log`：7/7，16.1秒；没有并行重建dist |
| 历史证据 | `restored.json`：原111份文件按原字节恢复，摘要全部一致 |

375px深色 [部分结果截图](notification-coverage-20261111/partial-inbox-dark-375.png) 已人工查看：不完整提示可读、布局无横向溢出、分页可达。UI浏览器使用受控transport，不冒称真实原生UI全流程。

## 3. 同驱动全HTTP测量

`scripts/measure-notifications.ts` 对旧 `8f0a504` 的独立git archive源码与新源码分别导入真实createApp、实际OAuth回调模拟后走完整HTTP handler。fixture固定20条通知、同仓，所有原生GET逐次注入50ms/200ms，分别5样本；不是直接调用NotificationContext时漏计/user的数字。旧调用legacy，新调用window，全部条目都支持且返回同样安全投影。

| 模拟每次原生延迟 | 旧p50 / p95 | 新p50 / p95 | p50减少 |
|---|---|---|---|
| 50ms | 17692.6 / 17706.5ms | 4227.7 / 4252.1ms | 76.1% |
| 200ms | 58027.0 / 58412.6ms | 15509.0 / 15597.2ms | 73.3% |

新旧每个样本均285次GET：144次/user、60次仓库、40次线程、40次subject、1次列表；峰值1→4。没有减少安全读取，不称请求量优化。`before.json/after.json`、逐样本日志保留所有样本，p95是5样本nearest-rank（即最大值）。无独立预热、统计显著性或主机全隔离控制；本机同时存在其它开发/验证活动，不构成真实规模负载、生产容量或SLA。

独立旧导出仍在 `.runtime/b-completion/notification-coverage/before-source/`，含node_modules junction，未删除。源码/driver与旧archive指纹随 `source-manifest.json` 保存，archive本身不随报告打包。

## 4. 新实例原生与真实OAuth

最终实例 `.runtime/phase2-isolated-1794396326263/`，Gitea 4596、临时门户4490，只用本轮新虚构账号/仓库；6组原生、10组真正门户OAuth通过。`native-report.json`、`notification-capabilities.json`、`portal-notifications-report.json` 及 `oauth-verified.log` 随本批保留，无app.ini、数据库、密码或token。

- 原四scope拒绝/新增read:notification成功、双用户真实OAuth隔离、归档Issue入口PR元数据、分页20/1/0继续通过。
- 新模式完整页/空页、未知/重复协商、撤权后本人线程repository:null且ID/布尔/时间稳定、全省略20/1仍hasMore true/false通过。
- 第二个仍可读私有仓库的通知与被撤权库的历史通知形成混合窗口，只展示前者；旧模式404，恢复权限后complete=true。
- 登出后两种模式401，通知原生写入0；同client关闭/开启仍精确四/五scope，不接受缓存overgrant。
- 首轮新验证器误用旧四scope原生member凭据去读通知，被原生403（适配器统一404）拒绝；`oauth.log` 和失败报告保留。修正为显式传入父门禁已证明的五scope真实OAuth reader，未放宽生产grant。随后两次完整新实例通过，最终一次将旧歧义字段frontendImplemented改成准确的frontendVerified:false，明确API-only。
- Commit/Repository省略规则、恶意/畸形数据、并发阶段撤权和故障收束属于合成测试，不声称原生生成了这两类通知或发生了全部故障。

## 5. 审查与剩余限制

- 没有catch吞错、授权fallback、原始URL访问、跨请求权限缓存、自动已读/删除历史或未知写入重发。最终阶段仍复核所有输出仓库和本人会话。
- complete=false本身会暴露本人窗口有不可展示项；满20窗口结合展示数可推断差额。不给遗漏计数不等于零侧信道。无跨服务原子快照、整页硬deadline、断开取消或全站/每用户预算。
- 依赖未变，既有3项moderate告警未修；学校统一登录继续排除。旧服务/真实.env及数据库不动，不可达不重置。测试只停止自身监听。
- F04/F05及本批F06均为本地后续提交，不能混称随之前PR7已进入main。F10查询/审计、依赖、真实双角色全业务、实际Fork同步、审核草稿隔离、Release扩展、可靠投递及全量其它B任务仍未完成。
