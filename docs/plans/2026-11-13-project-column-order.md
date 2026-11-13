# Project Column Order Implementation Plan

**Goal:** F09单列原生sorting调整，保持其它列字段/相对顺序、Project配置及默认列；原生夹具核对实际卡片绑定，产品快照仅列元数据、不声称冻结全看板。不冒称完整拖拽/批量重排。

**Architecture:** 复用列管理完整有界快照，独立默认关闭开关依赖Projects read、不启其它写。非归档write/open仓库Project、原四scope及相同actor/token/grant/会话；显式revision/confirm/nonAtomic/sorting整数[-128,127]。仅一次固定PATCH {sorting}，确认/回读核对选定列只变sorting、其它列保留且原生有序列表符合排序值；同值409，未知503不重试/补偿，无CAS/持久幂等。

方案取舍：不用多次PATCH伪装原子整列置换；不自建排序DB或调用原生URL代办。相同sorting可并存，不承诺任意拖拽位置/唯一排序值，客户端展示原生返回顺序。学校SSO排除，无新UI/依赖/scope/真实外部资源，不委派；沿用户直接开发授权自行执行，不再请求方案审批。

1. 新隔离原生门禁`verify-project-column-order-gate.ts`：schema和实际负/正/零/同值/同值碰撞，nonadmin、错误If-Match、外来列、closed/archive/单元及实际撤权；核对其它列metadata、真实卡片/refs。门禁不通过不交付伪接口。
2. `server/project-column-order.test.ts`先红：严格默认/依赖/独立开关、HTTP/ID/字段/整数界限/确认、最小私有管理、完整20列/异常/分页、singlePATCH正负零/冲突/no-op、前后变化/授权/未知状态/审计。
3. 最小扩展`server/project-columns.ts`及routes、`shared/projects.ts`和`.env.example`；保持原title/color接口不接受sorting。专项与既有Projects回归/类型后提交冻结受测源码。
4. 冻结后新实例原生和真四scope双context OAuth（`verify-project-column-order-portal.ts`）；全服务/类型/构建、既有工作台/管理浏览器专项。保全旧证据/外部文件/独立依赖与测试端口；本批不重跑完整浏览器或课程时明确保留旧main252/12和课程6/1结果。
5. 契约/台账/AC交接、原始失败和SHA/source指纹；仅真实排序验证后计1限定能力39→40，非完整F09或全B。本地提交不自动push/合main/部署。
