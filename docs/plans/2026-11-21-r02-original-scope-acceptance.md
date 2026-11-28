# R02.1 原要求验收收敛

沿用已批准的本地 B/API 范围和现有接口，不 push/合 main/部署/替换旧实例/改 A 前端；学校 SSO 排除。不是新增功能设计，不给旧接口追加 CAS、分页或原子授权要求。

1. 对照总计划 F08、R02.1 和已批准元数据/模板契约，建立要求→实现→测试→真实证据矩阵。子任务/重复/关联/依赖/批量留 R02.2，Projects 留 R02.3–.4，事件通知留 R03；不以已有代码标题推断缺少后端。
2. 补足负责人 50 当前/500 候选边界、非候选移除、身份不一致、单次写入和未知结果测试；在全新独立实例以原四 scope 真实 OAuth 验证负责人和基础里程碑契约，结合已有完整生命周期/模板/标签冻结证据。
3. 运行相关/全服务、类型/构建与当前原生候选完整贡献回归。逐项确认已有证据绑定的产品源码未变，保留旧失败和局限；真实缺口先修复再验，不能用拒绝能力冒充实现。
4. 全部要求有充分证据才签收 R02.1 B 后端/API，更新唯一 R02 摘要和 45 目标状态，不增加目标数量，不代签 A/C 或生产，不把 R02.1 当完整 F08/全 B。

验收制品仅留新的 `.runtime/r02-original-scope-20261121/`；旧冻结目录不编辑、不重跑 finalizer。基线已核对旧 36 索引/2687 制品、32 binary 和 819 源文件。后续只提交必要源码/测试、索引和摘要。

## 原要求矩阵

依据：[总计划 F08/P4](2026-11-05-github-parity-three-person-plan.md)、[R02 划分](2026-11-16-b-delivery-reset.md)、[批准元数据契约](../superpowers/specs/2026-11-06-issue-metadata-design.md)及下列现有模板接口契约。这里的完整是**已约定且有界的产品范围**，不是任意 Gitea YAML/路径/容量，也不是新增 GitHub 全功能承诺。下表证据均指向[R02唯一摘要](../evidence/2026-11-20-r02.md)对应检查点的冻结索引；不把历史实测重新写成此次重跑。

