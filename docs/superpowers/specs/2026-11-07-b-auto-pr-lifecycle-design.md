# B：自动审核生命周期收尾

日期：2026-11-07。用户要求继续 B 工作，自主选择方案、不再逐项请求批准；仅完成后报告。范围仍为双模式分工书的 B 后端，不接管 A 的 UI 或 C 的部署。

## 决策

- 不删除、重置或强制改写固定分支，也不生成后缀分支。相比删除重建及额外周期分支，保留 `auto-pr/<login>` 更符合单活跃草稿约束。
- 合并后通过独立、明确确认的 `POST /auto-pr/cycle` 提交下一轮文件并创建一个新 PR。旧 PR 保持 merged/closed；已有草稿必须等于原 PR 已审核的 head，拒绝额外原生提交。新文件树取当前 main 加本次修改。旧草稿和 main 不相同时，先构造树严格等于 main 的双父基线桥接提交，再构造单父普通文件提交；一次 lease 推送同时发布两者，保持快进和两侧历史。直接把文件修改放在双父 merge commit 中的方案已被本地 Git rebase 反例否决：原生 rebase 会跳过 merge-only 修改。桥接不含用户修改，内容独立普通提交可参与原生 merge/squash/rebase。已删除的已合并草稿通过 expected-absent lease 创建，父节点只有 main，不恢复旧未合并文件；草稿已等于 main 也不需要桥接。
- 首次提交已写分支但创建 PR 失败，提供 `POST /auto-pr/recover`：用户核对孤立草稿和 main 后，仅创建 PR，不再提交文件或移动分支。存在任何历史 PR 时拒绝使用此入口，关闭未合并继续走已有 reopen。删除的未合并草稿不自动恢复，避免撤销用户删除意图。
- 普通上传行为不变；不会静默恢复、换周期或重试。GET 选择最大 PR 编号的历史记录，而不是依赖上游更新时间排序。

## 契约和安全

`cycle` 请求：`{number,baseBranch,baseSha,draftSha:string|null,message,files,confirm:true}`，严格字段、完整 SHA、1MiB，与已有文本/路径/目录预算相同。201 返回 `AutoPrResult`，`change.baseSha` 为当前 main。必须启用现有安全追加运行时及三个既有开关，不新增开关。空分支租约只用于已合并后的新周期，普通追加仍不允许缺失草稿。

`recover` 请求：`{baseBranch,baseSha,draftSha,title,confirm:true}`，严格字段、8KiB、标题1–200字符。201 返回 `AutoPrState`。不依赖 Git CLI 或追加开关，仅使用当前用户 OAuth 原生 PR POST。

两者均校验当前用户、项目、默认分支、写权限、main/草稿 SHA、同仓库固定分支及完整有界 PR 列表，原生 detail 复核合并状态。真实探测发现 Gitea 历史 PR 的 `head.sha` 会跟随固定分支，因此新周期必须另读并核对原生 `refs/pull/<number>/head` 的已审核提交，不依赖历史 API 的动态 head；缺少该原生证明则拒绝。分支复用后历史 `head.sha` 展示可能变化，不承诺旧 API 的动态字段不变，保留的是已合并状态、评论、审核、原生历史 PR ref 和 Git 提交。发送前重复核验；审计 started 失败不写入。前后审计只含元数据。CSRF/Origin/维护/撤权/保护由现有服务和原生权限最终裁决。

原生 Git ref 有真实 SHA/不存在租约。PR 创建没有 SHA CAS，不虚构跨 ref 与 PR 的事务或跨实例互斥；原生创建后独立核对 PR、heads 和授权。推送或 PR POST 开始后的故障，不重试、回滚或补偿，503 `WRITE_OUTCOME_UNKNOWN`（Git）或 `AUTO_PR_OUTCOME_UNKNOWN`（PR）。cycle 推送已成功但后续预检失败也必须为未知结果。新 cycle PR 创建失败后不得再次上传，应读取状态并在原生服务核对；不自动删除已提交数据。

## 验收

先写失败测试，再实现：严格输入、SHA/权限/身份变化、只有已合并允许新周期、外部草稿提交拒绝、孤立恢复只产生一个 PR POST、响应丢失和前后审计故障、新旧历史选择、路由预算及所有既有安全控制。真实隔离 Gitea + 普通协作者 OAuth 验证 merge/squash/rebase 后的新周期、保留两侧历史/当前 main 文件、分支不存在租约、同 PR 后续追加、并发竞争、保护/撤权及响应丢失。运行全后端、构建、浏览器和既有三个真实切片；证据区分当前工作区、只含 B 的提交快照及历史结果。不修改真实 .env，不自动部署。
