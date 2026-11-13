# Public Social Counts Implementation Plan

**Goal:** 补他人public普通User的following/followers完整有界计数；验证后48→49一个限定能力，非完整F11/全B。

**Architecture:** 复用既有socialCounts双方向双轮扫描及SocialContext source绑定，增加可选内部来源参数，不改旧本人计数/窗口/公开窗口HTTP。新严格默认false WEB_SOCIAL_PUBLIC_COUNTS_ENABLED依赖public lists与own counts（继承social/read lists），新GET/HEAD /social/users/:login/counts无query/正文。返回PublicSocialCounts在原SocialCounts基础上加最小user来源；仅他人public User，每方向100原生账号含排除项并实际空页，两轮窗口/资料及最终全部计入profile（viewer无private豁免）、来源key/同actor/token/精确grant/会话验证。来源无效404，变化409、超限413、坏上游502，无部分计数/假零/原生总数/排除数。原四scope、无写/新UI/DB/依赖。非原子/ABA/差分推断和最后复核后隐私变化明确，无整体deadline/容量承诺，最多1146固定资源GET另有身份检查。

**Tech Stack:** TypeScript/Fastify/node:test/Gitea28.2.0/Playwright。

用户已要求直接开发不再重复方案审批，不委派；学校SSO排除，不触真实.env/业务库/A/C页面/既有服务，不新增scope/不可逆写/外部资源，仅本地提交不push/合main/部署。

1. 原生门禁复用public列表门禁：21原生关系20/1/0、来源private/limited仍可能200、双方向取消/恢复；另独立完整drain核对21/21。仅新虚构账号。
2. 失败先行：严格独立开关/旧形状、100/101含排除、跨页重复、来源与计入资料变化/空集最终来源变化、viewer隐私、actor/token/grant/退出、坏上游/HTTP→最小实现，全部社交专项与类型验证。
3. 真四scope双context OAuth：空集、21/21、对侧1/1、viewer计入/隐私过滤、来源隐私404、实际取消/恢复、旧形状/HTTP/退出、原生API零产品写。冻结源码后新原生/OAuth、全服务/构建顺序复验。
4. 历史证据备份/逐SHA恢复、既有工作台4项，契约/台账/AC/回执及红测日志/指纹/凭据模式扫描/SHA原始索引字节核对后本地提交。不得用mock/历史全量/非作者/生产冒充本次验收。
