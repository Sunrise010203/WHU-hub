# 独立 Discussions 作者历史恢复

限定F13后端能力，不是完整知识协作或全B完成。学校SSO排除；仅隔离测试/本地提交，无push/main/部署/真实库操作、无新UI/scope/依赖/表或迁移。既有schema2停机升级要求见[治理契约](backend-discussions-governance.md)，旧二进制不能滚动混跑。

## 开关与接口

`WEB_INDEPENDENT_DISCUSSIONS_HISTORY_RESTORE_ENABLED=false`独立默认关闭；开启必须开启基础和governance，不依赖organization/search。配置必须精确true/false；演示环境不模拟。关闭恢复flag两入口503 `DISCUSSIONS_HISTORY_RESTORE_DISABLED`，不撤销已恢复内容，不影响旧详情/历史/编辑；关闭governance不构成schema2降级。

前缀`/api/portal/v1/repos/:id/discussions`：

| POST | 目标 |
| --- | --- |
| `/topics/:topicId/history/restore` | 主题完整标题和正文 |
| `/topics/:topicId/replies/:replyId/history/restore` | 根或二层回复正文 |

请求仅`{revision:number,version:number}`，两项必填。revision为当前space非负安全整数且小于MAX_SAFE_INTEGER；version为1..MAX_SAFE_INTEGER整数。拒绝字符串数字、空/null/负/小数/非法UUID、未知字段和任何query；没有可传正文/title/作者/治理字段。不提供GET/HEAD恢复。正常私有no-store/Vary Cookie、原生四scope、会话/精确grant、CSRF/Origin/maintenance规则不变。

成功仍为`DiscussionWriteResult`：`{revision,topicId,replyId?}`，不是旧正文回显。revision共享space CAS成功+1，contentVersion当前+1；相同revision并发编辑/恢复只有一方成功。即使是恢复v1，当前v10也产生v11，**不会回拨版本**。

## 作者、当前状态与历史范围

- 仅目标当前作者允许恢复。当前admin可以按既有契约读他人历史，但不能恢复他人的topic/reply；topic作者也不能恢复别人的reply。announcement主题作者还须当前write/admin；公告回复作者无需write。
- 先检查当前可见性、可写状态和作者，再查历史。hidden topic/reply或hidden父reply树404；锁定/关闭主题、归档分类/仓库拒绝写入，包括admin。必须先明确解锁/重开/恢复可见等，不通过恢复正文撤销治理。
- 历史严格匹配space/topic/kind/target及版本。同数字的其它主题/回复/仓库历史不能命中；当前/未来或从未保存的版本404，不把当前内容假装成旧版本。
- topic恢复**完整**历史title/body，reply恢复完整body；不作trim/模板化/换行重写/Markdown渲染。合法历史的CRLF/Unicode保留。若历史原文已与当前完全相同，422 `DISCUSSIONS_NO_CHANGE`，revision/history/audit均不增长。
- 不改变ID、作者、createdAt、分类、pinned/locked/closed/hidden、回复parent/tree或采纳关系。恢复已采纳reply会更新当前可见答案正文而保留关系；此前被隐藏清除的采纳不会因为恢复正文自动再采纳。

## 同事务保全与错误

复用同一编辑路径：读取精确历史 → 在同一`BEGIN IMMEDIATE`中保存被替换当前版本 → 替换当前正文并contentVersion+1 → space revision CAS+1 → COMMIT。旧历史不覆盖、不删除，恢复前正文也可再被恢复；恢复操作消耗普通历史容量，不提供压缩/删历史绕过上限。

沿用每目标最多50历史和每space历史title/body UTF8合计32MiB含边界；保存当前内容将超限时413 `DISCUSSIONS_LIMIT`整拒，正文/history/revision一起回滚。本文不是SQLite损坏或外部手工篡改DB恢复工具。

沿用原生actor/token/精确grant/repo身份、绑定和操作前后终检；旧revision409。派发前撤权无写；实际COMMIT确认丢失、提交后撤权/身份或revision变化、审计失败均503 `DISCUSSIONS_WRITE_UNCERTAIN`，只返回error，不回显正文/ID/已加载结果；先独立只读核对，不盲重试/自动补偿。成功审计仅ID/revision/action和选定version，不含旧/新正文、title、token/email。审计与本地SQL、原生撤权**非跨库原子**，不承诺幂等重试、全局deadline/限流或生产容量。

## 交接和剩余范围

[计划](plans/2026-11-16-discussions-history-restore.md)。作者验证不替代A/C非作者/UI/运维/生产签收。恢复后当前正文直接供旧详情及独立搜索读取，搜索仍不查私有history；默认关闭的API不等于已上线产品。managed-backup自动覆盖、跨仓索引、标签/订阅/可靠通知/举报、高级组织、Wiki历史/安全更名及其它F域仍保留。


作者验证见[回执](evidence/2026-11-16-discussions-history-restore.md)：62专项/726相关/2736服务及九条native/OAuth链通过，不代替非作者/生产签收。
