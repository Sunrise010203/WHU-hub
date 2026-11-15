# Public Social Lists Implementation Plan

**Goal:** 补他人公开普通用户following/followers有界窗口，真实验证后计46→47一个限定能力，不是完整关系图/社交域。

**Architecture:** 独立默认关闭WEB_SOCIAL_PUBLIC_LISTS_ENABLED依赖social/lists，原四scope，不启写。GET/HEAD /social/users/:login/following|followers，仅page；他人来源必须当前public User，同一来源ID/规范名/资料/隐私绑定，三个原生窗口前重验及最终再次重验。复用旧列表三窗口/双资料读取，过滤非公开/非User/来源本人/实际资料404；公开viewer可以是关系成员，不复用旧“排除viewer”语义。输出source最小user及旧窗口字段，原生20条预算、不补位、不回填或泄露排除详情。新包装绑定actor/token/精确grant/本地会话，最终逐个计入资料及来源复核。旧本人窗口/计数/关系写HTTP不变；不添UI/库/依赖/总数。

**Tech Stack:** TypeScript/Fastify/Gitea28.2.0/node:test/Playwright。

用户要求直接开发，沿已批准低风险B只读业务，不再方案审批、不委派。学校SSO排除，不改真实.env/业务库/现有服务/A/C页面/共享依赖，不自动push/合main/部署。

1. 新虚构隔离原生门禁：具21条双向关系的他人source，20/1/0、来源与成员隐私、实际删除关系/restore；记录原生并不等于门户隐私保证。
2. 失败先行→最小实现：独立开关/参数/HTTP，source public/nonself/ID/规范名及中途隐私变化，viewer公开成员、候选过滤/三轮窗口变化/最终资料、UTF8/坏上游、精确grant/凭据/退出，零原生产品写与旧契约兼容。
3. 专项/全服务/类型构建，真实四scope双context OAuth同样夹具与隐私/关系变更；冻结源码后全新实例顺序复验，不复用业务库。
4. 既有工作台4项兼容，历史证据备份/逐SHA恢复，契约/台账/AC/回执、所有失败/指纹/模式扫描/SHA及索引字节检查后本地提交。全浏览器/课程/new UI/非作者/生产不冒称。
