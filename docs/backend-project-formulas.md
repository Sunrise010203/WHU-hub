# Projects实时数值公式字段后端契约

## 范围与开关

新增`formula`字段，真正从当前Project任务的活动number/formula字段实时计算，只存定义和原始源值，不存计算结果，不缓存任务。不是静态标签、文本数字或可执行JavaScript；没有eval/Function/VM、外部请求、模型/用户脚本执行、新依赖/数据库/scope/原生写或新UI。学校SSO排除，本批只本地提交，未push/合main/部署/启用。

`WEB_PROJECTS_FORMULAS_ENABLED=false`，严格布尔，true依赖CUSTOM_FIELDS和MEMBERSHIP及其原依赖。计算本身不额外请求Gitea；涉及公式的schema写需要完整成员候选验证，不能借placed列表忽略原生无列成员。普通view仍沿原显式includeUnassigned契约选择placed/完整，路线图保持完整成员契约。

## 定义和生命周期

沿[字段API](backend-project-custom-fields.md)，当前write权限、CSRF和同文档revision CAS：

```json
{"revision":2,"name":"剩余工作量","type":"formula","formula":{"op":"subtract","left":{"fieldId":"11111111-1111-4111-8111-111111111111"},"right":{"fieldId":"22222222-2222-4222-8222-222222222222"}}}
```

AST只能是：有限number常量；`{fieldId:UUID}`；或`{op:add|subtract|multiply|divide,left:AST,right:AST}`。不接受公式字符串或额外键。每字段4096字节、50节点、深度6；字段历史总数仍20（含归档），图最多20字段，不允许通过嵌套引用指数展开。引用只能同schema活动number/formula，不能按名称、外部Project ID、日期/迭代索引/选项强转。稳定UUID引用不随名称变更改变。

创建/更新/恢复及读取前验证**完整活动依赖图**：未知/错误类型或循环400；依赖源已归档409 PROJECT_FIELDS_CHANGED。自引用/互环即使无任务/零命中也拒。活动公式仍引用的源字段不能归档，应先归档依赖者；已归档公式定义不删，恢复时重新验证全部依赖。更新可改名/改formula，不可改字段类型；其他类型不能携带formula。

## 值、缺失与错误

在本次内存中按依赖拓扑顺序计算每个当前成员，引用读取已计算值而非重复展开子图；没有计时worker、后台凭据、时间/随机函数或计算结果表。真实原生成员/权限仍由Gitea决定，同Issue跨Project隔离，移出后源值休眠、移回重新计算。归档公式隐藏但定义保留。

- 常量/结果沿原number：有限IEEE754数、绝对值不超MAX_SAFE_INTEGER；允许小数，归一化-0，不承诺财务十进制精度或任意精度。
- 缺任一操作数则该运算结果缺失，不把空值猜成0；0是有效数值。左右子表达式均验证/求值，不以短路掩盖其它已可计算的坏算术。
- 两操作数齐全时除0、非有限/越界结果409 `PROJECT_FORMULA_VALUE_INVALID`，整次结果拒绝，不静默Infinity/null/截断。所有未筛任务先计算，q/kind/布尔短路/窗口不能隐藏坏算术。
- 公式值通过view/card的现有customValues/values返回number，缺失时省略键；schema含type/formula。客户端不得把返回的计算值回写。卡片patch公式键（包括null/0）400 `PROJECT_FORMULA_READ_ONLY`，整个混合patch回滚，不会先改源值。
- eq/gt/gte/lt/lte、empty及numeric customSort可用，旧where/customWhere/combinedWhere与排序优先级不变；asc/desc均缺失最后。text/date/set谓词不强转公式。保存视图存查询不是结果，apply实时计算，改源值/公式/名称后立即反映。

## 写入、授权与预算

涉及活动/目标公式且flag开启的schema写：先按当前授权读取完整原生未筛成员，SQL候选中验证整图、派生全部当前任务值并检查原256KiB投影预算，成功才提交；返回前再读实时完整视图、schema revision及原生授权终检。坏公式、除零、超限或CAS冲突不提交。值写也在同一SQL候选内验证完整计算/预算。允许改坏公式或修正/清空源值来修复因原生成员移回而暴露的旧坏算术。

原字段20/1000历史卡身份/4MiB及视图256KiB、完整原生100成员/1000仓库行边界不变，不截断。字段库不含原生真相副本；公式graph与SQL CAS不是Gitea/本地库/权限/审计的分布式事务。写后终检失败仍409 `PROJECT_FIELD_WRITE_UNCERTAIN`：可能已提交，只读核对revision/定义/源值，禁止盲重试或补偿。不存在原子读取/撤权、整体deadline或生产容量保证。

关闭flag仍可读schema和已保存定义、按依赖顺序归档，但创建/更新/恢复公式503 `PROJECT_FORMULAS_DISABLED`，活动公式使view/cell/apply503，不丢定义/条件。flag-off归档不返回派生值，也不能破坏仍活动的依赖图。重新开启/重启从原定义/源值计算。HEAD空正文、no-store/private及登录/CSRF/HTTP策略沿现有契约。新JSON类型不保证旧二进制降级；沿原字段库私有路径、同恢复点DB/WAL备份及scope隔离，由C独立签收恢复。

## 验收与剩余

[交付回执](evidence/2026-11-15-project-formulas.md)保留失败及最终验证。没有日期/字符串/条件/聚合/跨Project函数或完整电子表格语言；也未交付必填/默认、自动分配、燃尽/通用自动化、新UI/非作者/生产。完整成员高请求放大不因纯内存计算消失，schema编辑新增完整前后读取，C必须独立验证并发/延迟/限流/容量。不能据本批限定数值公式缩小全B目标。
