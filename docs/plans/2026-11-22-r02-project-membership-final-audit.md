# R02.3 原要求逐项核对

对照[重排计划](2026-11-16-b-delivery-reset.md)及[执行清单](2026-11-22-r02-project-membership-closure.md)。原要求：“Project/列删除、卡片排序、真实无列成员与放置/解绑及原生成员批量边界”。不以旧204、default零值别名或本地字段批量替代。最终状态只认[R02唯一摘要](../evidence/2026-11-20-r02.md)及新冻结索引；本矩阵不是全B、A/C界面或生产签收。

| 原要求 | 实现与直接验证 | 持续边界 |
|---|---|---|
| 权威原生成员 | `project_issue` 新明确 `Unassigned`，保留旧零值默认别名；共同模型锁覆盖旧Web/API及新可靠服务 | 不另建成员图；原生记录才是事实源 |
| 真实无列绑定 | 可靠原生attach直接形成无列Issue/PR，读取不创建默认列；原生10组及门户13组真实四scope OAuth | 未绑定、显式无列、legacy别名和实际列不能混同 |
| 放置/清列/解绑 | place实际入列或清列，detach真实删除本Project关系；Issue/PR两种成员与其它Project保全 | 清列不解绑，解绑不删讨论，不隐式跨Project迁移 |
| 完整卡片顺序 | 全列稳定Issue ID排列、原子dense rank；真实最大int64溢出拒绝后完整重排、旧列回读顺序一致 | rank十进制字符串/BigInt；遗漏、重复、外来或陈旧集合拒绝 |
| 列删除 | 明确另一真实列或真正无列去向，保全全部受影响成员、legacy/default及其它列 | 不默认迁移或丢卡，不把删列当解绑 |
| Project删除 | 原生单项事务删除本Project及列/关系，门户独立预测/精确回读并重读全部原端点和其它Project成员 | 不凭当前缺失推断操作归因；不删除Issue/PR或其它Project |
| 迁移/旧入口 | migration365→DB366保留旧成员/rank/默认语义；旧移动清除显式无列；原生434顶层/1037通过事件 | 仍4项旧Windows路径/符号链接失败，不称Go全绿；仅SQLite运行时 |
| 当前权限 | actor/token/grants/origin/仓库/三单元绑定；0031 Projects write双证明；实际Projects写且Code/Issue/Pull只读用户经门户HTTP绑定两种成员 | 不借Code push当Projects写，不扩大产品scope；owner管理scope仅造组织夹具 |
| 归档/closed/单元/撤权 | 实际状态变化、单元独立降权、三个单元关闭、读写撤权、提交后撤权均验证 | closed仅允许显式删Project；失read整包404不泄漏部分成员/操作 |
| 单项与原生成员批量 | 单项复用1–20有序批量；真正20成员逐项写、21拒绝、no-op及混合place/reorder/删除推进 | 不是字段库批量；每个target/column唯一，整批非原子 |
| 并发/部分应用 | 原生模型/可靠服务独立事务及真实双请求竞争；门户真实第二步原生409，保留verified前缀/unknown/未派发后缀 | 共同DB锁非门户Map；不吸收外部变化、不续跑/自动回滚/补偿 |
| 丢响应/进程中断 | 丢弃实际native200；原生/门户重启与flag-off只读恢复；真实门户分别在派发前和实际commit后终止，6worker恢复 | 成员存在或不存在都保持UNKNOWN；重复原UUID不重派，不将当前事实当事件归属 |
| 持久化与隐私 | 独立operation表、跨连接claim/重启恢复、actor/repo/Project/origin/digest绑定；严格JSON/UTF8/64KiB/Origin/CSRF/HEAD/退出 | 不存token、正文、成员快照；恢复只要求当前read；不公开操作库 |
| 旧Project兼容 | 当前候选25组旧专项，包括读/管理/列/列顺序/放置/解绑、成员、筛选/视图/字段/保存视图、多选/迭代/路线图、公式/默认/必填、跨项目及字段批量/规划；另完整贡献链30项report | 独立新实例；旧规划夹具及完整贡献runner均严格GB18030解码后忠实转为新UTF8副本，旧字节/失败保留；与权威脚本对照无断言差异 |
| 真正旧功能回归修复 | 旧管理关闭/重开暴露原生响应对象旧状态；服务行为RED后独立0032仅回传成功后的state/date；最终旧管理重新验证 | 不改旧源码/binary，32补丁精确tree重放，新binary不替换实例 |
| 保全及冻结 | 45旧索引3518记录/3516唯一路径、36旧binary、31旧patch、409前检查点文件及859baseline源逐hash；新源码/失败/最终回执独立冻结 | 三处明确入口/类型/示例开关改动，其余856旧源不变；旧冻结不重跑finalizer |

## 契约与证据

- [原生契约](../backend-native-project-membership.md)：0030共同模型/事务/API、0031权限证明；0032只修复旧状态响应对象，不变更schema/API/migration。
- [门户契约](../backend-project-membership-reliable.md)：默认关闭HTTP、预览确认、完整预期推进、单项/20条与独立durable UNKNOWN。
- 24新增门户测试，90成员相关测试，3560全服务及类型/Vite构建；原生12相关包434顶层/1037通过事件、4旧Windows失败、0测试跳过。原生最终10组OAuth全部50/50成功上下文严格解码，另4组独立单元权限证明；门户最终13组包括真正单元write-only HTTP和两种实际强停边界。
- 完整门禁、源码/旧制品保全及实例退出核对通过后，新制品冻结于未公开的本地 `.runtime/r02-project-membership-portal-20261122/`，见[冻结索引](../evidence/r02-project-membership-portal-20261122-artifacts.csv)。三次无正常finally回执的尝试不计通过；历史暂停证据、当前命令行库存及空闲端口检查独立保留。R02.3本地VERIFIED / NOT_DEPLOYED，全B仍active，R02.4及其余33个目标不因本子项删减。

## 不包含与持续限制

仓库内Project，不代签组织/个人/跨仓Project管理或R02.4高级自动化。原生单项事务不使门户整批、权限/审计/Git跨库原子化；内容revision允许ABA，完整观察之后仍有窗口。无整请求deadline/总响应预算/生产并发容量承诺；SQLite独立实例不代签其它数据库或生产。旧通用排序/无列NO_GO保留，只有新guarded入口作为可靠替代且默认关闭。A/C非作者、页面、生产启用及学校SSO排除边界不变。
