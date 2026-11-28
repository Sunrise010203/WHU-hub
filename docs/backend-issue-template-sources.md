# Issue 模板源文件快照（管理前置，未完成 CRUD）

> R02.1当前开发已将来源范围扩展为八目录及18个legacy单文件，新增`legacyCandidates`并明确scope；这仍是原文证明，不是完整模板选择/管理/表单语义签收。历史计数和下方历史回执不据此加数，当前阶段见[R02摘要](evidence/2026-11-20-r02.md)。

> 后续状态：已新增[有限模板/配置生命周期管理](backend-issue-template-management.md)，具有独立开关与 Git 默认 ref lease 发布；本文件的“仍93/未完成CRUD”是源快照批次的历史时点，不把前置本身追加计数。完整范围及最新验收以该管理契约和当前台账为准。


## 状态与范围

本批补齐管理所需的来源证明，不把普通文件编辑或只读接口冒充模板管理，完成子项仍为 **93**。学校 SSO 排除；本地提交，未 push/main/部署、未改真实配置/数据库、未启用生产。

原生 `issue_templates` 会聚合 8 个候选目录，但不返回 legacy 单文件、损坏 YAML、未知格式、嵌套源文件。原生有效配置也可能丢弃源字段或在损坏首选文件时返回默认值。管理不能只凭这两个有效投影判定完整源集合。

## API

- 独立严格布尔 `WEB_ISSUE_TEMPLATE_SOURCES_ENABLED=false`，依赖 `WEB_ISSUE_TEMPLATES_ENABLED=true`。
- `GET/HEAD /api/portal/v1/repos/:id/issue-template-sources`；无 query/body，no-store/private；Demo 不模拟。
- 返回默认分支、固定 commit/tree SHA、完整有界 `files[{path,sha,size,source,nativeListed}]`、存在的有序 `configCandidates/legacyCandidates`、身份绑定 revision、`scope:"candidate-directories-and-legacy"`、`complete:true,nonAtomic:true`。
- `source` 是未经语义解释的作者原文（包含 BOM/CRLF/损坏 YAML），不是安全内容声明，消费者不得当 HTML 或指令执行。
- `nativeListed` 只表示本次原生目录确实列出此源路径，不承诺完整语义校验；legacy 源不在 REST 目录中，因此其 `nativeListed:false` 不等于无效。`legacyCandidates` 仅列存在的候选路径，按原生 fallback 顺序排列，损坏/影子源也保留，并非选中结果。`configCandidates` 只说明哪些配置源存在及本版本观察到的优先顺序，不声称选择了哪一个或解析后的有效值。

## 来源与完整性

八个大小写敏感候选目录：`ISSUE_TEMPLATE`、`issue_template`，以及 `.gitea/`、`.github/`、`.gitlab/` 下各自的这两个目录。覆盖它们下的所有普通文件（含嵌套/未知扩展/配置），另覆盖根、`.gitea/`、`.github/` 各自的 `ISSUE_TEMPLATE/issue_template` 名称与 `.md/.yaml/.yml` 扩展名组成的18个精确单文件路径，不包括 `.gitlab/` 单文件、其它大小写或未来新增位置。顺序为根→`.gitea/`→`.github/`，每处大写名称先于小写、每名 md→yaml→yml。不是全部仓库文件。

配置候选顺序：`.gitea/ISSUE_TEMPLATE`、`.gitea/issue_template`、`.github/ISSUE_TEMPLATE`、`.github/issue_template`，每个目录 `config.yaml` 先于 `config.yml`。原生 28.2.0 的逐个删除 fallback 已验证；损坏首选配置不会自动改选有效次选。这里只投影存在的路径，旧有效配置读取契约保持不变。

固定默认分支 commit 后读取完整 recursive tree。必须明确非截断、声明数量与实际一致、路径/模式/哈希有效、无重复、父目录存在；对每个目录及根重新计算 Git tree SHA，不能靠 count 声明掩盖缺项。随后逐个核对候选 blob 的 SHA、规范 base64、size、原始 UTF8 与控制字节。不跟随 symlink/submodule，包括候选根和其祖先；legacy精确文件位置实际为目录、链接或gitlink也拒绝，不当成不存在；仓库其它符号链接只参与 tree 元数据证明，不读取字节。

完整项目 tree 必须少于1000项；目录与legacy候选共同最多50文件、每个32KiB、累计256KiB，不能借legacy绕过同一预算。任一超限413，无截断/部分成功。源字节或完整tree坏502；候选链接/不支持文本422。空 tree + 原生 null 可证明候选集合空，私库404绝不当空。

两轮完整独立观察（commit/tree/blob/catalog），每轮前后核对默认分支 head，逐请求前后及返回前复核当前资格。revision 绑定 actor/login/token/精确排序 grant、仓库 ID/owner/root/可见性/归档、默认分支、commit/tree、源原字节/集合及原生路径认定。原生 catalog 中的文件必须为已证明的直接候选源，重复、越界或缺失路径整请求拒绝。

这依赖可信原生服务对 commit→tree 的映射；tree/blob 重算不等于独立重算原始 commit 对象。两轮相同不是原子快照或原子撤权，返回后可立即变化；没有持久幂等、写锁或分布式事务。

## 权限与未做事项

沿用已支持的明确 OAuth grant，不增 scope。当前 read 成员可读，归档可读，Issue 单元关闭拒绝；身份/token/grant/默认分支/可见性/成员资格在末轮变化时不返回私密源。

本批产品请求全部 GET；无源码写入、配置修改、外链访问、新库/依赖/Git进程/UI。模板/配置创建、编辑、删除、候选语义验证与真实安全发布仍未交付。真实原生门禁证明文件 SHA 不是分支 CAS：存在无关提交后，过期 `last_commit_id` + 错误 `If-Match` 的单文件 PUT 仍200，其父为实际较新提交。不能据此包装安全默认分支管理。下一阶段需独立设计并验证受控 ref CAS；现有 auto-PR Git worker 不得静默扩大为默认分支写工具。

## 验证

源码冻结、原生/OAuth 回执和失败记录见[本批证据](evidence/2026-11-16-issue-template-sources.md)。源码与旧证据原字节保护；所有新隔离实例完成后关闭，不停止他人服务。新能力开关没有扩张生产 feature 批准清单。逐请求资格复核和双轮字节验证存在明显请求放大；这不是大仓容量或生产性能签收，C 仍需请求/延迟预算。
