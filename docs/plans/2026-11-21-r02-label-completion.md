# R02.1 仓库完整标签管理与显式互斥绑定

沿用新计划，单人串行、本地独立验证，不push/合main/部署/改A UI。开工`f1a29ed`，保全清单在忽略目录`.runtime/r02-advanced-labels-20261121/baseline.json`；上一批冻结目录不改。

审计确认：普通标签创建、定义编辑/删除、绑定及负责人/里程碑基础生命周期已存在，不能重计；但所有标签写入口拒绝作用域、互斥、归档定义。原F08不应以此受限子集签收。组织共享标签定义治理仍在组织范围核验，不用仓库权限代办。

1. 补路由级RED，再最小实现独立默认关闭的完整仓库标签入口。支持显式exclusive/archived、含分隔符名称的创建/编辑/删除，不改变旧普通接口。revision绑定当前actor/凭据/仓库与定义；编辑全量flags避免原生省略is_archived导致解归档。验证输入、实时身份/权限/单元、跨仓来源、删除解绑及单次写后未知。
2. 增加单Issue标签add/remove预览与确认。按原生最后一个`/`且exclusive=true计算scope，`::`不误当scope；列出互斥替换的removed IDs。已绑定重复add不清理历史冲突；归档标签可移除，不新增。仅派发原生单项POST/DELETE，不以全量PUT模拟CAS。明确nonAtomic，变更预检409，派发后不符/撤权/超时均未知且不补偿。验证满容量替换、其它标签保留及PR拒绝。
3. 新隔离实例真实原四scope OAuth验证普通非admin writer、原生scope/归档语义、实际撤权/变更/未知与删除解绑；相关旧元数据/生命周期/模板链回归，全服务/类型/构建。原生源码/binary与上一批制品不改。原始日志仅.runtime，最终更新R02唯一摘要及索引；所有R02.1元数据/原F08缺口核完之前保持IN_PROGRESS，不增加45目标完成数。

原生源码依据：`models/issues/label.go:ExclusiveScope`，`models/issues/issue_label.go:newIssueLabels`，`routers/api/v1/repo/label.go:EditLabel`。定义编辑不重写既有绑定、不追溯修复历史互斥冲突；删除定义解除所有Issue/PR绑定，明确confirmDetach。双次revision预检不是原生CAS或跨通道原子授权。
