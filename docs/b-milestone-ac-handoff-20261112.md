# B 阶段性交付：供 A / C 集成参考（2026-11-12）

用户明确要求先形成阶段性成果，再push并合并main供A/C参考。本次集中交付截至`78cbc9c`的已提交B增量；合并前远端main基线`9e072fa1ce3b4c2e3d9990fe955227f5294c4d6b`，为该成果祖先，无分叉。阶段分支`codex/b-milestone-20261112`，采用PR合并留痕，不改写main历史。

**这是可供集成的后端阶段成果，不是B全量完成、A/C非作者签收或生产启用。** 按原口径累计36个后端能力/修复子项，包含以前已入main的子项，不是本PR新增36项、36个完整工作包或进度百分比。学校统一登录及学校生命周期继续排除。

旧文档的“仅本地提交/未推送/不合main”保留其批次当时事实；本次明确授权允许集中发布，不追溯改写旧回执。真实.env、业务库、旧服务及A/C工作区不动，不部署、不自动开启新功能、不向其它聊天发送任务。

## A：接口与体验接入导航

路径根为`/api/portal/v1`，字段/权限/错误以链接契约和`shared/*.ts`为准。绝大多数新能力为API-only，不能把既有页面回归当成新管理控件验收。

| 阶段成果 | 契约 / 接入重点 |
|---|---|
| 工作台、固定SHA上传清单、SQLite查询 | [工作台聚合](backend-workspace-aggregation.md)、[固定树](backend-fixed-tree-snapshot.md)、[SQL实测](backend-sql-query-audit.md)；减少重复查询但保留最终授权，不截断后假称完整 |
| 通知窗口覆盖 | [显式coverage=window](backend-notification-coverage.md)；旧调用保持整页语义，新调用按原生窗口覆盖展示，不伪称全收件箱完整或可靠投递 |
| 标签、里程碑、讨论内容 | [标签生命周期](backend-label-lifecycle.md)、[里程碑与内容](backend-issue-milestone-lifecycle.md)；删除会解除绑定，非CAS，确认页须展示真实副作用；新编辑控件未交付 |
| Issue关联及管理员治理 | [依赖/阻塞读取、锁定和置顶](backend-issue-governance.md)；关系是只读，不是DAG写入；治理需admin，不将write误作管理员 |
| 审核草稿安全收口 | [安全限制](backend-review-draft-safety.md)；真实模式禁止会复用隐藏PENDING的审核提交，页面明确解释，不恢复危险表单或用普通评论冒充批准 |
| Release编辑/删除 | [管理契约](backend-release-management.md)；非CAS、显式确认，删除附件副作用必须展示；不是附件上传/下载或安全发布隔离完成 |
| Star/关注、本人关系列表 | [基础读写](backend-social-foundation.md)、[本人following/followers窗口](backend-social-lists.md)；隐私过滤/窗口语义，不展示原生total或推断完整关系图 |
| Wiki生命周期及历史 | [列表/正文/创建编辑删除](backend-wiki.md)、[当前页有界提交历史](backend-wiki-history.md)；限定名称/当前页，不是历史正文/恢复或独立Discussions |
| 跨仓普通Issue搜索、Issue模板读取 | [搜索](backend-issue-search.md)、[模板](backend-issue-templates.md)；搜索不含PR/代码/评论，模板表单仅摘要，不支持填写/应用/管理 |
| Projects读与管理闭环 | [目录/看板](backend-projects-read.md)、[Project创建编辑关闭重开](backend-projects-management.md)、[列创建/标题颜色](backend-project-columns.md)、[卡片绑定/跨列移动](backend-project-card-placement.md)；普通Issue/PR使用仓库number，不使用PR数据库ID。尚无新看板管理UI，无解绑/排序/批量/跨仓 |

统一约束：新写入按契约提交当前revision和显式确认，不能自动拼出确认意图；409刷新后由用户重新核对。写后未知503时停止，不自动重放、删除或反向补偿；新revision不证明前次未执行。换身份/退出/撤权清理私有缓存，标题/正文按安全文本或受控Markdown呈现，不执行远端内容。

## C：运行、启用与复核

- 先保存自己的本地改动，再fetch并在集成分支合入最新main；不要覆盖A/C工作目录或整份替换真实.env。使用提交的package-lock安装，不复制作者电脑的node_modules junction、.runtime、夹具数据库或凭据。
- 所有本次新增功能开关在`.env.example`仍默认false。Projects write/columns/card placement分别依赖read；Wiki write/history分别依赖Wiki read；社交write/lists分别依赖社交基础；其它依赖按契约，缺依赖应启动失败，不靠全开规避检查。
- 本次无新增OAuth scope；通知沿其既有受支持授权profile，其它新切片保持原精确四scope。当前单元/归档/仓库权限和actor/token/grant/本地会话均需复核，不能只看原生写状态码。
- 非原子写入无原生CAS，双观察/回读不能消除最后预检后的并发覆盖。不得将revision当原生锁、持久幂等凭证或跨重启操作回执。持久化生命周期操作与其它非原子接口的恢复语义不能互换。
- **Projects完整看板核验请求放大较高**：卡片管理最坏454固定JSON GET，放置1362加1原生POST，另有身份/仓库复核。没有整体deadline/取消/全局并发或速率预算；C须独立评估拟启用环境。作者测试不证明生产容量/SLA，默认保持关闭。
- 静态依赖链已修复，详见[依赖记录](backend-dependency-security.md)。当日audit零项不保证系统无其它安全风险；测试平台Windows / Node26，未声明全平台兼容。
- 生产配置、备份恢复、真实外部资源、非作者安全/运行签收单列；合并代码不代表允许启用付费模型、Runner、执行项目代码或改变生产资源。

## 未完成及禁止误读

[当前F01–F27矩阵](backend-b-current-status.md)与[全量计划](plans/2026-11-10-b-full-completion.md)保留B剩余职责；[集中A/C清单](backend-ac-handoff.md)是待签收，不代替签收。实际Fork同步、安全审核提交、Blame完整产品接入、Actions/Packages/云开发、完整Projects/通知/搜索等仍缺。

[Blame](backend-blame-worker.md)只有凭据隔离worker组件及单测，真实隔离运行门禁未通过，原生路径仍NO_GO。随源码保留组件/探测与失败证据，但没有可启用的门户Blame功能；不能把新增worker文件或通过单测计成功能完成，不下载或启动资源绕过门禁。

## 验证与证据

最新冻结源码全服务952/952、构建/类型、主浏览器206/206及随后课程/Pages7/7通过，详见[卡片批次最终回执](evidence/2026-11-12-project-card-placement.md)。该批原生4组及真实OAuth4组只验证对应切片，不当作本次对全部历史原生/OAuth重新验收。

本次另从`git archive 78cbc9c`导出到全新忽略目录，以lock进行独立`npm ci --ignore-scripts`及完整回归；最终结果和日志见[阶段发布验证](evidence/2026-11-12-b-milestone-main.md)。不依赖原工作区真实.env、数据库或共享node_modules，不覆盖既有证据。各切片历史原生/OAuth及失败记录随Git保留。
