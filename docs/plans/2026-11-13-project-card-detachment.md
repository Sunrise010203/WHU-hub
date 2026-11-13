# Project Card Detachment Implementation Plan

**Goal:** 完成F09可逆的卡片解绑；仅移除当前Project成员关系，不删除Issue/PR、列或Project。

**Architecture:** 复用已交付的卡片管理完整有界快照，独立默认关闭开关依赖Projects read而不启绑定/移动或其它写开关。当前非归档write、open仓库Project、相同actor/token/精确grant/会话及讨论单元必需。原四scope；学校SSO排除，无新UI/DB/真实外部资源。沿用户直接开发授权自行执行，不再请求方案审批，不委派。

方案取舍：不以原生URL代办；不删除讨论或Project；不增加通用写抽象。单次固定原生DELETE绑定路径，显式revision/confirm/nonAtomic/action=detach，写后完整核对目标成员移除及其它成员、内容、配置、列/其它卡片保留。无CAS/持久幂等，写后所有失败统一未知503、不补偿/重试；非原子窗口如实保留。

1. 原生门禁：新私库/Issue与PR/控制Project和卡片，核对DELETE实际语义、原生确认、read/write/归档/关闭单元/外来ID/真实撤权及refs保留。若不能安全限定解绑，NO_GO且不做伪业务交付。
2. 先失败测试：默认/依赖及独立开关；严格HTTP/字段/ID/HEAD/CSRF；候选归属/未绑定/旧revision；单次解绑普通Issue/PR/closed讨论；晚期授权变化；写后各种未知结果及保留核验。运行tsx --test，保存红测。
3. 最小扩展server/project-card-placement.ts及其routes，shared/projects.ts与.env.example；专项/既有Projects/类型检查，冻结提交受测源码。
4. 冻结后新实例原生门禁及真四scope双context OAuth：Issue/PR解绑、其它Project保留、旧revision/重复无写、权限/单元/退出、ID-only审计。全服务、类型/构建及既有Projects工作台浏览器专项；未重跑全套时明确旧基线失败保留。保全历史证据/源码指纹/外部文件和依赖，不改真实.env、业务库或旧服务。
5. 文档/台账/AC交接及原始失败和SHA证据，本地提交不自动push/合main/部署。仅真实解绑验证后计1个能力38→39，非完整F09/全B；排序/批量/跨仓/Project和列删除等剩余不缩减。
