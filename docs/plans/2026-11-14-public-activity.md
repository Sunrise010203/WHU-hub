# Public User Repository Activity Implementation Plan

**Goal:** 补F11公开用户仓库动态时间线及当前隐私过滤后端，不用原生URL、关系清单或计数冒充活动流。

**Assumptions:** 沿用户自主连续执行，无方案重复批准/委派；原四scope、Gitea唯一数据源、当前登录。仅本地提交，不push/合main/部署，不改真实.env/业务库/旧服务或A/C前端。公开活动对本人也无私密豁免；不扩大为私有活动或跨用户关注聚合。

**Architecture:** 新独立默认false开关依赖social read。固定原生users/:login/activities/feeds并强制only-performed-by=true，20条原生窗口，前中后三次窗口及两轮当前repo资格/最终复核、当前source public User/精确actor-token-grant持续核验。仅展示可证的动作类型/时间和当前公开(campus)仓库最小导航对象，不透传原生content、ref、URL、邮箱/头像/私密目标。每个事件必须源actor一致，原生私密标记或当前仓库private/不可见时过滤不补位，不暴露排除数/原生总数；hasMore只表示原生窗口覆盖，windowComplete明确筛选。所有原生事件类型先按真实schema/数据确定映射，不猜数值类型。无活动详情/贡献图/精确计数/推送UI/实时原子隐私保证。

1. 新虚构实例原生门禁：保存本版schema与真实feed payload，多用户public/private repo及Issue/评论事件，分页20/尾窗/EOF、only-performed-by、自己/他人/隐私变更/仓库变私有/撤权。若API权限不足/事件没有可信repo身份则明确NO_GO，不偷加scope。
2. 细化投影与有界请求预算，`server/public-activity.test.ts`先红，最小`server/public-activity.ts`、`shared/public-activity.ts`及social路由/默认flag实现。验证默认关闭/依赖/HTTP、全事件枚举/坏字节/容量/重复/排序、私密或消失repo过滤、源隐私/身份/精确grant/内容窗口变化、所有计入repo返回前复核，零写/无原生地址内容泄漏。
3. 真四scope双context OAuth零产品API写：实际活动行、原生私密事件/实际repo私有和源private/limited、source和viewer角色差异/撤权/退出、另actor访问；服务极限/坏字节夹具不冒充全真实注入。
4. 源码冻结后专项/全服务/类型构建/新原生及真OAuth、既有社交兼容/工作台回归。历史证据先备份逐SHA恢复，原始失败和最终JSON/logs/source/history manifests/cleanup/凭据模式扫描/SHA256SUMS/index字节归档；契约/台账/矩阵/路线/AC回执只有验证成功后54+1。全B/F11、新UI/非作者/容量/生产仍未完成，学校SSO排除。