| 原要求/已批准范围 | 当前实现与可核对测试（均位于 server） | 真实证据与边界 |
|---|---|---|
| 完整来源与 18 legacy 路径，默认分支/head/源字节证明，损坏及影子源不遗漏 | issue-template-sources、issue-template-projection；对应 tests 的完整源、十八位置、坏/忽略源 revision 用例 | legacy-sources、native-template-projection、template-consumers 冻结；不将只投影请求 paths 当完整目录，完整树 <1000、候选50、单源32KiB/联合256KiB超限拒绝 |
| 原生解析兼容：plain/structured Markdown、损坏头 fallback、about/description、自动ID及缺省值 | issue-template-candidate、issue-template-projection、template-crlf 及对应 tests | template-defaults、native-template-projection、template-consumers；旧目录 CRLF 与新 legacy 原生 fallback 分开，不改作者字节 |
| 显式选择、legacy 优先级、诊断及无默认结果 | issue-template-projection、issue-templates-routes；projection tests 的 explicit/default、18位置、大小写共存 | template-consumers 的 OAuth7+网页对照2；无 legacy 不擅选目录首项；没有客户端任意路径读取 |
| 选择器 blank_issues_enabled/contact_links 默认、顺序、fallback与安全链接 | issue-template-config、issue-template-candidate、issue-template-management；config、config-identity、candidate、management tests | template-defaults/consumers 管理链；配置有效结果而非无条件返回默认；HTTP(S)链接仅数据，不自动请求，不声称目标可信 |
| 五字段类型、required、选项索引/顺序、明确答案与 Markdown 内容生成 | issue-forms、issue-form-submit；forms/submit tests | 原表单真实链、form-rules 与 template-consumers；默认仅提示、不悄悄填答案，未知构造整单拒绝 |
| textarea render、安全代码围栏、dropdown default、多行原文 | issue-forms；form-presentation tests | 原 presentation 门户链、form-rules 与 template-consumers；不执行代码/原始HTML，不自动启用提交 |
| numeric/regex、dropdown list、hide_label、字段及选项 visibility | issue-forms、issue-form-patterns；form-rules tests | form-rules 真实 OAuth/Git/API5；隔离短命正则进程、有界并发/截止，非OS沙箱；numeric和非法regex差异明确写在契约中，不把visibility当权限 |
| 普通 Markdown/form 预览→确认→创建；read用户不获得metadata/Git写权限 | markdown-issue-apply、issue-form-submit、template-issue-create；对应 tests、projection tests | template-consumers、label-multiline 两格式真实创建；仅title/body，一次原生POST，固定ID回读，不按标题认领、不重复派发 |
| 显式模板 labels/assignees/ref 完整预览与一次应用 | template-metadata、repository-label-catalog；metadata tests | template-advanced-labels、org-shared-labels、label-multiline；write明确入口五字段一次创建，拒绝歧义/缺失/互斥冲突，不补写、不自动删Issue；Issue ref是可变分支，不伪称固定commit |
| 管理模板/表单/配置及 legacy 创建→编辑→删除，源字节/单父历史/lease/保护 | issue-template-management、issue-template-git、issue-template-candidate；management/candidate/projection tests | template-consumers 的真实管理11与OAuth7；只受限路径，候选与原生dry-run相符才发布，真实竞争单赢家；不是通用文件编辑/任意YAML |
| 完整仓库标签定义生命周期、作用域/互斥/归档与Issue单项绑定 | issue-advanced-labels、label-scope；advanced-labels tests | advanced-labels 真实OAuth10，label-multiline 最新OAuth10；多行描述逐字保全、互斥替换明确、归档可移除不可新增；删除会解除Issue/PR绑定且不恢复 |
| 组织共享标签完整来源、绑定/模板消费及owner定义治理 | repository-label-catalog、organization-labels、issue-advanced-labels、template-metadata；对应 tests | org-shared-labels、org-label-governance 及 label-multiline 最新原生5+共享OAuth10+治理OAuth10；repo reader可读目录，定义治理仅原有明确管理profile，不扩大默认scope |
| 负责人候选/当前完整有界列表、按稳定ID单人增删、移除不再可分配者、保留其它绑定 | issue-assignees、issue-metadata；metadata tests | 本轮新OAuth10和当前完整贡献回归；500候选/50当前集合，不分页/不截断；容量边界只由单测模拟，不声称真实创建了501用户。新增后同ID/login不符已RED复现并修复为unknown |
| 基础里程碑创建/分页/状态及closed分配、替换/清空；旧请求/六字段不变 | issue-milestones、issue-metadata；metadata tests | milestone-state 的真实OAuth10与旧原生拒绝1、本轮新OAuth10及当前完整贡献回归；仅milestone字段替换，允许原生LWW而非CAS；state-only须0023证明且原期限保全 |
| 完整里程碑标题/多行描述/日历期限编辑与定义删除 | milestone-lifecycle；lifecycle tests | 历史生命周期链、milestone-state 新候选OAuth10、本轮新OAuth10；日历日期而非任意时刻承诺；删除解除两个Issue实测，原生Issue/PR全局解绑旧证据保留 |
| 旧入口兼容、独立默认关闭、权限/归档/PR别名/会话/CSRF/容量/未知与单次派发 | 各上述 routes/services tests；metadata、template-identity-guards、config-identity、projection tests | 各索引的真实授权/撤权、Git lease与201/200后unknown；本轮负责人实际撤权/降权及旧14接口当前回归；没有全局事务、原子撤权/ABA/持久幂等或生产容量承诺 |

### 不在 R02.1 签收范围内、必须继续交付的原要求

- **R02.2**：基础/高级子任务、重复/关联（含PR）、可靠依赖、循环/跨仓权限及相应批量、部分应用/未知。不能用上述 metadata 或已有受限批量接口直接签收。
- **R02.3–.4**：Projects 删除/排序/真实无列成员与批量、自动初始化/分配、燃尽、递归依赖、跨项目规划。
- **R03 与后续包**：指派到通知、PR审核/合并事件投递、偏好/未读和其它原计划；M4跨模块链不能由R02.1单独代签。
- **R11/A/C**：真实新页面、四角色/移动/键盘/i18n、非作者评审、生产容量/ACL/灾备与实际部署/启用均待；本地B签收不改变这些状态。学校SSO始终排除。

矩阵签收结论及本轮实际计数只以唯一 R02 摘要为准。旧冻结失败、当前6项Windows原生旧失败和各接口非原子局限保留，不用后一次成功抹去。
