# 校内发布审核部署

首次发布由分团委、分党委、智慧校园部依次审核。分支更新在终审前增加首次发布记录中的原创者。终审通过后，由智慧校园部账号执行发布。已发布分支的更新仍使用固定提交和目标 SHA 校验。

1. 在已应用 `0001-native-publication-policy.patch` 的现行 Gitea 源树上应用 `0002-owner-revision-isolation.patch`。保留当前部署的其他原生扩展。先运行 `git apply --check`，再沿用 `bindata sqlite sqlite_unlock_notify` 构建参数。

发布后 Fork 依赖在同一源码上依次应用 `0003-private-published-fork.patch`。它将受审核的归档版本复制到个人私有仓库，只传输默认分支可达的 Git 对象。门户通过原生版本响应的 `X-WHU-Publication-Fork` 头确认支持后才发起 Fork。
2. 备份发布 SQLite、Gitea 数据和策略文件。旧流程中已执行发布、结果尚未核对的记录需先完成核对。开启多级审核时，旧流程未发布的申请从分团委重新开始，旧决定仍留在台账。
3. 按生产环境模板设置 `WEB_PUBLICATION_MULTISTAGE_ENABLED=true` 和三个 `PUBLICATION_*_REVIEWER_IDS`。使用已获授权且互不重叠的 Gitea 账号 ID。智慧校园部的发布权限由阶段名单授予，平台管理权限仍由 Gitea 站点管理员身份控制。服务令牌沿用受保护的配置。
4. 检查门户就绪状态。原生 `/api/v1/version` 须向受信服务身份返回当前策略摘要及 `X-WHU-Publication-Revisions: owner-code-v1`。已产生多级台账后，回退同样需要支持该台账和修订策略的版本。
5. 在受控仓库复验首次发布、驳回重提和分支更新。核对退回后仅作者有代码写权限，仓库仍为私有且作者无法改变可见性。更新发布前原公开提交保持可读，发布后查到每轮处理人、时间、结论和意见。

历史仓库有发布记录但缺少首次发布人时，平台管理员在仓库管理中核实并登记原创者。系统核对 Gitea 账号编号、账号名和激活状态，并记录登记依据。
