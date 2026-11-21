# R02 组织标签定义治理与门户完整目录（总计划下执行清单）

范围仅本地B/API；单人串行，不push/合main/部署/改A/启用生产。34旧索引/2478制品、31binary、814源已逐指纹建立新基线。默认原四scope不变；组织写管理仅沿用已有显式启用的管理profile（write:organization替代read:organization），不新增scope或开关。

1. 行为RED：门户完整候选目录应供当前repo reader（含org外部协作者）使用，并带来源；旧repo-only列表不变。组织owner应能完整创建/编辑/归档/删除共享定义，非owner/旧grant不能升级 → 验证实际缺失路由/参数行为而非编译失败。
2. 原生源码发现org CreateLabel未使用既有is_archived字段（repo创建已使用）。独立worktree原生handler RED证明201却归档丢失，然后0025最小修复初始归档及只读能力证明，不补发PATCH冒充单次创建；独立binary/clean顺序重放/Go与真实OAuth验证，不改旧cff8ee5或旧binary。
3. 新门户目录读使用0024完整repo上下文来源与双观察/cap200，读取不要求repo write；同一身份/token/grant/Issue单元/来源变化守卫，严格query/body/HEAD/default-off/CSRF兼容。
4. 新org治理模块独立于较弱旧wrapper：当前org id/login与真实is_owner证明，严格actor/token/授权绑定；完整显式字段、revision/双观察、删除全org绑定确认。POST/PATCH/DELETE各仅一次，写后回读/失权/审计失败503 unknown，不自动重试/补写/恢复。删除只信固定认证GET实际404，403隐藏不能当成功。
5. 新真实管理profile OAuth创建初始归档、完整修改/解除归档、跨两个repo绑定及全局删除、跨org/非owner/旧grant/真实撤权/unknown/ID-only审计；另默认四scope repo reader目录与旧共享绑定/metadata兼容。定向/相关/全服务/类型/构建；保留失败、独立冻结及唯一R02摘要。R02.1未完整原F08审计前不签收，不增加45目标计数。
