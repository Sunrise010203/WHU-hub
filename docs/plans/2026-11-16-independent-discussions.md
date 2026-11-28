# Independent Discussions foundation Implementation Plan

> 沿用用户“直接持续开发、不再反复展示方案”的授权，brainstorming / architecture-designer 自审后使用 writing-plans → executing-plans；不委派，不 push/main/部署/启用。基线 dbdbdc6，累计83。学校SSO排除。

**Goal:** 交付F13真正独立的分类、帖子、有限嵌套回复、问题采纳/取消采纳 API 闭环，不用Issue/PR换名字。

**Architecture:** Gitea仅作为实时身份/仓库授权权威；独立专用SQLite作为新讨论领域真相源。仓库admin明确开启、全局默认关闭；本地关系/共享revision在BEGIN IMMEDIATE中原子提交，原生撤权不与SQL形成分布式事务。提交后授权失败只返回未知，不回滚补偿或重试。

**Tech Stack:** 现有TypeScript/Fastify/node:sqlite；不加依赖/scope/队列/UI，不写原生Issue/PR/ref。

## ADR / 取舍及自审

- 隔离native初验 `.runtime/phase2-isolated-1794795542501`：28.2.0完整公开schema无discussion/category/answer路径或模型、Repository无has_discussions，四条受测路由404；真实read成员关闭Issue/PR后仍能读取repo及created_at，真实撤权404。结论仅针对安装二进制的公开/受测能力，不推断所有版本或隐藏实现。
- 复用Issue拒绝：不满足F13独立领域且关闭Issues会误杀。新外部论坛/服务拒绝：引入未授权资源与额外身份权威。选择现有进程内独立SQL领域，数据需C单独备份，原生库备份不能代替。
- schema v1使用规范化spaces/categories/topics/replies，不在已有Projects或业务库塞JSON。数据库元信息绑定精确Gitea URL；拒绝已有其它表或不支持版本。生产及非test必须显式绝对持久路径，test可memory。没有自动导入、迁移、永久删除或scope搬迁。
- space绑定原生repo id + 规范化created_at；当前请求额外绑定owner id/name、repo name、visibility、archive、read/write/admin，结束必须相同。转移/更名后新请求仍访问同space；同数字id不同创建时间不可读旧数据。**同URL重装且id/创建时间恰好相同不能自动辨认**；恢复或换实例需C核验绑定并显式管理数据库，不声称原生instance UUID保证。
- 所有操作精确现有grant/actor id/login/token绑定；开始和结束原生会话/仓库检查。不得依赖Issue/PR单元。当前read可以读/普通发帖/回复；announcement新帖需write；settings/categories需admin；问题作者或admin可采纳/取消任意本问题顶层回复。归档仓库只读；分类archive禁止新帖/回复/采纳，保留旧内容并可restore。
- 本批只做不可编辑内容的基础闭环，Markdown作为原文不渲染HTML。后续另做作者编辑/历史及置顶/锁定/关闭/可逆隐藏、移动与更完整治理、搜索/订阅/可靠通知/UI；不偷称完整F13。
- catalog分页20（page1..10000），主题摘要无正文；topic详情同样20条回复每页、稳定本地插入序，附完整acceptedAnswer以免采纳指针成为页外悬空展示。每个响应是一个本地同步SQL读取快照，终授权后验证revision没变。多页不是跨请求快照，无截断完整集合假象，返回total/page/pageSize，不标全库complete。
- 分类最多20、同仓主题1000、每主题回复100；标题200字符/800UTF8 bytes、分类80字符/320bytes；正文32768UTF8 bytes，空/空白正文拒绝，CRLF/tab保留，非法UTF8及控制字符拒绝。HTTP请求64KiB、完整响应2MiB；容量在提交前验证，无部分业务提交。每操作revision必须是安全非负整数且严格匹配，成功+1；双连接旧revision只能一个成功。
- 回复仅顶层或回复顶层（两层）；parent与answer强制同仓同topic，采纳仅question且顶层回复。数据库外键+事务内业务检查，不存token/email或原生副本内容。不伪造幂等创建，成功后丢响应需只读核对再决策。
- 全局WEB_INDEPENDENT_DISCUSSIONS_ENABLED=false；开关关闭不开库，不回退普通Issue。Demo明确不支持；repo关闭仅返回空catalog/settings状态，已存主题详情不外泄；admin可重新开启。默认安全头/CSRF/Origin/维护门禁沿用app，审计只有IDs/action/revision，不记录正文标题。
- 本地SQL原子不等于原生CAS；终检后撤权/ABA窗口存在，审计库不是跨库事务、无可靠事件交付/整体deadline/生产容量保证。写提交之后审计或授权/响应冲突统一503 DISCUSSIONS_WRITE_UNCERTAIN，只error。

