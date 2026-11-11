# 审核草稿安全收口

Gitea 28.2.0 新虚构同仓PR实测：先创建带隐藏行评论的PENDING，再POST COMMENT，返回相同review ID，PENDING变COMMENT，未展示行评论也被发布。跨Fork旧门禁已有同类NO_GO；同仓旧入口此前未一致封堵。

现在 `GiteaCollaboration.review` 对COMMENT/APPROVED/REQUEST_CHANGES全部返回422 `REVIEW_DRAFT_ISOLATION_UNSUPPORTED`，不派发原生审核POST。仍保留身份/PR归属/当前SHA检查，跨Fork继续原有422限制。没有开关可以绕过；先查无草稿不能消除并发竞态，不能作为安全实现。

真实Gitea模式页面保留Diff、审核记录和普通讨论，移除审核提交表单并解释隐藏草稿风险；Demo内存审核仍可用于演示。普通评论不等同批准，不能靠它宣称审核业务完成。审核人请求及已提交行评论功能不变。

原生服务允许用户自行核对完整草稿后审核，但门户不自动代跳、提交或重试。不声称显式review ID端点能原子隔离；未建立安全审核提交能力，仍NO_GO。

先失败服务测试复现旧入口未拒绝，再封堵；专项35服务、8浏览器通过。首次浏览器新测试占用共享Demo分支对导致既有PR创建失败，测试结束显式关闭其自己创建的PR后全轮通过；不是放宽产品安全条件。原生/真OAuth/总回归原始证据见本轮合并回执。
