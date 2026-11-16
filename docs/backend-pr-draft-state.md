# 独立草稿 PR 生命周期：本次原生 REST 路线 NO_GO

2026-11-14，推进F06草稿/准备好审核的能力核验；不是新功能或完成子项，累计仍58。学校SSO排除。[实施记录](plans/2026-11-14-draft-milestones.md)。

## 实测而非字段猜测

全新Gitea 28.2.0虚构仓库、普通write作者，原四scope。原始结果见[本批回执](evidence/2026-11-14-draft-milestones.md)与[冻结原生报告](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/draft-milestones-20261114/native-frozen.json)。

- POST创建PR携带`draft:true`、普通标题，原生成功但实际`draft:false`。
- 对同一PR PATCH `{draft:true}`后仍false，不能因为HTTP成功就宣称已转草稿。
- PATCH标题为`WIP: ...`，实际`draft:true`；再PATCH `{draft:false}`，仍true。
- 仅去掉WIP标题前缀就变false。作者、正文、base/head和最终全部Git refs保持；测试创建的PR内部ref是在夹具准备之后才冻结，不能把自己的建PR算成产品改Git。

因此本次“显式draft字段创建/切换”路线**NO_GO**，所见draft是标题派生行为。不能用门户布尔字段、改标题前缀、只读标志或第二套本地状态冒充与标题独立的草稿生命周期；也不能以旧内容编辑可以改WIP标题就勾掉F06草稿任务。没有新增产品路由、开关、数据库、scope或UI。

## 未解决与后续要求

独立草稿/ready转换及对应权限、审核请求/通知、合并阻止、跨Fork和并发仍未交付。当前证据只否定本次原生REST字段路线，不表示所有替代方案已穷尽，更不改变整体计划。需要以可验证的权威生命周期模型和端到端守卫证明替代方案，不能依赖预读或UI禁用冒充原子保护。安全审核草稿隔离是另一个问题，[safe-review NO_GO](backend-review-draft-safety.md)不受本次测试改变。
