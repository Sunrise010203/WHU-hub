# B 候选整合与可移交版本计划

> 使用 writing-plans / executing-plans，在现有独立工作区顺序执行。用户确认图片中的B职责与顺序；不委派，不提交/推送/部署，不改真实配置或业务库。

**Goal:** 首先交付A能够解压接入、核对完整差异和能力边界的固定候选包，而不是仅本机路径/裸SHA；随后继续性能问题、真实业务闭环和剩余B业务。

**Architecture:** 保留Gitea为权威；只整合已实现的受限后端及安全修复。完整源码快照与相对已核对main的二进制差异同时提供，使用独立临时Git index生成tree而不提交或改变实际暂存区。只有版控源码/文档、明确选取的无凭据报告进入包，不打包.env、运行数据库、node_modules、dist、原生配置和旧服务数据。仅路径交接不可移交；直接创建PR需另行授权，暂不采用。

**Tech Stack:** Git临时index/tree/archive、Node22、TypeScript、Fastify、Gitea28.2、SQLite、Playwright。

## 本批三个任务

### Task 1：候选清点及CODEOWNERS收尾

Files: `docs/backend-codeowner-protection.md`、`docs/evidence/2026-11-11-codeowner-protection.md`、`docs/plans/2026-11-10-advanced-protection.md`。

1. `git fetch origin main`，记录HEAD/origin/main/远端main；差异存在时先列冲突，不用reset/checkout覆盖脏文件。2026-11-11开批三者均5ca8638，无上游差异。
2. 核对CODEOWNERS源码、19测试、既有原生/OAuth报告。只交付单一精确保守规则下的CODEOWNERS flag PATCH，签名策略正例未证实仍NO_GO，不扩产品写入。
3. 空闲4810/4811上全新虚构Gitea执行 `--codeowner-protection-portal`；真正OAuth6组与原生决策分列，失败不能用重试合并掩盖。更新契约、限制及后端完成子集，不标全F07完成。

### Task 2：可移交包和接口入口文档

Files: `docs/b-candidate-handoff-20261111.md`、相关前端交接及全B台账；本地 `.runtime/b-candidate-20261111-*` 产物。

1. 将账户、版本/组织转移、Fork关系预览、个人审核人、已提交行评论、CODEOWNERS、Pages资格修复汇为一份能力/接口/开关/错误和未知结果导航。明确已有UI/新UI缺口，不能把预览当同步、平面评论当线程、CODEOWNERS当全部高级保护。
2. 独立临时index read-tree基线，仅纳入本候选已核对变更；输出完整源码zip、基线patch、manifest（路径/字节/SHA256、基线与tree标识，不自称已提交SHA）。实际index和HEAD保持不变。
3. 附件只纳入逐个选定的无凭据验证报告。源码快照拒绝运行目录/凭据/数据库/node_modules；不把.env示例误当真实.env。输出一个可直接转交的外层zip，内部README从解压/安装/测试到授权配置，不要求接收者访问作者磁盘。

### Task 3：从包验证及交接

1. 将差异在新导出的基线目录 `git apply --check` 后应用；逐文件对比完整候选快照，确保新增文件没有遗漏。不得在原checkout应用差异。
2. 候选快照新目录安装锁定依赖（或明确同机依赖映射仅属作者检查）；运行服务测试/构建。主浏览器和课程/Pages串行，不能并发改共享dist。保存最终JSON/截图到runtime，恢复工作区历史证据。
3. 文件摘要和压缩包内容再次检查，确认无真实凭据、DB或Git元数据，记录测试环境与可复现命令。检查旧服务状态但不重置；不得把作者验收当C签收或全部业务完成。

## 后续（本批不提前标完成）

- 工作台聚合/权限重复读取：12/20项目与50/200ms上游延迟请求数/p50/p95；优化保留开始/结束和途中撤权，错误不显示假0。
- 固定SHA目录遍历/分支重复读取及通知覆盖契约：保留授权、截断和失权数据边界，A后续按契约接入。
- 新固定版本中真正双角色登录→上传→Auto PR→审核合并→通知→下一轮/恢复，含冲突/撤权/结果未知；不以零散API探针代替页面闭环。
- 实际Fork同步、审核草稿隔离、Release扩展、可靠通知投递及原全量B职责仍由B继续。学校统一登录除外，C真实运行/生产安全验收另列。

## 执行状态

- [x] Task 1：CODEOWNERS契约及全新原生3组/OAuth6组完成，签名写入仍NO_GO；证据 `1794382693742`。
- [x] Task 2：能力导航、593文件完整源码/基线patch/manifest/13原生报告及实际回执，打包为可转交 `B-candidate-20261111.zip`。基线main与候选HEAD一致，临时index不改真实index/HEAD。
- [x] Task 3：完整差异在新main导出目录实际应用后593文件完全一致；解压独立安装依赖、服务695/构建通过；主浏览器200（3.5m）后课程7（15.4s）串行通过。最终zip再解压校验28项及593源码摘要通过；历史证据保留、监听关闭。

本轮首批交付回执 `docs/evidence/2026-11-11-b-candidate-handoff.md`。既有依赖3项moderate审计告警随包明列，未强制升级；包供A集成评审，不是生产批准。冻结源码内计划为冻结时状态，随包外层acceptance记录后续实际验收，不回写其源码内容标识。后续性能/真实联合业务闭环/剩余B任务仍未完成。
