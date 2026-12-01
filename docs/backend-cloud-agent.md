# 云端委派与自动审查

本地候选，默认关闭，尚未部署。与已有人工 Coding Agent 和 VSIX A/B 独立。

- Issue：写成员选择 Issue、目标分支和文件白名单，在预览中确认模型服务及可选隔离测试。服务器继续处理已入队的任务，用户可在 Coding Agent 页查询，或在发送写请求前取消。门户只向 verifier 提交预先配置的 Node 测试入口和受限文本快照，从不本机执行。
- 草稿 PR：仅限私有、非 Fork 的 SHA-1 仓库。仓库管理员单独启用、委派人明确同意、隔离测试通过且托管端声明原生能力后，才会创建 `agent/task-<任务 UUID>` 分支与初始草稿 PR。否则只保留提案；遇到权限或版本漂移则拒绝写入。不修改目标分支，不创建普通 PR，不自动合并。
- PR：私有仓库显式启用后，接收 Gitea 的 `pull_request` `opened` / `synchronized`。每仓单独密钥，校验 `X-Gitea-Signature` 的原始字节 HMAC-SHA256；再通过仓库专用机器人读回 PR 原生 ID、同仓身份、双分支和 SHA。Fork、普通评论和旧事件不触发。按仓库身份、PR、双提交/分支和策略修订去重。
- 审查只发送安全的新增行证据，候选建议必须逐字引用来源且与固定头提交文件一致。只发布一次版本绑定的原生 `isolated-review-v2` COMMENT，不跑仓库代码，不批准、不合并。只审查有限文本，不是完整审查或 CI 结果。原生托管服务在审核事务内复查资格和分支；门户与 Gitea 及 Git 并非跨系统原子事务。

## 隔离环境配置

两项全局开关默认 `false`：`CLOUD_AGENT_ISSUES_ENABLED`、`CLOUD_AGENT_REVIEWS_ENABLED`。启用任一项还需要 HTTPS Gitea、模型配置、静态目录外单独的绝对 `CLOUD_AGENT_DB_PATH`、独立 `CLOUD_AGENT_ENCRYPTION_KEY`（32 字节，64 位十六进制）。将 SQLite 文件及 WAL 放在可持久化的本地卷，仅授予门户用户访问；备份必须连同原密钥的安全恢复流程一起验证。

`CLOUD_AGENT_REPOSITORIES` 是可用仓库白名单，例如 `[{"repo":17,"issueBot":21,"reviewBot":22,"draftBot":23,"tests":["test/main.test.js"]}]`。示例编号仅为占位。配置的机器人必须各自独立、非站点管理员；不同仓库不能重用，不得使用人的凭据。

- `CLOUD_AGENT_ISSUE_TOKEN_17`：专用于该仓的只读 API token（`read:user`、`read:repository`、`read:issue`）。由于上游只允许仓库管理员/全站管理员查看其他成员权限，授予该账号单仓管理员角色，但令牌不授予写 scope；账号不得是仓库所有者，门户也没有该账号的写调用。
- `CLOUD_AGENT_REVIEW_TOKEN_17`：专用私有仓直接读取成员，不能有代码写权限或管理权限。Gitea 将 PR 审查 POST 划入 `write:repository` scope，另需 `read:user`；scope 不是代码写权限，仓库成员角色仍须只读。Gitea 未提供 COMMENT 专用令牌 scope，门户仅调用原生 COMMENT 写路径。不得给账号其他仓库权限。`CLOUD_AGENT_WEBHOOK_SECRET_17` 是独立的 webhook 签名密钥。仅为此仓在隔离 Gitea 配置 `application/json` 事件投递到 `/api/portal/v1/cloud-agent/webhooks/17`，选择 Pull Request 创建及同步事件。
- `CLOUD_AGENT_DRAFT_TOKEN_17`：可选的专用发布身份，使用 `read:user` 和 `write:repository`。只在该私有仓授予 Code 写权限、PR 读取权限；不要授予管理员角色或其他仓库访问。Gitea 的令牌 scope 不能限制分支，应隔离存储此凭据并配置目标分支保护。继续部署前，隔离托管实例需应用原生补丁 0049，并在 **Gitea 进程** 设置 `WHUHUB_CLOUD_DRAFT_BOTS=17:23`（多个绑定以逗号分隔）。未配置时，原生入口拒绝发布。若仓库注册了 push/PR 触发的 CI，请先确认任务分支与草稿事件的受信策略，避免发布提案间接触发带网络或凭据的任务。
- 可选的 `AGENT_VERIFIER_URL` / `AGENT_VERIFIER_TOKEN` 指向现有独立 HTTPS verifier。`tests` 是运维固定且不得被提案修改的测试入口；不接受任务自带命令。verifier 本身须保留 digest 固定镜像、无网络、无凭据的部署约束。

项目管理员在 Coding Agent → 云端任务 → 仓库自动化设置中单独启用功能并确认模型外发。仅配置全局环境不会使任何仓库开始运行。

策略还绑定仓库的当前身份。仓库转移、改名或可见性变化后，原策略不会自动授权新身份，原任务也不在新身份下展示。

任务持久化；同一仓库串行，过期租约可重新领取，维护模式不领取任务。写入前先记录发布意图。响应不明时只读核对同一 PR 的审查，或任务分支上的草稿状态、机器人、标记、提交父版本和文件；不能证实则显示待核对，不重试写入。不要清空队列来重放事件。队列有限额，需要容量维护时应保留审查去重记录。模型正文、verifier 日志和仓库快照不进入应用日志；必要的提案和审查回读正文加密存储。

原生草稿入口复用 Git hooks 与 Gitea 草稿事务。发布只允许创建尚不存在的任务分支，事务内重新检查委派权限、Issue 内容和基线。门户 SQLite、Git ref 与 Gitea 事务不是一个原子操作；后段拒绝时可能留下任务分支。不要自动删除该分支或重新发布，请先核对任务记录与 Gitea 状态。

启用前需在独立仓库联调实际 Gitea 补丁、签名 webhook、门户工作者和独立 verifier。逐项核对机器人 scope / 角色、同事件只产生一次审查、更新 ref 或撤权后不再写入、丢失写响应只读核对、隔离失败仅保留提案，以及正常路径创建不可合并的原生草稿。门户注入及原生集成测试分别覆盖各层，不能替代跨服务联调。