## Task 1 原生门禁与先失败测试

已添加`scripts/verify-independent-discussions-gate.ts`及harness独立选项；保留首次完整原生结果。新增`server/independent-discussions.test.ts`先缺路由RED，覆盖admin开启、read发帖/嵌套回复、question采纳/撤销及关闭单元；新增store测试先缺模块RED。

## Task 2 最小产品实现

新增`shared/independent-discussions.ts`、`server/independent-discussions.ts`（严格输入及SQL）、`server/independent-discussion-routes.ts`（权限/响应/审计/未知）；app仅注册新路由。`.env.example`说明专用路径与备份。按最小输入模型实现，不改旧Discussion DTO/路由/前端。先核心绿，再补跨仓/跨主题/双连接CAS、持久化、外库拒绝、边界和身份终检测试。

## Task 3 真实OAuth及冻结回归

新增真实浏览器OAuth验证脚本，新私仓关闭Issue/PR，owner/admin和普通read成员实际分类→帖子→回复→采纳/取消；实际撤权前后及审计hook后的SQL已提交未知、owner回读确认；重启及关闭flag不删库，原生Issue/PR/ref不变，产品原生API只有GET。无需新UI。冻结产品及验证脚本后全服务、tsc/build、工作台4、新native/OAuth、旧batch-plan及Projects字段真实OAuth链；旧证据3494份逐字保全，browser旧报告恢复。

## Task 4 证据与交付

编写独立后端契约、回执及可移交归档，验证SHA/凭据扫描/Git索引原字节；更新四处台账与F13矩阵/A/C handoff，只按一个已验证基础业务闭环计数。非作者/生产PENDING，不把计划/探测/API数量当完成项，全B长期goal保持active。


## 执行结果

Task1–4作者验证闭环完成：最终冻结eea20d271f84d5b257daf5b8a984e14841983a5f，47新增/520相关/2530全服务、tsc/build/工作台4，原生4、新OAuth8及旧batch-plan9/fields9/Wiki7全部通过；769源码/3494旧证据逐字保全。真实read成员关闭Issue/PR后发帖、两层回复、采纳/取消，SQL已提交后真实撤权503未知并由owner回读，双连接/HTTP并发CAS、关闭重启及离线备份新路径恢复均通过。[最终回执](../evidence/2026-11-16-independent-discussions.md)。

保留初始缺路由RED、archive/restore类型窄化失败、Windows测试清理hook顺序失败、真实OAuth原生offset时间502与RFC3339严格修正、Demo测试错账号；产品/身份守卫未因夹具失败放宽。最初生产路径负测试继承app校园默认路径，观察旧库mtime仍为11-11且没有业务命令，随后显式memory隔离；没有对该旧库声称事前字节指纹证明。

新增1限定基础能力83→84，不按六表/路由/动作拆计；编辑/治理/搜索/通知/UI及新库managed-backup整合仍待后续，非作者/生产PENDING。仅本地提交，不push/main/部署/启用，学校SSO排除，全B目标active。
