# Repository Projects Reversible Management Implementation Plan

**Goal:** 延续F09只读能力，补仓库Project创建、标题/描述编辑、关闭/重开；不包含删除、列/卡片写入、新UI或额外权限。

**Architecture:** Gitea唯一真相源；独立默认关闭且依赖Projects read。当前非归档write/Projects单元/精确grant与会话授权。管理快照revision绑定actor/凭据/项目元数据（创建绑定目录），严格输入和显式confirm/nonAtomic；双预检、单次派发、原生回读与最后授权、ID-only审计。原生无CAS时不承诺并发覆盖防止，派发后失败统一未知503、不重试/补偿/删除回滚。

**Tech Stack:** Existing TypeScript/Fastify/node:test, isolated Gitea28.2.0, real OAuth Playwright.

用户要求直接开发，不再次展示方案索取批准。学校SSO排除，仅本地提交，不推送/合main/部署；不改真实配置/库/旧服务/依赖，不委派、不新增DB/资源。

1. 新虚构原生门禁：read拒绝、非admin write创建/编辑/关闭/重开；none/basic_kanban两模板、text_only；错误If-Match无CAS、重复标题行为；归档/Projects禁用及真正撤权分别记录，refs不变。
2. 新服务测试先红：独立开关/依赖、严格HTTP/输入、写权限/当前单元/归档、revision/旧状态/无变化、一次原生写、保留非目标字段与其它Project、未知结果及晚期身份/撤权/审计失败。只导出复用已验收Project解析/原始JSON读取，不重构无关代码。
3. 管理目录/Project快照GET、POST创建与PATCH编辑状态；默认关闭，输入只允许已核验字段，title1024/description16384字节，创建模板限none/basic_kanban、固定text_only；拒绝当前目录精确同名创建。完整目录容量100仍生效，创建不突破容量。不声称持久化幂等；未知结果由当前授权只读目录/Project人工核对，不按同名自动认领或重发。
4. 冻结源码后专项/全服务/build/tsc，新实例原生及双context真四scope OAuth，206浏览器后7课程严格串行。保存新输出后恢复666份历史证据，原文档SHA/mtime、依赖及测试端口只读核对。
5. 契约/台账/A-C交接及原始失败/成功证据、含ops源码指纹，磁盘/index/HEAD核验后仅本地提交。整个可逆Project元数据管理归一项，实际通过才累计33→34；F09/全B及非作者/生产签收仍未完成。
