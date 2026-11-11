# Fork 双仓库父图预览设计

状态：用户于 2026-11-10 明确批准新方案；不是旧 compare 方案的 GO。使用 brainstorming / writing-plans / executing-plans，当前工作区顺序执行，不启用子代理。

## 选择与范围

旧跨库 compare 会扩大外来私有对象的可达性，保持 NO_GO。原生改造需独立运行支持；仅显示双 SHA 又不能判断关系。因此采用双仓库各自的固定 SHA 父图读取，不调用 compare、clone/fetch、mirror-sync、PR、ref 或写接口。首版交付只读关系预览，不声称完成实际同步或 F05。

## 契约与算法

GET `/api/portal/v1/repos/:id/forks/:forkId/sync-preview`，四个严格查询字段 `upstreamBranch/upstream/forkBranch/fork`，SHA 为完整40位。独立 `WEB_FORK_SYNC_PREVIEW_ENABLED=false`，不依赖写开关，Demo不模拟。

精确绑定非空、非归档原始仓库与直接 Fork；可见性一致，分别即时可读。不要求拥有 Fork 或写权限，不从上游所有者身份推断 Fork 授权。分别核对分支完整SHA，在各自仓库以 `/git/commits/:sha?stat=false&verification=false&files=false` 读取父对象，父 SHA 只能继续在原仓库路径查询。

双 SHA 相同仍分别验证对象；不同 SHA 时两边独立遍历到根、严格验证父数组、SHA、无重复父/循环及同 SHA 父列表一致。完整闭包得出 identical / fork-behind / fork-ahead / both-have-unique-commits。不同 SHA 且没有共同祖先返回422，不冒充可同步。没有 merge-base、冲突、可合并、快进写入承诺。

保守预算：每库最多128个提交、每提交最多16个父、整次原生提交JSON最多8MiB，30秒阶段调度预算（每个阶段前后检查；访问复核内部可能包含多个原生请求，各受适配器10秒限制；不是硬30秒响应时限，超时不进入下一阶段，丢弃全部结果）。超限整体拒绝413/503，绝不将截断图视为已同步。完整历史大于预算也拒绝，即使只差一个提交；以后优化不能静默改变证明边界。

仅返回双仓库ID、双分支和双SHA、四态结果；不返回提交正文/作者/父图，不持久缓存，不审计内容。返回前重新核对双仓库身份、关系、权限、分支与会话；这不是事务锁，不能消除ABA或响应后的变动。

## 验收与运行

先全新虚构原生实例证明自身提交父读取、分支/PR不变和外来提交及文件始终404，撤权后不可经另一库读取。通过后红灯测试与最小实现，覆盖四态、合并图/多根、同树异史、无关历史、预算、畸形图、身份/权限/分支变化、logout、参数与默认关闭。

再全新真实 OAuth 双账号门禁，不用 scoped PAT 冒充 OAuth；全服务、构建、已有页面回归，保留失败记录。只读能力无新增 CSRF 写入口。原部署、.env及既有成果不动，不提交/推送/部署（未配置 Git 身份，不虚构身份）。A/C独立签收、同步写入与其它B任务另列未完成。
