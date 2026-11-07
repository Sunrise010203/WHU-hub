# B：双模式后端增量设计

用户已批准增量方案，范围限 server/shared、业务文档、验证脚本；保留现有未提交工作。

## 契约与读取

新增 `/api/portal/v1/workspace/repos`，复用现有列表分页与授权。每个项目聚合仓库、默认分支最新提交、管理员可读协作者、首批待审核 PR。只读用户的协作者字段为 null（不是空列表）。空仓库没有提交或分支；上游故障不伪装空态。返回前复核身份和仓库权限。轻量/专业共用同一响应，不新增权限概念。

## 场景策略

创建请求可选 `scenario: coursework | research | personal | open-source`。缺省保持旧行为；coursework 无论请求可见性均创建 private。场景存于 Gitea 原生 topic `luojia-scenario-<scenario>`，不引入第二套仓库库。带 coursework topic 的仓库不能通过门户 settings 改为 campus；settings 不接受 scenario，不能自行解除锁。标记失败返回不确定结果，私有仓库不删除、不重试。Gitea 原生管理员仍可移除 topic；此策略不是对原生管理员的不可撤销锁。

## 自动 PR 安全切片

新增 GET/POST `/api/portal/v1/repos/:id/auto-pr`。分支固定 `auto-pr/<当前登录名>`，使用当前用户 OAuth，不收客户端分支、身份或权限。POST 绑定 baseSha 和 draftSha（首次为 null）。首个提交复用已有 publishWebChanges，再创建同仓库 PR，写后核对 SHA、身份和权限。不向默认分支写入，不强推，不清理未知结果，不补发写请求。

Gitea contents API 未提供整分支 CAS。故已有分支追加明确返回 503 AUTO_PR_APPEND_UNAVAILABLE，能力字段 appendSupported 固定 false；过期 draftSha 返回 409；孤立分支/已关闭 PR 返回恢复所需状态，不创造后缀幽灵分支。本轮不宣称实现完整 B-03，后续需 C 提供经过验证的用户身份 CAS 传输。PR 与 commit 是多步操作，不承诺跨步骤事务。

## 验收

测试覆盖严格参数、403、409、503、空态、当前用户令牌、课程锁、保护分支、原子多文件提交和未知结果；运行 npm test/build/test:e2e/verify:collaboration。只报告实际运行结果，mock 不代替真实原生能力证明。
