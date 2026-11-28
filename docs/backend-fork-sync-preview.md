# Fork 同步关系预览：双仓库各自父图

> 2026-11-18候选实现：支持真实父链上的原始/中间目标，完整固定head分页元数据图上限4096提交/库；30秒/8MiB不扩。首次1000提交逐对象读取实际超时保留；原生分页1002项已与独立Git SHA/父列表逐项核对，新产品真实OAuth及冻结兼容仍待签收，不据此结项R01.6。见[R01实施清单](plans/2026-11-17-r01-contribution-closure.md)。

2026-11-10，用户确认替代方案。旧 compare 方案仍为 NO_GO；本接口不调用 compare，不导入对象，不创建 PR/ref，不 fetch/clone，不实际同步。

## 接口

```text
GET /api/portal/v1/repos/:id/forks/:forkId/sync-preview
    ?upstreamBranch=main&upstream=<40位SHA>
    &forkBranch=topic%2F设计&fork=<40位SHA>
```

四个字段全部必填且严格白名单，重复字段/数组、owner、URL、compare表达式、短SHA、标签或自动跟随默认分支均不支持。ID必须正安全整数、不同，不能带前导零。SHA输入规范为小写；分支采用既有 `newName` 校验。

```ts
interface ForkSyncPreview {
  upstreamRepoId: number;
  forkRepoId: number;
  upstreamBranch: string;
  forkBranch: string;
  upstreamSha: string;
  forkSha: string;
  state: 'identical' | 'fork-behind' | 'fork-ahead' | 'both-have-unique-commits';
}
```

- identical：双完整SHA相同，分别在自己的仓库证明对象存在及有效父列表，不需要遍历相同历史到根。
- fork-behind：不同SHA，Fork头是上游头的祖先。
- fork-ahead：不同SHA，上游头是Fork头的祖先。
- both-have-unique-commits：双方各有独有提交，且完整图中有共同祖先。

没有文件正文、作者/提交消息、父图、URL、精确ahead/behind计数、merge-base、`canSync`或冲突/可合并承诺。同树不同历史不算identical；不同SHA的无共同祖先完整图返回422，不给同步建议。

## 授权与证明边界

登录后独立 `WEB_FORK_SYNC_PREVIEW_ENABLED=true` 才开放，示例配置默认false；与写入口无依赖，不扩OAuth scopes。Demo返回422，不伪造结果。无需写权限或Fork所有权，但当前用户必须分别即时可读两个仓库；上游所有者也不能绕过Fork授权。

仅非空、非归档真实父链内Fork，可选择原始/中间目标；至多16个中间仓库逐ID证明parent关系、同可见性和当前read。绑定原actor/token/精确支持grant/origin及完整已观察仓库owner/type/name/createdAt/incarnation/权限，候选上游本身可为Fork，不从共同commit推断关系。固定 `/branches/:name` 核对双SHA，先分别以自己的 `/git/commits/:sha?stat=false&verification=false&files=false`证明head对象，再分别读取自己的 `/commits?sha=<完整固定head>&page=N&limit=50&stat=false&verification=false&files=false`完整图。不跟随parent URL，不跨仓库复用缓存；原生403/404不当作根节点。

不同SHA需分别读取完整分页直到短页，首项须为所选head；跨页重复、忽略limit、缺失父节点或不可达额外节点均整体拒绝。完整父闭包逐节点遍历到所有根；拒绝缺失/无效父列表、短/重复父SHA、自环/长循环、同SHA不同父列表、异常状态/类型/JSON。缺失节点仅作自己仓库的单对象拒绝证明，成功读取也不用于修补不完整分页。安排原生请求前后检查当前actor/origin绑定，最终再次验证完整已观察父链权限、身份、双分支及门户会话后才返回结果。并发变动可能报404或409；前后复核不是事务锁，不能消除ABA或响应后变更。

只读路由，沿用API私有no-store/Vary Cookie；没有新增写入口/CSRF豁免，没有新存储或提交正文审计。新增UI入口不在本批；A可依据明确四态及错误契约接入。

## 容量和超时

- 每个仓库最多4096个完整提交（相同SHA特例只读双对象）；每提交最多16个父。完整分页不能因找到了共同祖先就提前签收。
- 单原生响应沿用适配器4MiB限制，整次提交原始响应累计最多8MiB；严格UTF-8/JSON解析，不能用JSON数组截断凑成功。
- 30秒**阶段调度预算**，本模块每个访问/读取阶段前后检查，超时丢弃结果，不再进入下一阶段。它不是硬30秒响应时限：在途访问复核内部含用户及仓库原生请求，仍各受适配器10秒上限约束，不宣称已取消在途读取。
- 超过提交/字节/时间预算均拒绝，即使双方只差一个提交；不输出部分状态，不自动换compare/Git/管理员/PR回退。4096是元数据图上限，不保证所有该规模仓库均能在其余预算内完成。

## 错误

使用既有 `{ error: { code, message } }`：400 `INVALID_FORK_SYNC_PREVIEW_REQUEST`；401登录/过期/撤销会话；404 `NOT_FOUND`隐藏无权限/关系错误/对象缺失；409 `STALE_FORK_SYNC_PREVIEW`；413 `FORK_SYNC_PREVIEW_TOO_LARGE`（单响应超限可为既有 `RESPONSE_TOO_LARGE`）；422 `UNSUPPORTED_FORK_SYNC_PREVIEW`或`UNRELATED_FORK_HISTORY`；502 `INVALID_FORK_SYNC_PREVIEW_RESPONSE`或适配器上游错误；503 `FORK_SYNC_PREVIEW_DISABLED`、`FORK_SYNC_PREVIEW_TIMEOUT`或上游繁忙。任何错误都不能解释成零提交/已同步，原生错误正文不透传。

## 运行与交接

只在新虚构实例验证；真实OAuth与合成图/故障测试分开记录。旧实例此前已经导入的对象不会因本接口而被清理，本方案也不是原生私有副本撤销修复。当前验证仅限Gitea28.2.0测试环境与已覆盖渠道，不外推所有版本/协议安全性。

未改现有`.env`/服务，未合并、推送或部署，默认关闭。`4727724`于2026-11-18局部冻结通过：45定向、3262服务/377相关、真实OAuth9及旧完整链30，56源不变；1002项固定head分页与独立Git父图一致。不是完整R01.6或生产容量签收；实际同步写入另有独立默认关闭接口，不能用本预览授权写入。跨Fork可靠内容并发、审核/线程/draft、A/C独立签收和全量B任务仍未完成。旧证据见 `docs/evidence/2026-11-10-fork-sync-preview.md`，新阶段只认[R01唯一摘要](evidence/2026-11-17-r01.md)；共享契约见 `shared/fork-sync-preview.ts`。
