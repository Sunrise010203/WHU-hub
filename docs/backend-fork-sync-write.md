# Fork 上游同步写入契约（R01.1，本地已验证）

此页描述新隔离 Git 替代，不解禁旧 compare 路线。是否已验收以 R01 唯一摘要为准；代码/原生 fixture 通过不等于真实 OAuth 产品验收。

## 开关与范围

- 独立 `WEB_FORK_SYNC_WRITE_ENABLED=true` 才提供计划/同步，默认关闭，严格布尔；可选 `WEB_FORK_SYNC_GIT_PATH` 必须是绝对路径。不修改现有 scope、依赖或生产配置。
- 当前只接受非空非归档原始上游和当前用户本人个人直接 Fork；两端当前 read、Fork 当前 write、相同可见性，核对 owner/parent/创建时间。只读计划也需要相同授权。间接 Fork、长历史完整支持仍属 R01.6。
- 每次双端固定分支 filtered fetch，完整 SHA 与原生分支响应一致；仅在新隔离 bare 库计算，不 checkout、不运行项目代码、客户端hooks、子模块或自定义 merge driver。原生服务自己的保护钩子仍执行。未执行旧 compare，不向上游推送/导入 Fork 对象。

## 接口

`GET /api/portal/v1/repos/:id/forks/:forkId/sync-plan`

仅四个 query：`upstreamBranch`、`upstream`（完整小写 SHA）、`forkBranch`、`fork`（完整小写 SHA）。拒绝重复/额外参数与 revision 表达式。返回双端 ID、原选择、`state`、可计算时的 `treeSha`、`revision`、`nonAtomic:true`、`historyRetained:true`、`mergePolicy:builtin-text-no-renames-ignore-attributes`。无文件原文、任意 URL、凭据或自动执行的写入。

revision 绑定当前 actor/token/精确支持 grant、两端仓库身份/创建时间/权限、原生服务 origin、双分支/head、方向和计算结果。旧只读 preview revision 不可用；每次 POST 重新读取/计算，不把 revision 当权限本身。

`POST /api/portal/v1/repos/:id/forks/:forkId/sync`

仅八个字段：四个原选择，加 `expectedRevision`、`confirm:true`、`nonAtomic:true`、`confirmHistoryRetained:true`。全局 CSRF/同源、私有 no-store 适用。不接受作者、正文、路径、URL、任意 ref、额外凭据。

- identical / fork-ahead：422 `FORK_SYNC_NO_CHANGE`，不写。
- fast-forward：只推进本人 Fork 到已证明的上游后代 SHA。
- merge：内置文本三方合并；创建正常双父提交，第一父是旧 Fork head，第二父是选定上游 head，作者仅取当前原生用户。重命名检测关闭；提交属性不支配合并，可能比原生 UI 更保守。
- conflict：409 `FORK_SYNC_CONFLICT`，不创建远端提交、不返回可发布 marker tree；显式解决写回是 R01.5，不能因此声称已实现。
- 两端终授权/head 复核后，仅一次精确旧 Fork head lease。原生保护拒绝不绕过；无 reset、删分支、强制丢历史、补偿或重试。
- 成功只返回原双端 ID/head、`commitSha`/`treeSha`、实际 method 与非原子/副本保留事实。写后核对目标原生 commit/tree/父链、双端 head 和授权。

## 预算与不确定性

当前小图实现：每端 fetch depth128、`blob:limit=65537`；完整联合父图最多256提交、4096对象，输入单blob≤65536字节、对象总量≤8MiB。不完整/shallow/超预算失败关闭，不以截断历史判断 ancestry，不承诺这些边界等于长历史支持。Git 子进程沿用60秒生命周期、单命令30秒、2MiB输出限制；它们**不是传输pack/磁盘/内存总配额或严格整个HTTP超时**。

计划不承诺双仓原子事务。派发不明、已推送后失权/head变化、对象核对或审计失败，一律503 `FORK_SYNC_UNCERTAIN`；只能只读核对本人Fork与原选择，不能自动重试/回滚。明确原生 stale lease / remote rejected 返回409，仍不自动重试。

同步是显式导入上游历史/内容到本人 Fork 的持久副本。源后续撤权只阻止新读取，不能承诺擦除已导入副本。审计只留 ID/hash，不记录内容、分支原文、令牌、远端错误或 URL。冻结`4b377df`已通过真实OAuth、撤权、保护拒绝、并发与写后未知及旧链兼容，本地R01.1 VERIFIED；见[R01唯一摘要](evidence/2026-11-17-r01.md)。无生产批准/部署，不代表R01.2–.6或完整贡献链完成。
