# Project Card Order Implementation Plan

**Goal:** 验证并交付同Project同列卡片排序，不重复计跨列移动；若原生排序值不可观察或不能可靠表达位置，不做伪成功接口。

**Architecture:** 原四scope、独立默认关闭依赖Projects read、当前非归档write/open Project及讨论单元。优先用单次固定原生move接口，不自建DB/多次补偿或删后重绑。先确认原生排序字段、同列重复、同值排序、精确首尾/位置是否可证明，再冻结最小可验证契约。学校SSO排除，无新UI/scope/依赖/真实外部资源，不委派；沿用户直接开发授权执行，不请求方案审批。

1. `scripts/verify-project-card-order-gate.ts`在全新私库/多卡/控制Project/PR验证原生排序实际语义、同值/极值/错误If-Match、卡片与其它成员/内容/refs保留，read/write/closed/archive/单元及真实撤权。保存原始观察和GO/NO_GO，不以schema代替行为。
2. 仅GO后写失败测试：独立开关/严格HTTP/当前列归属及完整有界投影、显式revision/确认/非原子、精确目标顺序、单次写、旧revision/no-op、变化/撤权/退出/精确grant及所有派发后未知503；不补偿/自动重试。最小复用既有卡片快照，不扩其它写。
3. 专项/原Projects/类型后提交冻结；新实例原生和真四scope双context OAuth，全服务/构建及既有工作台/管理浏览器专项，保全历史证据/外部文件与依赖/端口。未重跑完整浏览器/课程则保留旧main252/12与课程6/1结果。
4. 契约/台账/AC交接及原始SHA证据，本地提交不自动push/合main/部署。只有真实业务排序成功且边界可验证才新增1能力40→41；门禁或拒绝接口不计完成，F09/全B范围不缩减。
