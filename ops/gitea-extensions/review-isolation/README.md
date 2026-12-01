# 独立本地原生审核扩展

这是2026-11-18获准的原生源码扩展，**不是现有实例补丁或生产发布**。完整实施要求见[清单](../../../docs/plans/2026-11-18-r01-native-review-extension.md)。学校SSO不在范围。

最新候选为0010的 **`isolated-review-v2`**；0002中的v1载荷仅为历史检查点，不再被最新候选接受。消费者必须明确检查v2，不得剥掉选择信息降级或fallback到旧集合提交入口。

0011继续提供R01.3的**线程模型基础层**，尚无新线程能力声明、服务/API或门户入口；不替代上面已验收的0010二进制。接口接入及suggestion闭环仍待，不能据此签收R01.3。

## 固定来源

- 上游：[go-gitea/gitea@829b49c1ae96015e345f9d2a0eb1ea7acd5f31e1](https://github.com/go-gitea/gitea/commit/829b49c1ae96015e345f9d2a0eb1ea7acd5f31e1)，tree `1c8a1d3de82497469cfc20cc91bff947ae10cc8b`。
- 来源于现有二进制内嵌build metadata；已重建1397个Git tree对象并核对6366个文件blob。GitHub API报告签名valid，不冒称已独立验证发布二进制供应链。
- 本地源码在忽略的`.runtime/native-gitea-source/829b49c1ae96/`；导入基线`6b5abfce8e722329ceb1411e39f06158e8a95efd`是本地归档提交，**不是上游commit**。Windows Git属性会规范少数旧CRLF夹具，补丁不涉及这些夹具；原始字节证明以归档/源码树回执为准。
- 工具链是独立解包的Go1.27.4，官方archive SHA校验后使用；源码声明Go1.27、toolchain1.27.2。未改go.mod/go.sum、不安装系统服务；编译时只改当前子进程环境。

## 0001 模型检查点（保留）

`0001-isolated-review-model.patch`只建立原生模型原语和迁移：新建独立已提交Review/Comment、不复用PENDING；保存`commit_bound`并在审核计数时排除非当前完整head的该类批准；原生事务回滚可撤销本次尚未提交的行。旧集合提交入口及旧审核语义保留。

**0001检查点当时尚无新API或门户安全审核写入交付。** 该模型测试不能替代原生服务权限/状态、此次完整行载荷、通知隔离、真实并发、源分支/内部PR ref及合并时最终锁定的来源head。审核计数预检不是Git/DB原子事务，仍须在真实合并消费链证明新head不能借旧审核通过。后续0002补服务/API，但现有审核flag仍保持NO_GO，不能调用旧集合API后凭`commit_id`/本地锁假装使用本扩展。

`v358`是此固定源码的本地候选迁移号；未来若换源码必须重新审查迁移冲突与兼容，不能直接复制到升级实例。仅在新虚构数据库验证，不可连现有DB执行迁移，不向原生DB绕过模型写业务行。

## 复现模型测试

在精确上游源码的独立副本中检查后应用补丁（不要在现有运行组件目录操作）：

```powershell
git apply --check <本目录的绝对路径>/0001-isolated-review-model.patch
git apply <本目录的绝对路径>/0001-isolated-review-model.patch
go test -tags 'sqlite sqlite_unlock_notify' ./models/issues/ ./services/pull/ ./services/convert/ ./modelmigration/ ./modelmigration/v29/
make fmt
make lint-go
```

Go依赖默认proxy.golang.org在本机连接失败，保留原失败；本批改用当前子进程`GOPROXY=https://goproxy.cn`，仍保留go.sum及sumdb校验，未使用insecure/跳过TLS或`GOSUMDB=off`。代理选择不写入系统或项目配置。

构建产物只允许独立路径`.runtime/native-gitea-extensions/`，版本加本地后缀以防误认；不覆盖`.runtime/native-gitea/gitea-28.2.0-windows-amd64.exe`。0001的模型候选编译不能替代原生API、独立实例或产品真实OAuth验证，不能计为R01.2 VERIFIED或增加历史98/main74。

## 0002 隔离提交服务/API候选

`0002-isolated-review-service-api.patch`须在0001之后应用。它增加独立端点，旧集合提交入口及旧草稿行为不改：

- `GET /api/v1/repos/{owner}/{repo}/pulls/{index}/reviews/isolated`：需认证且有原生读取权限，返回`{"capability":"isolated-review-v1"}`。旧实例不能因忽略一个新字段而误用旧集合接口；消费者不得fallback。此标识仅指本节提交契约，**不宣称已完成最终合并head保护**。
- 同路径`POST`：新建并提交独立review，返回201及原生`PullReview`（新字段`commit_bound=true`）；没有请求幂等保证，不可自动重试未知结果。必填`event`仅COMMENT/APPROVED/REQUEST_CHANGES，`commit_id`和`base_commit_id`均为完整小写SHA，必须分别匹配实际来源分支/内部PR ref与实际目标分支。
- `body`及每条行评论正文各限64KiB；`comments`最多100条，沿原生`path/body/old_position/new_position`结构，必须恰有一侧正行号。COMMENT/REQUEST_CHANGES可只含明确行载荷，空正文且无行则拒绝。此处只提供单行审核载荷，**不是R01.3完整多行线程或回复**。不接受附件、隐式草稿、start_line等未知字段、重复JSON字段或额外JSON对象。
- 原生服务重新读取PR及双仓权限，检查归档/关闭/作者与锁定限制；旧侧merge-base从两个固定SHA计算，不取可变`pr.MergeBase`。校验真实文本文件/行号（文件最多8MiB），patch使用literal pathspec，blame使用固定SHA，避免方括号文件名匹配旁边文件；不按当前live head生成patch。
- 模型事务包含新review、timeline及所有明确行、mention更新和正常审核请求清理；新批准只清旧批准/拒绝的official，不碰隐藏PENDING的字段。服务独占事务，拒绝嵌套调用以避免父事务未提交就发通知；成功commit后仅派发此次review/行的原生通知。通知不是持久outbox，不承诺崩溃后恰好一次送达。

```powershell
git apply --check <本目录的绝对路径>/0002-isolated-review-service-api.patch
git apply <本目录的绝对路径>/0002-isolated-review-service-api.patch
go test -tags 'sqlite sqlite_unlock_notify' ./modules/json/ ./modules/structs/ ./models/issues/ ./services/pull/ ./services/convert/ ./modelmigration/ ./modelmigration/v29/ ./routers/api/v1/ ./routers/api/v1/repo/
go test -tags 'sqlite sqlite_unlock_notify' ./tests/integration/ -run '^(TestAPIIsolatedPullReview|TestAPIPullReview|TestAPIPullReviewRequest|TestAPIPullReviewCommentResolveEndpoints|TestAPIPullReviewStayDismissed|TestAPIBranchProtection)$'
make fmt
make generate-swagger
make lint-go
```

集成测试仅使用原生httptest、虚构SQLite及独立测试仓库，不是门户OAuth或独立运行候选服务。来源在写第一条行后推进的确定性交错、第二条行写库故障的整单回滚已有专门测试；不把这些测试扩大成所有Git/DB跨事务、权限撤销或PR重定向并发已经原子解决。最终合并真正clone选定的tracking SHA保护、更多跨通道并发及门户默认关闭集成仍待，旧写NO_GO保持。原二进制/现有DB/生产开关不变，不push、不合main、不部署。

## 0003 实际抓取head的批准数量保护

`0003-fetched-head-approval-protection.patch`须在0001/0002之后应用，对应独立原生commit `5858f683f3172752c85031ab78bc73585264f576`。

- `RequiredApprovals`在实际合并临时仓库抓取来源后、以及记录合并意图后/推送前再次检查。`commit_bound`批准必须匹配该仓库`refs/heads/tracking`的完整SHA，不再以可能滞后的内部PR ref代替真实合并输入；同树新SHA不继承批准。此检查不用于反向同步分支的更新操作。
- 原生未绑定审核仍保留既有计数与`IgnoreStaleApprovals`语义；本补丁不把旧审核改绑或迁成新审核，也不强制未保护/零批准门槛的分支必须审核。删除/撤销全部批准不会因为“已无绑定审核”而跳过门槛。
- Web/API将用户明确的`force_merge`传至最终检查，只有原生`CanBypassBranchProtection`允许者可绕过。管理员正常合并不隐式绕过；`BlockAdminMergeOverride`和已有绕过白名单不变。自动合并显式禁用force，即使内部误传true亦不能绕过。
- 推送前发现批准不足，API返回既有405类别、Web显示既有未就绪提示；尚未推送的合并意图清空。特别覆盖空PR：其候选SHA本已在目标分支，不能把“已在目标中”误当此次推送成功而保留错误意图。

```powershell
git apply --check <本目录的绝对路径>/0003-fetched-head-approval-protection.patch
git apply <本目录的绝对路径>/0003-fetched-head-approval-protection.patch
go test -tags 'sqlite sqlite_unlock_notify' ./models/issues/ ./services/pull/ -run '^(TestMergeCommitBoundApproval.*|TestApprovalCountForSelectedCommitKeepsLegacyPolicy|TestCommitBoundApprovalRequiresExactHead)$'
go test -tags 'sqlite sqlite_unlock_notify' ./tests/integration/ -run '^(TestAPIIsolatedPullReview|TestAPIIsolatedPullReviewMergeGuard|TestAPIPullReview|TestAPIPullReviewRequest|TestAPIPullReviewCommentResolveEndpoints|TestAPIPullReviewStayDismissed|TestAPIBranchProtection)$'
make fmt
make generate-swagger
make lint-go
```

这只是**批准数量门槛**的最终输入绑定，不是所有合并保护已完成。独立CODEOWNERS消费仍沿旧可变ref/审核筛选，须另外绑定后验收；状态检查、PR状态/重定向/权限并发、Git/DB原子性亦不能据此宣称解决。正向测试只证明全新独立批准可越过本检查并到达推送前哨兵，不代表已成功运行Git hook/真实合并；独立候选实例及门户OAuth仍待，旧审核写NO_GO不变。完整验证与失败历史见[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)。

该冻结13包编译/12包执行测试通过（258顶层/488通过事件，另1包无测试文件）、7组原生API旧链20通过事件，fmt/Swagger/Linux lint/独立编译通过；[27制品索引](../../../docs/evidence/r01-native-review-merge-20261118-artifacts.csv)保留失败及重放证明，不提交原始日志或数据库。原二进制、56门户源及旧29/33制品不变，不push/合main/部署。

## 0004 CODEOWNERS 的固定合并输入保护

`0004-fetched-codeowner-review-protection.patch`接在0001–0003之后，对应独立原生commit `7042628245bbd49e5a356602cf2aa7afb6374ab2`，不改变API载荷或数据库schema。

- CODEOWNERS规则从合并临时库的完整`refs/heads/original_base` SHA读取；匹配文件从同一临时库的固定base/head计算merge-base及diff。审核绑定核对实际抓取的`refs/heads/tracking`完整SHA，不使用滞后的内部PR ref，也不在临时合并后改读新base的规则。
- 即使`RequiredApprovals=0`，独立开启的CODEOWNERS门槛也在抓取后、推送前执行。先沿原生规则取最新approve/reject/request审核，再过滤stale及不匹配head的绑定审核，不能复活更旧批准。未绑定审核、非official CODEOWNER、作者豁免及原生团队规则不另改政策；force/auto继续复用0003的原生资格边界。
- 定向测试覆盖同树新SHA、新增受管文件、clone后live规则变化、推送前撤销、最新错误head/拒绝/请求及隐藏PENDING。原生API保护合并测试实际运行Git pre/post-receive hook：旧批准拒绝，新独立批准后普通双父合并成功，第二父准确等于选定head；旧审核commit及隐藏PENDING/行逐字段不变。

```powershell
git apply --check <本目录的绝对路径>/0004-fetched-codeowner-review-protection.patch
git apply <本目录的绝对路径>/0004-fetched-codeowner-review-protection.patch
go test -tags 'sqlite sqlite_unlock_notify' ./services/pull/ -run '^(TestMergeCodeowner.*|TestMergeCommitBoundApproval.*)$'
go test -tags 'sqlite sqlite_unlock_notify' ./tests/integration/ -run '^(TestAPIIsolatedPullReviewProtectedMerge|TestPullView_CodeOwner|TestPullNonMergeForAdminWithBranchProtection|TestPullForceMergeForBypassAllowlistUser|TestPullAutoMergeAfterCommitStatusSucceedAndApproval|TestAPIMergePull)$'
```

带hook的集成测试要求**独立源码副本**根目录有匹配候选的`gitea`可执行文件（Windows为`gitea.exe`）。本批仅在确认该路径不存在后建立测试hardlink，核对SHA，结束后删除该精确别名；不替换现有实例、不禁用hook。测试框架临时监听3003、使用虚构SQLite/PAT，**不是standalone候选实例或门户OAuth**，不能据此开放旧NO_GO。

冻结13包编译/12包执行测试（262顶层/501通过事件，`services/automerge`无测试文件不计）、13组API/旧链34事件通过；fmt、Swagger不变、Linux lint及独立编译通过。最终clean-commit候选另重跑实际hook保护合并通过，不重复计入上述覆盖数；测试别名已删除，3003无监听。失败历史、最终候选和重放证明见[28项制品索引](../../../docs/evidence/r01-native-review-codeowner-20261118-artifacts.csv)及[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)。原生Windows清理仍有文件占用警告，不能声称全部临时目录已删除。

这只补完两类审核门槛的选定输入检查：其它保护（尤其状态检查）的固定head消费、跨通道PR状态/权限撤销/重定向并发、DB清理失败恢复安全、独立实例及门户默认关闭入口/真实OAuth仍待；不宣称Git/DB原子性、R01.2 VERIFIED或B全量完成。不push、合main、部署或启生产flag，A前端不变。

## 0005 状态检查绑定实际抓取head

`0005-fetched-head-status-protection.patch`须在0001–0004之后应用，对应独立原生commit `69d1d174218c0fb69ee98ed49a81e9e26435d020`。

- 原生状态预检读取**当时的实际来源分支/ref**，不应误称它只读取内部PR ref；问题是预检与实际clone、推送之间会变化。最终门槛现在与审核门槛一样，固定使用临时库`refs/heads/tracking`完整SHA，两次读取该SHA的最新状态，而不重新选择live来源head。
- 状态仍按原生语义在**目标仓库ID + 选定SHA**下查找；不同来源仓库中同SHA、同context的成功状态不能代替它。复用`EffectiveRequiredContexts`及`MergeRequiredContextsCommitStatus`，保留glob、缺失必需状态、最新状态、skipped及无context时聚合全部状态的策略。
- 分支自身状态开关关闭时，已有保护规则下的required scoped workflow仍须出现并通过；没有保护规则则沿原生策略不新增门槛。零审核批准数不能跳过状态检查。显式force继续受原生管理员/绕过白名单限制，自动合并即使误传force也不能绕过。
- 推送前状态变坏返回原生未就绪错误并清理尚未推送的合并意图。新测试覆盖预检后同树新SHA、clone后live来源变化、跨仓状态隔离、确定性的意图写入后失败、force/auto及策略兼容。原生API测试通过状态API发布选定SHA状态，在意图阶段注入失败，证明405/目标不变/意图清空，再发布新成功状态后真实hook合并；旧绑定审核及隐藏草稿不变。

```powershell
git apply --check <本目录的绝对路径>/0005-fetched-head-status-protection.patch
git apply <本目录的绝对路径>/0005-fetched-head-status-protection.patch
go test -tags 'sqlite sqlite_unlock_notify' ./services/pull/ -run '^(TestMergeCommitStatus.*|TestMergeCodeowner.*|TestMergeCommitBoundApproval.*)$'
go test -tags 'sqlite sqlite_unlock_notify' ./tests/integration/ -run '^(TestAPIIsolatedPullReviewProtectedMerge|TestPullAutoMergeAfterCommitStatusSucceed|TestPullAutoMergeAfterCommitStatusSucceedAndApproval|TestPullAutoMergeAfterCommitStatusSucceedAndApprovalForAgitFlow)$'
```

仍须遵守0004的独立测试hook别名要求；不连接现有数据库，不禁用hook。此补丁不改变状态发布权限或新增可信发布者认证，**不是R06/R08可信CI门禁交付**，也不是Git/DB原子事务。请求变更/审核请求、受保护文件/落后分支等其余最终保护、状态/权限/重定向交错及DB清理失败恢复安全仍须继续验收；独立standalone实例、门户默认关闭入口与真实OAuth未由本补丁交付，旧NO_GO及B目标数保持。

冻结13包编译/12包执行测试（268顶层/517通过事件，另1包无测试文件）、16组原生API/旧链43事件通过，包含普通/Fork/AGit自动合并及状态显示兼容；fmt、Linux lint 0 issues、独立编译/版本检查通过。最终hook候选metadata为`69d1d17`且`vcs.modified=false`，不是首个dirty构建；测试别名已删、3003无监听。21项制品、RED和重放证明见[索引](../../../docs/evidence/r01-native-merge-status-20261118-artifacts.csv)及[R01摘要](../../../docs/evidence/2026-11-17-r01.md)。受影响包有5条、最终集成有2条Windows占用清理警告；旧29/33/27/28制品、原exe及56门户源不变，不声称全部临时目录已删除，不push/合main/部署/启用。

## 0006 合并意图清理失败后的恢复

`0006-merge-intent-recovery-proof.patch`接在0001–0005之后，对应独立原生commit `d4486688954b43db103c77ae3f5d41d65858db4c`。它保留“记录意图后再检查保护”的顺序，不以挪动检查或关闭恢复来绕过故障。

- 新增原生`merge_intent_base_commit_id`，与候选SHA、合并者和时间同事务记录；值来自本次合并临时库的完整`original_base`，不是可变的目标分支或PR的`MergeBase`。恢复必须证明候选现在位于目标分支，且原本不在该快照的祖先集合中。空/no-op候选即使清理写库失败，也不能据遗留意图跳过保护并关单。
- 自动合并行与PR意图仍同事务；记录或清理事务失败不再泄漏未提交的内存字段。尚有意图时不走“手工推送已合并”的自动检测兜底；没有意图的正常手工推送检测保留。这会保守延后有未决意图时对其它手工合并的识别，不伪造成功。
- 新本地候选迁移`v359`只加列，默认空，**不拿旧`MergeBase`猜测或回填证明**。旧已合并行不改；旧未完成意图若候选不在目标中，可重新正常尝试；若候选可达但缺少原始证明，则返回`ErrMergeRecoveryUncertain`，必须另行人工核对，不能自动关单或直接补造证明。升级源码前须重新审查迁移号，不能应用于现有数据库。
- 已成功推送、但最终写库失败的普通双父/FF及自动合并可以从持久意图恢复，目标SHA不再改变。未实际更新ref的成功no-op若最后写库失败，也无法单凭意图自动恢复，需重新经过当前保护；这是有意的保守边界，不是Git/DB原子事务或推送者身份证明。

```powershell
git apply --check <本目录的绝对路径>/0006-merge-intent-recovery-proof.patch
git apply <本目录的绝对路径>/0006-merge-intent-recovery-proof.patch
go test -tags 'sqlite sqlite_unlock_notify' ./services/pull/ ./modelmigration/ ./modelmigration/v29/
go test -tags 'sqlite sqlite_unlock_notify' ./tests/integration/ -run '^(TestPullMergeRecoveryAfterActualPush|TestPullRejectedNoopMergeRecovery|TestAPIIsolatedPullReviewProtectedMerge)$'
go test -tags 'sqlite sqlite_unlock_notify' ./tests/integration/ -run '^TestManualMergeAutodetect$'
```

集成验证仍要求0004所述独立测试hook别名。真实推送后故障及no-op拒绝使用原生测试HTTP/虚构数据库；后台场景执行真实启动恢复入口/检查队列，两个重试场景仅暂停检查入队以确定性隔离竞争者，**不禁用Git hook、保护或恢复函数**。这是同进程重新读库的故障恢复验证，不是独立服务进程重启、standalone实例或门户OAuth验收。Windows手工推送旧测试另起测试进程执行，保留此前同进程夹具清理失败。

完整验证、候选commit、失败记录及顺序重放见[本批制品索引](../../../docs/evidence/r01-native-merge-recovery-20261118-artifacts.csv)与[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)。仍继续其余最终保护、跨通道状态/权限/重定向、独立实例及门户默认关闭入口/真实OAuth；不把这一恢复修复计成完整R01.2或B结项，旧NO_GO及业务计数不变，不push/合main/部署/启用。

冻结13包编译/12包执行测试（273顶层/528事件）、18组综合集成51事件及另进程手工检测1组1事件，fmt/Linux lint 0 issues和clean候选独立构建通过；28制品，旧29/33/27/28/21制品及原exe/56门户源不变。最终hook别名已删、3003无监听，Windows清理占用警告保留；不声称所有临时目录清理完成。

## 0007 其余最终合并保护

`0007-fetched-candidate-merge-policies.patch`接在0001–0006之后，对应独立原生commit `34461aa8dbaadd26da68f8fa3a205d530a4fd3b2`。仅补最终服务门槛，不修改API/schema、Git hook、原生bypass规则或依赖。

- 请求变更与待审核请求复用原生official/dismissed查询，在抓取后和推送前独立执行，零批准数量不能跳过。拒绝审核仍排除dismissed；审核请求仍不额外过滤dismissed/stale/绑定SHA，不借本批改变旧政策。
- 落后分支从临时库固定完整`original_base`与`tracking`重新计算，既不相信`CommitsBehind`，也不用已合并候选或重新选择的live ref代替输入。
- 受保护文件比较`original_base`和实际待推送候选的净变更，在LFS推送/记录意图前及意图后/推送前分别检查当前规则。NUL分隔、关闭rename检测，覆盖重命名源删除和目标新增；不把base-only变化或净no-op误报为本次修改，不使用`ChangedProtectedFiles`缓存。保留原生glob规则及大小写/空白处理，不增加`UnprotectedFilePatterns`豁免。换行文件名用可匹配的原生精确pattern验证，**不声称原生`**`通配符覆盖换行**。
- 只有显式force且原生bypass允许才越过政策拒绝，管理员普通合并不能隐式绕过，auto不借force。缺失Git对象/ref等技术错误仍返回错误，不能force吞掉。拒绝后沿0006清理意图；不是Git/DB原子事务，末次检查后的并发窗口仍需后续验证。

```powershell
git apply --check <本目录的绝对路径>/0007-fetched-candidate-merge-policies.patch
git apply <本目录的绝对路径>/0007-fetched-candidate-merge-policies.patch
go test -tags 'sqlite sqlite_unlock_notify' ./services/pull/ -run '^TestMerge(ReviewBlock|PolicyForce|OutdatedBranch|ProtectedFiles)'
go test -tags 'sqlite sqlite_unlock_notify' ./tests/integration/ -run '^TestAPIPullMergeLateProtection$'
```

集成仍使用0004所述独立候选hook别名及虚构SQLite/PAT。SQLite trigger仅在记录意图后启用四类规则；正常请求必须405、目标不变及意图清空，再用原生允许的显式force真实hook合并，精确双父且隐藏PENDING/行逐字段不变。特殊Windows非法文件名仅在临时库关闭`core.protectNTFS`以创建Git对象，不checkout这些路径、不改系统Git配置、不关闭生产保护。

完整失败、冻结候选、回归、顺序重放及边界见[本批索引](../../../docs/evidence/r01-native-merge-policy-20261118-artifacts.csv)与[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)。仍须PR状态/权限/重定向交错、standalone/真实重启及门户OAuth；不push/合main/部署/启用，不将本地候选计作R01.2或B完成。

冻结13包编译/12包执行（281顶层/583事件）、clean候选19组集成56事件及另进程手工检测1组1事件，fmt/Linux lint 0 issues、独立构建与顺序重放通过。37制品逐字节冻结，旧29/33/27/28/21/28制品、原exe和56门户源不变；hook别名已删、3003无监听，Windows清理占用警告保留。原生frontend manifest未构建，不算UI验收。

## 0008 当前合并状态、权限与意图清理

`0008-live-merge-state-and-intent-guards.patch`接在0001–0007之后，对应独立原生commit `1555168d0496713a712b04326b8e420f949d0448`。不改API/schema、依赖、Git hook或原生授权政策。

- 抓取后与意图后/推送前，重新读取PR的Issue/index/flow、来源/目标仓库和分支；已合并、关闭、WIP、目标归档或选择改变均拒绝。重新读取正常actor的有效账户及当前目标仓库权限，复用原生合并资格；无保护规则/零批准也执行，显式force不能越过状态或授权拒绝。特殊负ID actor保留原生身份上下文，不拿过期site-admin属性决定后续bypass。
- 记录意图不能覆盖已完成PR；清理只匹配本次候选、original_base、合并者和时间且仍未完成的PR，条件不符则事务/内存均不清。auto清理另匹配候选与合并者，不能清掉已换候选或换actor的记录。MySQL零changed-rows兼容分支已实现，但本批仅SQLite验证，不冒称MySQL验收。
- 新API交错用虚构SQLite的意图trigger：关闭/WIP/归档/撤销合并资格/retarget均应405、两个目标ref不变及意图清空；恢复原状态后普通真实hook合并，核对双父和旧隐藏PENDING/行不变。正常`ChangeTargetBranch`与Merge共用原生工作锁，**这不是公共retarget API真实并行验收**。

```powershell
git apply --check <本目录的绝对路径>/0008-live-merge-state-and-intent-guards.patch
git apply <本目录的绝对路径>/0008-live-merge-state-and-intent-guards.patch
go test -tags 'sqlite sqlite_unlock_notify' ./services/pull/ -run '^TestMerge(LiveStateGate|RechecksEffectivePermission|Intent)'
go test -tags 'sqlite sqlite_unlock_notify' ./tests/integration/ -run '^TestAPIPullMergeLateState$'
```

集成使用0004所述独立候选hook别名；完整失败、回归、候选与顺序重放见[本批索引](../../../docs/evidence/r01-native-merge-state-20261118-artifacts.csv)和[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)。这些检查只保证各检查时点，不提供Git/DB原子性、跨进程锁、同字段ABA或持久请求幂等。审核提交末尾的状态/权限终检、原生选择绑定契约、standalone/真实重启及门户OAuth仍待；旧NO_GO和业务计数不变，不push/合main/替换实例/部署/启用。

## 0009 隔离审核提交的末尾复核

`0009-isolated-review-final-state.patch`接在0001–0008之后，对应独立原生commit `c30e9182ce08651dd46db320178485c6a5cae399`。提取原有状态/权限检查以在同一提交事务首尾复用，不改API/schema、依赖或原生审核资格政策。

- 正常actor首尾都重新加载有效账户；首尾重读PR、Issue、双仓归档/读取权限、锁定后写权限及关闭/已合并/作者限制。末尾比较PR原生ID、Issue/index/flow、双仓ID和分支，不能只凭相同SHA接受写入期间的选择变化。
- approve/reject末尾重新计算原生official资格并与此次已记录的值相同才提交；资格变化则整单回滚，不静默升级、降级或重发。已有Git refs末尾检查仍在。失败回滚新review、正文/行及此前official更新，通知仍仅事务成功后发送，旧隐藏PENDING/行不读取来拼接载荷。
- 新服务用例在首行插入时注入11类状态/资格变化，观察首行确实写入后整单失败、旧批准/隐藏草稿逐字段不变及零审核/行通知；API覆盖关闭、归档、同SHA改目标和official撤销，失败后撤掉trigger，以全新明确POST证明正常提交仍可用。trigger是虚构SQLite故障注入，不是公共API真实并行验收；测试显式标记trigger影响的表供fixture重置，不能让上个场景的状态污染下一个。

```powershell
git apply --check <本目录的绝对路径>/0009-isolated-review-final-state.patch
git apply <本目录的绝对路径>/0009-isolated-review-final-state.patch
go test -tags 'sqlite sqlite_unlock_notify' ./services/pull/ -run '^TestSubmitIsolatedReviewService'
go test -tags 'sqlite sqlite_unlock_notify' ./tests/integration/ -run '^TestAPIIsolatedPullReviewLateState$'
```

失败、冻结候选、回归和0001–0009顺序重放见[本批索引](../../../docs/evidence/r01-native-review-state-20261118-artifacts.csv)与[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)。只复核事务当时可见状态，不保证所有数据库隔离级别下观察到外部并发，也未消除最后读取到commit的窗口；不宣称Git/DB原子性、ABA或持久幂等。**操作开始前**同SHA的retarget仍须新的显式选择绑定契约；standalone/真实重启、门户默认关闭接入/OAuth及其余R01目标继续保留，不push/合main/部署/启用。

冻结13包编译/12包执行（287顶层/615事件）、clean候选21组集成67事件及另进程手工检测1组1事件，fmt/Linux lint 0 issues、独立构建及顺序重放通过，32制品逐字节验证。旧29/33/27/28/21/28/37/36制品、原exe/56门户源不变；hook别名已删、3003无监听，Windows占用清理警告保留，不把未构建的原生前端manifest当UI验收。

## 0010 显式原生选择绑定契约 v2

`0010-isolated-review-selection-contract.patch`接在0001–0009之后，对应独立原生commit `8d48362f15f29ffc351961a1efa377e220ecc536`。本批修改请求契约及两份生成的Swagger/OpenAPI，**不改DB schema**、审核资格/合并政策或依赖。

- 同一GET端点现在只报告`isolated-review-v2`。POST除原有完整双SHA、明确事件/正文/行之外，必须有`selection`对象：正整数`pull_request_id/base_repo_id/head_repo_id`及非空`base_branch/head_branch`。PR ID取原生`GET …/pulls/{index}`返回的`id`，不是Issue ID或pull number；双仓ID和分支同样取已明确选择的原生PR元数据，不从接收时的新状态悄悄补造。
- 缺少/null/不完整选择返回400。通过现有状态/授权检查后，五字段须与当前PR完全匹配，分支名大小写敏感、不裁剪或规范化；不匹配409，即使两个SHA没有变化也拒绝。事务末尾仍复核原生PR选择、状态/权限/official资格及Git refs，不放宽0009。未知嵌套选择字段也严格400，不接受发布PENDING等旁路参数。
- 没有v1兼容分支或自动重试。测试中拒绝旧选择后，先重新GET并明确建立新选择，再做**新的**POST以证明正向仍可用，不能把这段测试流程复制成产品自动重发。请求未知结果、持久幂等、Git/DB原子性和同字段ABA仍未由v2解决。
- 新用例覆盖错误原生ID/把Issue ID当PR ID、双仓/分支/大小写、不完整选择，以及操作开始前同SHA的来源/目标切换；API选择值从真实GET生成，不拿本地常量冒充返回契约。元数据切换仍用虚构夹具模型更新，**不是并行公共retarget API验收**。旧隐藏PENDING/行在拒绝与新的明确提交后均逐字段不变；旧API非法载荷夹具补齐有效selection，避免必填校验掩盖原有严格JSON断言。

```powershell
git apply --check <本目录的绝对路径>/0010-isolated-review-selection-contract.patch
git apply <本目录的绝对路径>/0010-isolated-review-selection-contract.patch
go test -tags 'sqlite sqlite_unlock_notify' ./services/pull/ -run '^TestSubmitIsolatedReviewService'
go test -tags 'sqlite sqlite_unlock_notify' ./tests/integration/ -run '^TestAPIIsolatedPullReviewSelection$'
make generate-swagger
```

精确失败、生成契约、最终候选、回归和0001–0010顺序重放见[本批索引](../../../docs/evidence/r01-native-review-selection-20261118-artifacts.csv)及[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)。v2只绑定此次提交消费的选择，不永久锁定PR目标，不声称所有原生通道的并发原子性；仍须全新standalone/真实重启、门户默认关闭入口/真实OAuth及其余R01交付。原有生产审核NO_GO及业务计数不变，不push/合main/替换实例/部署/启用。
0010最终冻结：13包编译/12包执行（290顶层/633事件）、clean综合22组72事件及另进程手工检测1组1事件，fmt/生成Swagger及check/Linux lint 0 issues、独立构建和顺序重放通过，37制品逐SHA/bytes验证。旧九份索引、原exe/56门户源不变，hook别名已删、3003无监听；Windows清理警告5/2/2条保留。尚未启动standalone或验真实重启/OAuth，不能据此结项R01.2或开放旧NO_GO。
## 独立进程与重启验证

固定0010候选及clean源码就绪后，在外层仓库根执行：

```powershell
node scripts/verify-native-review-extension.mjs
```

验证器硬编码候选路径、SHA与源码revision，默认端口4683（可用`ISOLATED_REVIEW_PORT`选其它空闲高端口）；端口占用就拒绝，不停现有服务。每次只创建全新忽略目录、新SQLite/虚构私有库和非管理员账户/PAT，Actions关闭，不读取现有凭据。options/templates只读来自精确源码，前端manifest未构建，不算UI或门户OAuth验收。

最终相同源连续两次各6组通过：v2严格拒绝/隐藏草稿、公开同SHA目标切换、实际来源read撤销、同树新SHA不能借旧批准、实际保护push后DB失败的启动恢复及再次重启持久性。每次3个真实PID/2次重启，首次明确终止后撤掉新DB故障trigger，启动队列自动收尾且不再POST merge；双父/目标SHA准确，旧隐藏review及正文/行记录逐字段不变。最终所有子进程停止、端口无监听。

[54项索引](../../../docs/evidence/r01-native-standalone-20261118-artifacts.csv)保留原失败、当时验证器及最终原始回执；[唯一摘要](../../../docs/evidence/2026-11-17-r01.md)说明异步时间线计数与冲突检查等待条件的夹具修正，不改生产保护或自动重试请求。这里只验merge恢复，不泛化FF/auto/no-op、所有数据库/并发、Git/DB原子性或硬件崩溃。门户默认关闭接入与真实OAuth仍待，旧集合NO_GO不解除，不push/合main/部署/启用。

## 0011 可信线程模型基础层（2026-11-19）

`0011-versioned-review-thread-model.patch`对应本地原生`706bb97`，接在0001–0010之后；全部11份补丁已在独立Git index顺序重放并核对精确tree。本地候选迁移`v360`新增`review_thread`、review的`threaded`及comment的`thread_id/reply_to_id`，不回填或猜测旧评论归属。迁移仅在新虚构SQLite验证，不可对现有实例执行。

- 新线程只能随一次全新独立已提交审核创建；持久化原生PR/双仓分支选择、完整head/base/merge-base/blob、路径、old/new及起止行。同一锚点仍可有多个独立root，回复必须显式指定同线程parent；SQL先限定Issue/thread/review/type再加载parent，不读取无关或PENDING正文来判断归属。
- 回复/解决/重开使用原生事务中的expected revision条件UPDATE；失败回滚版本与所有行。解决状态覆盖本线程现有回复，新回复继承它，不影响同锚点其它线程。新模型不执行Git或授权判断，固定blob/范围真实性及当前双仓权限必须由后续服务验证，不能直接暴露模型函数。
- managed审核的旧无版本回复、正文编辑/删除、单评论解决及整review删除被拒绝；guard根据持久记录而非调用者对象字段判断，并在内容历史写入前拦截。版本化编辑/删除尚待实现。已有PR/仓库级删除路径清理新线程表，保留不相关线程；旧`invalidated`只是旧显示提示，不是新线程过期判定。

最终源码7包250顶层/547通过事件、0失败/跳过，新增12顶层/29事件，包括6轮双写者真实SQLite事务竞争、写入/解决故障整单回滚、迁移重放及旧草稿逐字段保全。fmt、Linux lint、独立clean源码编译/版本检查通过；旧12索引480制品、61门户源及两个既有二进制不变。[39项索引](../../../docs/evidence/r01-native-review-threads-20261118-artifacts.csv)保留全部中间失败和边界，[唯一摘要](../../../docs/evidence/2026-11-17-r01.md)为准。

**没有新线程服务/API、能力声明、门户/UI或suggestion应用；新候选只做编译/版本检查，未启动独立实例。** 不能把本模型测试当真实OAuth、原生UI、跨进程/所有数据库并发或完整R01.3验收。0010的v2接口语义保留，旧集合写仍NO_GO。下一批按[实施计划](../../../docs/plans/2026-11-18-native-review-threads.md)补固定Git范围、权限、版本化读写/过期及明确新契约，再完成suggestion精确lease/未知恢复与门户闭环。45目标、99/main74及不push/合main/部署/启用边界不变。

## 0012 原生版本化线程 API（2026-11-19）

`0012-versioned-review-thread-api.patch`接在0011后，对应本地原生`f771d894e9d30dca572246c8061177b4dd204593`；不增加迁移或依赖。0001–0012独立index重放与源码tree一致。完整证据见[本批索引](../../../docs/evidence/r01-native-thread-api-20261119-artifacts.csv)和[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)。

- 新契约`review-threads-v1`：`GET …/pulls/{index}/review-threads/capabilities`；集合GET/POST分别分页列举、独立创建已提交审核与1–100个显式线程根；单线程GET/POST分别读取固定锚点/版本绑定评论页、执行一次明确REPLY/EDIT/DELETE/RESOLVE/UNRESOLVE。禁止未知/重复JSON字段、尾随JSON、错误分页和未使用的非空动作字段，不自动读取或发布PENDING。不是幂等操作，提交后丢失或失败的响应必须按未知结果处理，不能自动重发。
- 服务从实际固定Git对象验证UTF-8文本blob、literal路径及old/new包含式起止范围；保存完整head/base/merge-base与blob，不使用blame结果移动锚点。当前来源分支、内部PR ref、目标分支或选择变化明确标记outdated，缺ref明确不可确认；不声称每次历史读取都重新证明旧blob可用。建议应用前仍须重验完整对象。
- 每次读写重新查有效actor、当前双仓Code/目标Pull权限；retarget后仍要求原始来源当前可读。历史读取允许关闭/归档，写入拒绝关闭/归档/锁定/被拉黑等不允许状态；事务末尾复核选择、状态、来源可见性和当前编辑/解决资格。编辑由本人或当前Pull写者执行；解决沿用原生权限。回复、编辑历史、正文/ContentVersion、删除正文和全部历史、线程revision在同一事务；删除保留ID、父子关系及锚点，禁止编辑恢复已删除正文。通知仅提交后发送。
- 旧API/Web的managed回复、编辑、删除、解决/重开、整review删除明确拒绝；同正文更新也不绕过，附件写在上传前拒绝。既有非managed语义及isolated-review-v2不变；原有343路径、228定义、150响应的Swagger 2契约逐项相同，新增内容同步生成Swagger/OpenAPI。

9包296顶层/678通过事件，匹配clean候选的原生hook/API回归23组76事件及另进程手工检测1组1事件全部通过，无测试失败/跳过。新增10顶层/40事件，含三轮双HTTP请求每版本恰一200/一409、真实私有来源retarget后撤权、晚到关闭/归档/停用/撤权/同SHA选择变化/编辑资格/拉黑回滚，以及通知前提交和注入DB故障。fmt、Linux lint、Swagger生成/校验/check、独立clean编译通过；Windows临时句柄与未构建原生前端manifest的告警保留。

候选仅供独立本地验证，不替换原exe或旧候选。**没有新standalone服务/真实重启、门户接入/OAuth、完整原生UI或suggestion应用验收**，不泛化所有数据库或跨进程竞争。R01.3仍IN_PROGRESS；后续按原计划实现结构化建议、精确head lease、持久意图/未知恢复和默认关闭门户完整链路。45目标仍6 VERIFIED/2 IN_PROGRESS/37 TODO、历史限定99/main74；无push、合main、部署、生产启用或A/C代签。

## 0013 原生结构化建议发布核心（2026-11-19）

`0013-native-review-suggestions.patch`接在0012后，对应本地原生`a0471b04707fee16960192b13238b6b2019775eb`，迁移361仅在独立虚构SQLite验证。显式new侧建议绑定固定head/blob/range及评论版本；持久意图/revision保留先提交，再以exact old-head lease和普通原生hook只推一次。结果不明保留PUBLISHING锁，恢复仅凭随机token/parent/tree/blob及固定来源分支可达证明写DB receipt，不重推、不补偿ref。pending拒绝其它线程写与相关删除，终态/解锁同事务。

[本批索引](../../../docs/evidence/r01-native-suggestions-core-20261119-artifacts.csv)与[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)保留原始失败和限制：最终12包10包通过、2包有5项旧Windows失败（旧`f771d89`复现相同事件），本批19相关顶层/79事件全通过；真实发布原语竞争和两新test进程恢复不是完整并行API或standalone服务器重启。fmt/Linux lint、未变Swagger及0001–0013精确tree重放/clean构建通过。**尚无suggestion REST/OpenAPI、门户/OAuth/UI或完整R01.3验收**；继续[Batch 3计划](../../../docs/plans/2026-11-19-native-suggestion-publication.md)，45目标和不push/合main/部署/启用边界不变。

匹配clean候选hook/API综合24组79事件、另进程手工检测1/1全通过；63制品冻结并逐指纹核验，旧14索引573制品/61门户源/原exe不变，hook别名已删、测试端口无监听。原始失败与Windows清理告警保留，不把测试数或局部核心当完整业务完成。

## 0014 原生建议 API/OpenAPI（2026-11-19）

`0014-native-review-suggestions-api.patch`接在0013后，对应本地原生`f9e88feea64c591ff5f563a2534bdf43a406caef`，无新迁移/依赖。`GET …/pulls/{index}/review-suggestions/capabilities`标识`review-suggestions-v1`；线程下`suggestions`集合GET/POST、单条GET/明确`apply` POST，以及`suggestion-intents/{intentid}` GET/明确`recover` POST，使用原生token与当前角色/来源权限。完整显式绑定、严格JSON、版本分页、无ownership token的公开receipt及503/UNKNOWN语义见[唯一摘要](../../../docs/evidence/2026-11-17-r01.md)。不能自动重试apply、补偿ref或按超时推断失败。

最终12包363顶层/860通过事件，10包通过、另2包相同5项旧Windows失败，0跳过；fmt/Linux lint/Swagger及0001–0014精确tree重放/clean构建通过。两份spec全部旧契约不变。[本批索引](../../../docs/evidence/r01-native-suggestions-api-20261119-artifacts.csv)保留真实路由404、夹具错误码修正及候选/回执。**仍无门户/OAuth、完整贡献链、standalone suggestion重启或UI验收**，R01.3不结项、业务计数不变，不push/合main/部署/启用。

匹配clean候选综合回归26组83事件、另进程手工检测1/1通过，42制品冻结；旧15索引636制品/61门户源/原exe和旧候选不变，hook别名已删、测试端口无监听，Windows清理警告保留。

## 0015 建议读取的末尾版本/可见性复核

`0015-review-suggestion-read-guards.patch`对应本地原生`e17be5c155869cec500ee7aea802f0e2682fdb33`，接在0014后；只改2个服务/测试文件，无新契约/schema。列表/建议/intent响应构造后复核当前有效actor、当前与原始来源可见性及thread revision，intent读取也用同一事务，不仅依赖数据库快照。当前源码3包100顶层/297事件、匹配clean候选API/hook 5组12事件、fmt/Linux lint/未变Swagger/build及0001–0015精确tree重放通过。

[20项索引](../../../docs/evidence/r01-native-suggestion-read-guards-20261119-artifacts.csv)与[唯一摘要](../../../docs/evidence/2026-11-17-r01.md)明确：没有SELECT中途注入或全数据库并发证明，广12包/26组仍绑定前一`f9e88fe`冻结，5项旧Windows失败未修复/排除。旧16索引678制品/61门户源/原exe与候选不变；R01.3、业务计数及不push/合main/部署/启用边界不变。继续门户/OAuth/完整链和standalone suggestion重启，不把读取护栏当整项目验收。

## 0016 历史上下文与默认关闭门户（2026-11-19）

`0016-review-thread-historical-context.patch`对应本地原生`cc923bbb55d63489c850cd31a930add2cbfd1a57`，接在0015后。真实OAuth发现普通PR GET的`CanEnablePulls`会拒绝归档仓库；新增受当前actor、base Code/PullRequests及source Code读权限检查的`GET …/review-threads/context`复用既有PR表示，不放宽旧路由、写权限或发布政策。两份spec只新增此GET，旧paths/components不变；0001–0016独立index精确tree重放通过。

门户独立`WEB_NATIVE_REVIEW_THREADS_ENABLED=false`，入口`/api/portal/v1/repos/:id/pulls/:number/review-threads`提供线程/建议/intent读写与能力发现。每个POST先用同路径`/preview`读取明确载荷，再提交`{input,expectedPreview,confirm:true,nonAtomic:true}`；完整类型见`shared/native-review-threads.ts`。严格UTF-8/嵌套字段/ID版本分页、当前及原始来源真实父链授权、公开DTO白名单、metadata-only审计与一次派发后UNKNOWN边界见[执行细化](../../../docs/plans/2026-11-19-native-review-portal.md)和[唯一摘要](../../../docs/evidence/2026-11-17-r01.md)。GET不恢复，不自动重推或补偿ref；关闭/归档后仍可明确只读证明式恢复。

本批源码/原始失败/匹配clean候选/真实OAuth与重启证据另见[独立索引](../../../docs/evidence/r01-native-review-portal-20261119-artifacts.csv)。尚不能据此签收整个R01.3或B全量目标；R01.4独立draft、R01.6可靠内容CAS和原计划剩余验收仍保留，无A前端修改、生产启用、workspace main推送/合并或部署。

## 0017 独立PR草稿状态基础（2026-11-19）

`0017-independent-pr-draft-state.patch`接在0016后，对应本地原生`3dccd333845de4cd1ac2010f233a178f2db2e102`；新增迁移362及持久bool/revision，内部条件转换与merge intent预留互斥，保留旧WIP限制，不用改标题模拟转换。原生普通创建/状态更新也会写`MergedUnix`，故绑定且保留所观察的时间；真实commit/base/actor意图不清理。转draft取消既有auto schedule与状态同事务回滚；并发新增schedule、公开服务/API及原子draft创建仍待。

0001–0017顺序重放得到精确源码tree；11新顶层/39事件、两类竞争各25轮、fmt/Linux lint/未变Swagger与独立clean编译通过。15相关包468顶层/1089通过事件，另6项Windows失败已在修改前源码复现（含新覆盖包的一项路径断言），无断言削弱或测试排除。完整失败、候选指纹及边界只认[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)和[新索引](../../../docs/evidence/r01-native-draft-state-20261119-artifacts.csv)。**仅基础阶段，不是完整R01.4、standalone/OAuth或UI签收**；R01.4为IN_PROGRESS，45目标7/2/36、历史限定100/main74不加数，不push/合main/部署/启用。

## 0020 原生标题/正文共同版本基础（2026-11-20）

`0020-issue-text-cas.patch`接在0019后，对应本地原生`534c1f1ecf0a34d960c8186389fa2a563e526b73`。0001–0020完整顺序重放与精确源码tree一致；没有迁移或依赖清单变更。Issue/PR API、共用网页标题/WIP/正文、附件附带正文写入及内部文本更新共同推进既有Issue版本；组合编辑、标题事件、正文历史和交叉引用同事务，旧证明/ABA拒绝，失败整笔回滚。原生网页与复选框共享版本时不升级未保存标题证明，评论版本不混用。

原生API保留省略版本时的请求快照兼容语义，**不把它当客户端读取至提交的防覆盖证明**；文本CAS也不是整请求元数据、外部附件、通知或权限/Git/DB的原子性。详细边界见[原生基础契约](../../../docs/backend-native-issue-content.md)。独立候选`28.2.0+r01-issue-text-cas`仅供后续本地验收，静态资源未嵌入exe，未替换任何旧binary或启动独立服务器。

验收与失败只认[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)和[本批索引](../../../docs/evidence/r01-native-issue-content-cas-20261120-artifacts.csv)。能力发现、门户严格证明/真实父链接入、真实OAuth与丢响应/重启、整个R01联验仍待；**R01.6未结项，原门户/stock Gitea的NO_GO不自动解除**。45目标仍8 VERIFIED/1 IN_PROGRESS/36 TODO，历史101/main74不加数；无push/合main/部署/生产启用或A前端改动。

## 0021 明确文本 CAS 能力与独立门户（2026-11-20）

`0021-issue-text-capabilities.patch`接在0020后，原生clean `fcef0eaf5bc6707f421cda873e148d3ec58a59dd`。认证仓库读取端点`/issue-text-capabilities`明确声明`issue-text-cas-v1`及共享文本事务/版本上界/旧客户端省略版本的请求快照限制，不能从stock同名版本字段推断支持，也不授予编辑权。0001–0021按序重放精确匹配新源码tree；独立候选不覆盖旧binary、静态资源不嵌入exe。

新门户独立`WEB_NATIVE_ISSUE_TEXT_ENABLED=false`，Issue与PR的`/native-content`只接受显式版本和完整确认，不回退旧接口；真实父链/当前授权与双分支绑定、一次派发后UNKNOWN、不自动归因的只读核对见[契约](../../../docs/backend-native-issue-text-portal.md)。本批验证与失败只认[R01唯一摘要](../../../docs/evidence/2026-11-17-r01.md)；旧内容接口/stock NO_GO保留，R01.6/整个R01终验不由本补丁自动签收，不新增业务计数或生产开关批准。


## 0022 原生模板语义投影（2026-11-21）

`0022-issue-template-projection.patch`接在0021后，对应本地clean原生`bdc1f40a1d09eea2b48adcbdaf1c809394083117`。两个认证Code读取的只读POST提供显式paths固定default head的原生解析投影，以及不发布的candidate parse；复用既有`template.Unmarshal`，保留plain Markdown/原生frontmatter fallback/description/自动ID语义。不改变旧REST目录、网页选择或写入权限，不添加schema/依赖。完整路径/SHA覆盖仍由后续门户source proof验证；不是完整catalog或门户管理已接入。

0001–0022独立index顺序重放精确匹配tree，旧Swagger paths/已有schema不变。五相邻Go包52顶层/142通过事件、类型/门户构建、fmt/Linux lint/Swagger validate及check通过；独立新binary不覆盖旧8个。全新隔离实例4组原四scope真实OAuth直接原生API通过，含29来源/18legacy、原生fallback/dry-run无写、实际head/默认分支变化拒绝及真实撤权404。该报告明确NATIVE_API_ONLY_NOT_PORTAL_CONSUMER，不据此签收R02.1；原6项Windows旧失败所在包未重跑。

错误历史、SHA索引及范围以[R02唯一摘要](../../../docs/evidence/2026-11-20-r02.md)和[接口边界](../../../docs/backend-native-template-projection.md)为准。继续门户统一语义消费/selection、legacy管理生命周期和最终原要求审计；9 VERIFIED/1 IN_PROGRESS/35 TODO、历史102/main74不变，无push/合main/部署/生产启用/A前端改动。


## 0023 精确 JSON 状态切换保全期限（2026-11-21）

`0023-milestone-state-preservation.patch`接在0022后，独立clean原生`cb4a884a058844260a8779357c825e78bb55f843`，0001–0023独立index顺序重放精确匹配tree。只对精确单键JSON `{state:"open"|"closed"}`选择已有仓库/编号受限的状态专列事务；重读原生结果，保留任意原期限、标题和描述，不提交旧快照字段。不新增API路径、JSON字段或schema，未修改旧通用编辑的日期归一化/显式清空语义。

认证GET里程碑以及成功精确state-only PATCH返回 `X-Gitea-Milestone-State-Only: preserve-v1`，门户必须先证明支持，否则422零派发；不从版本号推断、不回退stock。状态非法422，其他旧PATCH不宣称缺省字段全部保全。状态事务复用原生计数维护，非完整metadata CAS/原子授权。独立新binary不覆盖旧候选、不替换实例/部署/启生产开关。实现和最终验证范围见[元数据契约](../../../docs/backend-issue-metadata.md)与[R02唯一摘要](../../../docs/evidence/2026-11-20-r02.md)，不能以本补丁签收整个R02.1。

### 0024 repository label catalog (local candidate)

Parent cb4a884; clean final candidate cff8ee50b170c0775687e79c63147701cda50333 (separate from pre-lint a20889c).
Adds authenticated GET `/repos/{owner}/{repo}/labels/catalog`, gated by current repository Issue read permission. Only this repository's label definitions and, when the actual owner is an organization, that owner's shared definitions are returned. No arbitrary owner/global label ID input; stable ascending IDs, native pagination and X-Total-Count. The envelope proves repository/owner/type and each label's repository_id/organization_id; header `X-Gitea-Label-Catalog: repo-owner-v1`, no-store. Does not broaden old repository definition GET/PATCH/DELETE or organization management. This read contract permits existing external repository collaborators to see labels already usable in their Issues, without granting organization visibility/mutation. No database migration. Independent binary, never deployed over existing instances. Full R02.1 and organizational definition governance remain unaccepted.

### 0025 organization label initial archive (local candidate)

Parent cff8ee5; clean candidate f6989660534ca248d9411ab10c59090e2fab923c. Honors the existing `is_archived` creation field in the organization handler, matching repository creation; no followup PATCH, migration or new API path. Authenticated organization label listing advertises `X-Gitea-Organization-Label-Create: flags-v1`. Creation and persisted flag tests first failed on the parent; 0001–0025 replay to the precise candidate tree. Independent binary only, no existing instance/binary replacement. The portal owner-only contract, exact existing management profile and non-atomic/unknown boundaries are documented in [organization labels](../../../docs/backend-organization-labels.md). This is not full R02.1, UI or production acceptance.

### 0026 shared native dependency graph guard (local foundation)

Parent f698966; clean candidate b79c36d4d1e771dfd19bad3be18d56975444964d. Migration 363 adds only a singleton coordination table; edges remain authoritative in `issue_dependency`. Both model create/remove operations take the same database transaction write lock via `db.GetNextResourceIndex`, including the original two system comments. Creation rejects self/transitive cycles, reachable legacy cyclic components and incomplete traversal (10,000 nodes / 50,000 edges / 1,024 queries, batches of 200); legacy edges are not rewritten, and removal remains available for repair. All original REST/Web callers consume this model. Existing REST error mapping remains generic 500, not a new reliable conflict contract.

0001–0026 replay to the exact candidate tree. SQLite is the tested database, including independent processes sharing one new synthetic database; other database backends are not runtime-verified. This is not an authorization transaction, endpoint-state CAS, idempotency or a portal write capability proof. No new route, header, portal switch, shadow graph or frontend change. Old dependency write NO_GO remains until the reliable service/API, single/batch consumers and full R02.2 acceptance pass. Build only to a new isolated path; never apply this local migration to an existing instance. See the [R02.2 execution checklist](../../../docs/plans/2026-11-21-r02-issue-relations-closure.md) and [R02 summary](../../../docs/evidence/2026-11-20-r02.md).

### 0027 guarded native dependency context (local API only)

Parent b79c36d; clean candidate 8aa20ae3f6706210814cd15be744a163fbc0ee4c. Adds authenticated GET/POST `/repos/{owner}/{repo}/issues/{index}/dependencies/reliable`, proving `X-Gitea-Issue-Dependencies: guarded-v1`. Complete direct context includes stable native Issue/PR identities, current policies and an actor-bound content revision; more than 500 raw direct edges or any hidden/missing endpoint fails closed. POST acquires the common graph lock before reloading authorization and validating revision; the existing model write, two comments and exact post-read share one transaction. Nested locks increment coordination only once. Old REST/Web callers and error mapping remain unchanged.

0001–0027 replay to the precise candidate tree. SQLite runtime only, no migration beyond inherited0026 and no shadow graph. Content revision permits ABA and is not an authorization event version or idempotency proof. No automatic write replay/compensation. New isolated binary only; no existing instance replacement, portal write consumer, frontend change or full R02.2 acceptance. Old dependency write NO_GO remains. See the [native contract](../../../docs/backend-native-issue-dependencies.md) and [R02 summary](../../../docs/evidence/2026-11-20-r02.md).

### 0030 guarded native Project membership and lifecycle (local candidate)

Parent0029 c4d340b; clean candidate `96154a658a58df1012bde93191be952a9dc0d0f7`. Includes the shared Project transaction guard and migration365 (database version366), explicit native `unassigned` distinct from legacy default-column zero, old model entry-point coordination, exact full-column order and explicit column-deletion destination. New repository-only GET/POST `…/projects/{id}/membership/reliable` returns `project-membership-guarded-v1` and `X-Gitea-Project-Membership: guarded-v1`. Complete bounded actor-bound context, current authorization after lock, one native transaction and independent predicted/readback verification; no shadow membership graph, automatic retry or idempotency guarantee. Missing Project is current observation, not causal deletion evidence. See the [contract](../../../docs/backend-native-project-membership.md).

0001–0030 independently replay to exact tree `e20228764277219d73c62ba97abc42db39336b10`. New clean binary at a separate path; never apply this migration to existing instances or replace old binaries. Twelve related Go packages:432 top-level passes/1033 pass events, four retained repository Windows failures, zero test skips (Swagger package has no tests). fmt/Linux lint/Swagger/OpenAPI and20 transaction race rounds pass; all361 old paths/schemas preserved. Final real four-scope OAuth10 groups strictly decode all50 successful contexts, including the concurrent winner and actual native restart; old membership7/planning8 OAuth groups pass. SQLite only, not authorization atomicity or an ABA version. Portal decoder is not a portal writer: single/batch membership, durable UNKNOWN, full Project/contribution regression and complete R02.3 acceptance remain pending. Old rank/unassigned NO_GO remains; no push/merge/deployment/production enablement/A UI. Evidence is an unfrozen local checkpoint; exact scope and failure history live in the [R02 summary](../../../docs/evidence/2026-11-20-r02.md).

### 0031 current Projects-unit write proof (local candidate)

Parent0030 `96154a6`; separate clean candidate `61775e3f88950c0f0a667b0c13e47c9f91981a51`. Adds `projects_write` from current Projects-unit permission to the actor-bound context revision and success-only `X-Gitea-Project-Membership-Access: unit-v1` to GET/POST. Code push is not Projects write; no extra Code/Issue write requirement, scope expansion, migration or shadow state. Archived/closed/missing policy remains separate. Current portal decoder requires both capability proofs and rejects old0030 rather than falling back.

0001–0031 independently replay to tree `2bdb4ccff1176fa13deaae95718aebf234236ef8`; new isolated clean binary only. Twelve related Go packages:433 top-level passes/1036 pass events, four retained Windows failures, no test skips; fmt/changed-three-package Linux lint/Swagger/OpenAPI pass. Portal decoder/current-auth session21 tests,3536 services/type/build pass. Final original-four-scope native OAuth10 groups decode50/50 successes; four additional real custom-team/unit-only revocation/preservation groups pass without Code/Issue write. Owner-only organization fixture management uses an existing management profile, never a product grant. No portal HTTP writer, single/batch dispatch or durable UNKNOWN yet; old NO_GO and full R02.3 pending. Local-only, no push/merge/deployment/production/A UI; evidence is an unfrozen checkpoint in the [R02 summary](../../../docs/evidence/2026-11-20-r02.md).

### 0032 Project status response compatibility

Parent0031 `61775e3`; separate clean candidate `651fe3e758b8bba85700e68208fb88caa879e30c`. Old management regression exposed that lock-time status reload updated the database but not the caller's Project object: a real close/reopen returned the old state. After a successful locked change, copy back only `IsClosed` and `ClosedDateUnix`; keep metadata intact. A service-level regression first fails on the parent, then verifies close/reopen response and persisted metadata/status/date agree. No route, schema, authorization-policy or migration change; both API specs remain byte-identical to0031.

0001–0032 independently replay to exact tree `7cc4d12b9223db5f130c8d9cbc56809c1807319d`; new isolated binary SHA256 `f37b71846b73cd0b34ad06378471796a84186360d251723fbf4e7c1434a3b4f6`, never overwrites older candidates or instances. Current validation and failure history are in the [R02 summary](../../../docs/evidence/2026-11-20-r02.md); the independently disabled [portal contract](../../../docs/backend-project-membership-reliable.md) consumes this candidate. SQLite-only runtime validation, no push/merge/deployment/production enablement or A UI.

## 0033 Transactional Project event foundation (2026-11-23)

`0033-native-project-event-foundation.patch` follows0032, native commit `c1664ebda416d92b0912b43547354c8294ea1317`. Migration366 adds the internal append-only application journal and transactional sequence. Actual Project membership/position/order/removal and Project lifecycle changes write before/after facts in their existing transaction, including legacy column migration, owner-transfer removal and Issue/repository deletion cascades. Event failures roll back the native operation; no-op calls do not add events and reattachment remains a new occurrence. Description digests avoid imposing a new full-description size limit.

0001–0033 independently replay to exact tree `0decd15cc1cb674a94f35eef52181b14f94a40df`. The independent clean binary SHA256 is `bbd6d11ce704749d8601ad08bd316f43166a1698f0d00f60b609d096a77f7b4e`; no prior source/binary/instance is replaced. All three actual tracked Swagger input/generated specs are byte-identical to0032.

This is **not** the complete event protocol: Issue/PR state, assignee and estimate writers, coverage epochs/gaps, authorized HTTP consumption, automation and burndown remain pending. Internal process-restart tests are not real OAuth/worker acceptance; attached Issue metadata is an observation, not a complete globally serialized state history. See [scope and writer inventory](../../../docs/backend-project-events.md) and the [R02 summary](../../../docs/evidence/2026-11-20-r02.md). SQLite-only runtime tests, not deployment approval or completedR02.4/B.

## 0034 Transactional Issue/PR facts (2026-11-23)

`0034-native-project-issue-events.patch` follows0033, separate clean native commit `2dcc31ca0828beb3515a01af2a6a260a4447cb09`. Actual Issue/PR closure/reopening/final merge, native estimates, assignee toggles and permission/user cleanup, creation/import and deletion cascades append facts in their original transaction. The common Project database lock orders these writers; nested same-Issue updates record only the final state. Stale assignee caches cannot decide database changes. A failed event sink rolls back the operation, comments/counters and sequence; no-op writes add no event. Imported closed/merged state is an initial observation, not fabricated historical transitions; legacy partial PR imports explicitly remain unknown until a PR row exists.

0001–0034 independently replay to exact tree `4affabbbc15cdf2bfbef5a513c83a49ff352e1bd`. No new migration, route, scope or production flag; all three tracked API specs remain byte-identical. The independent binary is built at a new ignored path with clean VCS metadata, never replacing prior candidates or running instances. Six retained Windows failures and one inherited external-network skip mean native tests are **not all green**; the two migration-path failures added to this test scope also reproduce on an independent0033 baseline. See [current scope, validation and remaining work](../../../docs/backend-project-events.md).

Coverage epoch/baseline/gaps, remaining column interpretation changes, current-authorized feed/deletion access, automatic rule execution/recovery and real-event burndown are still pending. No real OAuth/worker run, deployment, push/merge or A UI changes; not R02.4/B acceptance.

## 0035 Column facts and internal coverage baseline (2026-11-23)

`0035-native-project-event-coverage.patch` follows0034, separate clean commit `70ef63005a85120e2c710b36cdeb86d987c5d595`. Column creation, editing/default/reordering and deletion, including templates, fallback and Project/repository cascades, now journal actual changes in the common transaction. Nested mutations record final facts only; a failed event rolls back the whole operation.

Schema-only migration367 (database version368) adds an immutable coverage header and ordered baseline rows without inventing history. The internal installation primitive captures all bounded native Project/Column/Membership/Issue facts under the existing Project lock and anchors the current journal head. Metadata plus rows are SHA256-bound; existing epochs are retained, corruption/gaps fail closed, and capacity overflow rejects the entire capture. No startup/HTTP wiring, user-authorized feed or portal SQL history is provided. Never expose the global baseline/journal as a user feed.

0001–0035 replay to exact tree `66b65a22b1fdbb2d811d4dac9a51926ea2bfe533`. New isolated binary only, clean VCS metadata; dependencies and all three API specs remain byte-identical. Twenty-one new top-level tests, two concurrency cases repeated20 times each, and three independent coverage test processes pass. Seventeen related packages retain six Windows failures and one inherited network skip; native tests are not all green. Portal3614/type/build and scoped Linux lint pass. SQLite runtime only, no real OAuth/worker acceptance, push/merge/deployment/instance replacement/A UI. Coverage installation/authorized consumption, automation/recovery and burndown remain incomplete; see the [current contract](../../../docs/backend-project-events.md) and [R02 summary](../../../docs/evidence/2026-11-20-r02.md).

## 0036 Explicit installation and currently authorized event feed (2026-11-23)

`0036-native-project-event-feed.patch` follows0035, separate clean commit `8a103ab55067132f3b568672dcba87b2477a3b3c`. Operator-only `admin project-events start --confirm` explicitly starts coverage, preserves an existing valid epoch and never resets corruption or migrates implicitly. Ordinary startup and GET never install coverage. Authenticated GET `/repos/{owner}/{repo}/projects/events/reliable` uses the existing Issue category and original OAuth scopes. Every call checks current active actor/repository/owner and Projects plus Issue/PR read permissions, with a fresh final authorization check. Only repository Projects with provable baseline/creation origin are projected, including authorized deletion facts; unknown identities fail closed.

AES-GCM randomized opaque cursors bind actor/repository/epoch; domain-separated HMAC keys hide global journal positions. A page scans at most100 raw rows, so filtered empty pages still require continuation until caught_up. SECRET_KEY rotation invalidates cursors and changes stable keys: no automatic reset/replay or exactly-once promise. Authorization final-window/ABA and unaccepted production capacity remain. No new migration or frontend changes.

0001–0036 replay to exact tree `2eea06cbbb5d24042717cd7060522f9dd1457858`; new clean isolated binary only. Thirteen new top-level tests pass; eighteen packages retain six Windows failures and one inherited network skip. Portal3614/final type/build, fmt/scoped Linux lint and generated API checks pass; all362 old paths/schemas remain exact. Six original-four-scope real OAuth groups decode10/10 successes, covering actual native changes, privacy, revocation/restoration and native restart continuation. This is nativefeed acceptance only, not a portal consumer/worker, automation, SQL history or burndown. Local-only; no push/merge/deployment/instance replacement/A UI. See [contract](../../../docs/backend-project-events.md) and [current summary](../../../docs/evidence/2026-11-20-r02.md).

## 0037 Conditional empty-set Project member assignee (2026-11-23)

`0037-native-project-assignee-conditional.patch` follows0036, separate clean commit `a8bf87ad67498fe2950969b0a0cbb335796582c1`. POST `/repos/{owner}/{repo}/projects/{id}/assignee/reliable` checks current actor, Projects and selected Issue/Pull write permission, full actor-bound member revision, stable member/Issue/user IDs, exact login and native assignability under the common native transaction lock. It only adds to an empty assignee set; existing manual assignments are preserved. Assignment, comment and fact journal share the transaction. Notifications follow its owned commit; nested outer transactions are refused. This is not a retry/idempotency or authorization-atomic API, and notification delivery is not durable exactly once.

0001–0037 replay to exact tree `c548c6231491d9f4b80ac64a81e814b9ff0636b3`; new clean binary SHA256 `335001209abd2e674a1bb6fb8d9620b9ae7b37728ea704de45ce67cabbbb920a`, 222665615 bytes, no old binary or running instance replaced. Eleven new top-level tests pass; two concurrency cases repeat20 times each. Eighteen related packages with final affected-package reruns retain the same six Windows failures and one inherited network skip, not native-all-green. Existing363 routes and all old schemas remain exact; only one route and two schemas added. Six real original-four-scope nonadmin OAuth conditional-write groups and the original six nativefeed groups pass, including actual permission/target revocation, ordinary manual API competition and native restart.

This is a conditional native primitive, not the automatic assignee worker, durable dispatch/recovery, general automation, field history or burndown. Local-only, SQLite runtime validation, no deployment/push/merge/production enablement/A UI. See [contract and limitations](../../../docs/backend-project-assignee-conditional.md) and [current summary](../../../docs/evidence/2026-11-20-r02.md).

## 0044 PAT late-usage conditional update (2026-11-25)

`0044-native-pat-late-usage-cas.patch` follows0043, clean native `28b866fc26e74af0fae0a7de38b49a113e1bef0a`. Existing full-row token update now also matches owner UID and current token hash, so a late authentication usage snapshot cannot restore a regenerated credential. Normal update contract is retained; deletion is not upserted. Zero matching rows is not a new authorization proof or cancellation of already-authorized I/O. Three model tests cover regeneration/deletion late updates and owner matching; a deterministic SQLite behavior RED is retained, not advertised as a network-barrier race.

All44 patches replay to tree `a51b21a204e94ab231af38898ce51f097fe1cf57`; new clean binary SHA256 `43b808f4f34484d2f73feb42421c3bba115cd9f86f40f3bd8a4eb9ad69f041ad`. Eight full affected packages134 top-level/332 passing events, scoped Linux lint/fmt/build pass. Real minimal PAT scope, REST/Git HTTP reads and pushes, regeneration/revocation and native restart pass; unrelated PAT/native/OAuth identities survive. Old frozen43-patch candidate remains untouched. See [evidence and preserved failures](../../../docs/evidence/2026-11-25-r04-pat-runtime.md). A9 and adjacent chains require final-candidate rerun; not full R04.1, production or deployment acceptance.

## 0045 One-use recovery codes and TOTP-state preservation (2026-11-25)

`0045-native-recovery-code-consumption.patch` follows0044, clean native `37a5bab8d2fbc6970cc3c1408b93e1da902ba449`. Login and password reset atomically consume current owner/secret/hash-bound recovery material before continuing; duplicate readers cannot both succeed. Recovery regeneration writes only its own columns, preserving consumed TOTP state; current owner/secret guards reject stale credentials. Deterministic SQLite REDs are retained. Consumption is not atomic with downstream password validation/session completion; failure does not refund a code. No schema/dependency/scope expansion.

All45 patches replay to tree `8e8ff53560411b0a840144137c6c7409b0202173`; independent clean binary SHA256 `d089bcb63722d3c6af7afd41b062882d72aee41f72b6e5742e921aaeca5eec76`. Nine full affected packages153 top-level/370 passing events, final fmt/scoped Linux lint/build pass. Fresh ordinary-user native HTTP enrollment/TOTP/recovery/regeneration/disable and real restart pass; two OAuth portals stay valid. Password reset caller uses a route fixture, not real mail; concurrency proof is model interleaving, not network-barrier testing. See [evidence and limitations](../../../docs/evidence/2026-11-25-r04-totp-runtime.md). A2/A9/adjacent chains require final-candidate reruns; not full R04.1 or production acceptance.

## 0046 Stop GPG verification on unavailable owner key (2026-11-26)

`0046-native-gpg-verification-owner.patch` follows0045, clean native `61e5f31cfbb60958297bc0d7c5305d97a3e23c29`. Real foreign-key verification returned500 and continued into an unscoped lookup, appending key metadata; removed-key behavior tests also reproduced a panic. The handler now returns404 for unavailable owner keys, returns after all verification errors, constrains the response lookup to the current owner and handles an empty result. No schema, dependency, route or OAuth scope expansion; no new cross-request verification/deletion atomicity promise.

All46 patches replay to tree `e00885ab35eaa868853def05b36ceef7656cc32e`; independently built clean binary SHA256 `63e5666e05502342a8be36c0d812c16458004b8c14d988b3a61db44831633678`. New complete handler tests, fmt and scoped Linux lint pass. Complete related packages retain the Windows OpenSSH private-key ACL failures reproduced on the unchanged parent; not native-all-green. Real final-candidate ordinary-user OAuth/profile/SSH/GPG lifecycles and native/double-portal restart pass. Old source/binary/static remain frozen. See [A1 evidence and preserved failures](../../../docs/evidence/2026-11-26-r04-account-current.md). Final A2/A3/A4/A9/adjacent and full A10–A12 gates remain; not full R04.1/main integration/production acceptance.

## 0047 Preserve newer session data on late read-only DB release (2026-11-26)

`0047-native-db-readonly-release.patch` follows0046, clean native `ec26962358c0472fc31d22f5d5e5bbb82974d6e4`. A real WebAuthn registration500 led to effective deterministic SQLite REDs: a late unchanged DB session snapshot overwrote a newer registration challenge. DBStore now tracks Set/existing-key Delete/Flush, locks Release and renews expiry without writing stale data when unchanged. Successful saves clear dirty; destroyed sessions are not upserted. Five tests cover challenge preservation/consumption, repeated release, mutation, expiry, destroy and the unchanged empty-map contract. No schema, dependency, route or scope expansion; file/Redis unchanged. This does not merge two actual writers, persist an empty Flush, prove every DB driver or make provider/directory operations atomic.

All47 patches replay to tree `235ad87913864fafd7b8d7a485494d4f19e0036c`; new independent clean binary SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`. Ten full affected packages160 top-level/383 passing events, fmt/scoped Linux lint,4474 standard portal tests/type/build and26 related browser tests pass. The eleven-package run retains the known Windows OpenSSH ACL failures. New-database real native JS WebAuthn, zero-counter replay rejection, native restart/deletion, background requests and double-portal controls pass; original500/idle and observer errors remain. Old sources/binaries/static are frozen. See [evidence and limitations](../../../docs/evidence/2026-11-26-r04-readonly-release.md). Final A1/A2/A3/A9/adjacent and A8/A10–A12 remain; not full R04.1/main integration/production acceptance.

## 0048 Serialize current last-owner removal checks (2026-11-26)

`0048-native-last-owner-guard.patch` follows0047, clean native `03f14c217378bb96b72a8d5189941a6729ff89c9`. The existing membership-removal transaction locks the actual team row using a no-value-change UPDATE, then reads current team/member/owner rows; fewer than two actual owners refuses removal. Cached caller counts cannot authorize deleting the last owner, and normal team decrements use the current stored count. No schema, dependency, route or scope changes; no automatic retries. MySQL/PostgreSQL current-read syntax follows existing patterns but only SQLite was runtime validated. This is not global authorization atomicity or a new portal self-exit feature.

## 0049 Cloud Issue draft creation (2026-12-01)

Apply [0049](0049-native-cloud-issue-draft.patch) after 0048. Under `/repos/{owner}/{repo}/pulls/cloud-drafts`, GET advertises `whuhub-issue-cloud-draft-v1` only to an explicitly configured private-repository publisher. `POST /{task}` accepts a fixed Issue identity/revision, human delegator, repository identity, exact base and bounded text changes. Git hooks and a create-only ref lease are retained. Native draft creation rechecks the delegator, Issue and refs in the draft transaction. `GET /{task}?base=...` only locates an existing draft by the task branch and publisher. No new schema or production configuration; see [Cloud Agent operations](../../../docs/backend-cloud-agent.md) for opt-in and readback requirements.

Isolated Git/SQLite tests cover creation, native draft blocking, a matching receipt, no target-branch write or replay, permission refusal and rollback on late Issue drift. Git and the draft transaction are not atomic: a rejected draft may leave the new task branch.

All48 patches replay to exact tree `78932f454c5f60aaf26e97d177f4d81b2d36fd73`; clean binary SHA256 `99802ffc4f609cde3e8493857c2aaab437a57fdc6b4f012a7586c2fabd1541d5`. Three effective REDs retained; five organization packages81 top-level/149 pass events, eighteen related complete packages272/612 pass events with private protected TEMP, final fmt/scoped Linux lint/build,4474 portal/type/build and26 related browser tests pass. Fresh ordinary native Web/Git, two actual concurrent owner-exit cases and native restart pass. Original-four-scope real OAuth adjacent authorization and portal-session assertions finish; duplicate cleanup receipt causes original verifier exit1, explicitly preserved with an independent read-only closure exit0 and no successful mutation replay. Historical47 source/binary/static remain untouched. See [evidence and limitations](../../../docs/evidence/2026-11-26-r04-last-owner-guard.md). R04.2 stays IN_PROGRESS; not full governance/account re-acceptance, main integration or production deployment.
