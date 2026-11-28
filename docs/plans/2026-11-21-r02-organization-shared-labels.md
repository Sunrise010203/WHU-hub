# R02 组织共享标签目录与消费（已批准总计划下的实施清单）

- 范围：仅本地B后端/API；不push/合main/部署/改A，不扩大产品原四scope。
- 基线：e27f899；已逐指纹复核33旧索引/2280旧制品、28旧binary，保存在新忽略目录`.runtime/r02-org-shared-labels-20261121`。旧冻结目录不写。
- 真实HTTP已证明：私有org owner/member四scope目录200，外部仓库writer组织目录404，但可直接创建/绑定共享标签；外组织/同组织其他仓库ID创建201却静默丢失。首次探测owner.type误写小写失败，原生实值Organization；保留失败，不计产品验收。

1. 共享绑定写入真实行为RED → verify：仓库定义404但repo-context目录可证明所属组织时，门户预览/应用应成功；定义管理仍404，零org API调用。
2. 原生0024独立worktree/binary增加GET仓库标签catalog，仓库Issue/Pull读权限约束、精确repo/owner/source、稳定ID分页及总数、显式版本证明；不改旧list/detail/写定义语义，不支持全局ID查询 → verify：Go模型来源/分页测试、原生路由及真实外部writer/reader/失权HTTP。
3. 门户有界完整目录校验接入高级绑定及显式模板消费：来源/总数/重复/容量/UTF8/双观察/actor/token/grant/repo/unknown守卫；组织定义治理后续另走org owner授权，不从repo权限升级 → verify：新增定向RED→GREEN、真实OAuth完整绑定和模板链及相邻回归、全服务/类型/构建。
4. 保留所有失败与边界，唯一R02摘要及SHA索引记录本批实际通过部分。R02.1未全量完成，不改45目标计数。
