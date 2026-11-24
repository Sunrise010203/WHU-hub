# B3 公开贡献：近 30 日确认创建量

## 口径与来源

首版仅统计此候选启用后，通过门户同仓创建流程、且在创建时完成公开性核对的普通 Issue 和 PR。每个目标只计一次；不回填原生网站/API 的旧活动，不统计提交、评论、审核、独立 Discussions 或 Fork 专用创建入口。不是全站贡献总量，也不是 GitHub 统计口径。

隔离 Gitea 28.2.0 证据：`public-only` 读令牌看到仓库转私有后活动消失、再公开不恢复原活动；但取消 `hide_activity` 会重新展示隐藏期间创建的活动（`.runtime/phase2-isolated-1795178979349/contribution-source.json`）。因此不把原生 heatmap 或任意动态页累加当作历史。取门户操作前后的公共资料/`hide_activity`、稳定事件 ID 与真实 Issue/PR 身份作为纳入条件；不能证明则不记录。事件行只存用户 ID、仓库 ID、活动 ID、类型、目标号和时间，不存内容、令牌或名称。

每次读用同一个经过即时验证的 `public-only,read:user,read:repository,read:issue` 原生 PAT，不使用访问者的 OAuth 令牌查贡献；访问者仍须有自己的当前门户会话和受支持 grant。复查来源公开资格、原生公开活动、仓库当前状态/对应功能单元、目标仍存在及真实作者和时间。剔除删除/隐藏/私有项，不会因持有仓库管理员权限多显示。跨系统读取不是原子事务；发生核对不一致、上游故障或无法证明记录缺失时返回 503，不返回部分图。

## A 的接口

`GET /api/portal/v1/social/users/{login}/contributions`；无查询参数和请求体。返回 `Cache-Control: no-store, private`；请按当前登录身份管理 UI，失败、退出或身份切换时清除旧图。

```ts
interface PublicContributions {
  scope: 'confirmed-portal-issue-pr-creations';
  timezone: 'Asia/Shanghai';
  from: string;
  through: string;
  days: Array<{ date: string; count: number | null }>;
}
```

- 30 个上海自然日（包含今日截至查询时间），日期升序。`null` 表示早于数据库开始追踪的日期，不画成零；启用当天不是完整一天。`0` 仅表示当前没有通过本口径确认的活动，不能标注为「没有贡献」。建议图名「已确认的门户公开活动」。
- `404` 表示源账号不可展示；`503 PUBLIC_CONTRIBUTIONS_UNAVAILABLE` 不返回计数。隐藏动态但资料仍公开的账号，不展示隐藏的活动。不要凭错误响应填充 30 个零。
- 每个请求最多复查 40 条本地活动，公开源每轮最多 4 页、每页 50 条。原生总量超出窗口、分页异常或重复 ID 时拒绝整图。创建结果不因可选采集失败而回滚或重发；这样的创建不属于「已确认」。

## C 的隔离验收与启用边界

- `WEB_PUBLIC_CONTRIBUTIONS_ENABLED=false`，默认关闭；候选禁止在生产开启。仅隔离测试配置非公开绝对 `PUBLIC_CONTRIBUTIONS_DB_PATH` 和上述精确权限的 `PUBLIC_CONTRIBUTIONS_READ_TOKEN`，不修改用户 OAuth scope。配套使用专用非管理员账号，不拿 owner、管理员或用户令牌兜底。库包含内部标识，须使用受限文件权限并纳入停写备份；记录窗口之外的行在下一次确认写入时清理。
- 复验命令：`node --import tsx scripts/verify-collaboration.ts --public-contributions-portal`。真实 Gitea/OAuth 验收用三个虚构账号，覆盖不同角色一致、公开 Issue/PR、私有和原生旧活动不计、隐藏期间不采集、账号隐私、删除、仓库公开→私有→公开及故障拒绝。实测结果：`.runtime/phase2-isolated-1795179502330/public-contributions-portal.json`。日期边界、去重和预算另有定向测试。
- 上述本机验证阶段尚未推送；本轮主线交付范围以[统一交接文档](B1-B2-B3-team-handoff.md)及包含它的提交为准。A页面、C非作者复验、容量与权限运维检查及测试版开放仍待完成，不得以代码合入跳过B1/B2对外验收顺序。
- 2026-11-20接续项目举报任务时再次运行4组真实Gitea/OAuth复验，全部通过；新脱敏证据：`.runtime/phase2-isolated-1795181430724/public-contributions-portal.json`。未改变上述口径和启用边界。
