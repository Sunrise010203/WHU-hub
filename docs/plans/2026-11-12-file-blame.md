# Fixed-commit File Blame Implementation Plan

> 使用executing-plans串行执行，不委派。用户已确认设计范围；学校SSO排除，仅本地提交，不推送部署，不碰真实.env/DB/旧服务/共享安装。

**Goal:** 先验证原生固定提交Blame；只有真实门禁通过才交付安全完整的限定只读后端，否则明确NO_GO而非假实现。

**Architecture:** Gitea唯一内容与来源事实源，复用实时会话/仓库授权，不新增存储、Git执行或UI。read可读，最终复核；固定SHA/路径、完整有界行记录、邮箱/外链不透传。

**Tech Stack:** TypeScript、Fastify、Gitea28.2.0、Node test、Playwright。

## Task 1：原生能力门禁

Files: scripts/verify-file-blame-gate.ts、scripts/verify-collaboration.ts。

1. 在新隔离实例获取实际Swagger，保存Blame相关路径/operation/定义；不得只用schema决定GO。
2. 创建虚构私库、read成员、两次修改同文件，独立读取原生contents/commit验证不同SHA与正文。只在夹具阶段写，记录探测前后refs。
3. 若无声明API，明确标记候选API探测，不伪称已知路径；实测固定SHA/read/owner/归档/撤权，保存实际状态而不造逐行数据。若有API则依据实际schema冻结请求，验证旧新SHA/UTF8/空行/末尾换行、来源及完整性。
4. Run: `$env:ISOLATED_GITEA_PORT='4606'; $env:ISOLATED_PORTAL_PORT='4498'; npx tsx scripts/verify-collaboration.ts --file-blame-gate`。预期脚本完成并报告GO/NO_GO，不把门禁执行完成当产品验收。
5. NO_GO立即走Task 3的受限交付路径，不增加产品路由/开关或累计数，不自行改为本地Git计算/抓取UI。

## Task 2：仅GO后的测试先行实现

Files: shared/file-blame.ts、server/file-blame.ts、server/file-blame-routes.ts、server/file-blame.test.ts、server/app.ts、.env.example、scripts/verify-file-blame-portal.ts。

1. 先写默认关闭、严格commit/path/query/GET-HEAD、完整性/错误版本/重复缺失行、只读/归档/撤权/退出/容量/二进制拒绝的失败测试。Run `npx tsx --test server/file-blame.test.ts`，应缺模块/路由失败。
2. 原生协议经Task 1实际冻结后实现最小受限模型：64KiB/2000行，固定提交不跟分支，连续行号/来源SHA、不返回邮箱；前后实时授权，不返回部分成功。Run同专项，应通过。
3. Run `npm test`（基线842）和`npm run build`，再新真实原四scope双context OAuth。无上游mock/业务种行，验证owner/read、旧新固定提交、归档、撤权/退出和原生refs不变。
4. 冻结源后206主浏览器再7课程/Pages严格串行；历史证据备份/另存/恢复，不能覆盖旧报告。产品源冻结后本地实现提交。

## Task 3：证据、契约与台账

Files: docs/backend-file-blame.md、docs/evidence/2026-11-12-file-blame.md、新原始目录docs/evidence/file-blame-20261112、全量计划及完成台账、.gitattributes。

1. 保存所有门禁报告/成功失败日志，源码指纹及原始SHA256，原始字节受.gitattributes保护。按实际结论写契约和回执，GO才增加完成子项；NO_GO保留累计28及F12缺口。
2. NO_GO无产品源变化：运行完整842服务、构建/类型检查作为验证器接入兼容；产品真实OAuth/浏览器/课程本批NOT_RUN，不能复用旧结果冒称本批执行。现有394份证据作只读前后摘要校验，不需覆盖它们。
3. 只读检查4606/4498及既有测试端口监听关闭、原两文档SHA/mtime、junction和共享依赖不变；不杀旧服务。磁盘/index/HEAD原始证据摘要及源指纹一致，本地分批提交并最终clean。


## 执行结果（2026-11-12）

- Task 1已执行：最终新实例四组完成，结论NO_GO；无受支持原生固定提交Blame接口被验证。两次有效文件对照、归档/撤权/refs及342路径metadata已保存。
- Task 2未实施：GO前提未满足，不新增产品入口/开关/代码来假装完成。未进行逐行归属、Blame产品OAuth或新UI验收。
- Task 3完成受限交付：842既有服务、构建/类型检查通过，产品源与a71a633未变；真实OAuth/206浏览器/7课程本批NOT_RUN。394历史证据SHA不变、21原始证据/404受测源指纹、监听/原两文档mtime与SHA/依赖junction及共享安装检查通过。
- 原始宽annotation匹配误报AnnotatedTag的UNRESOLVED失败及最终修正NO_GO均保留。回执 `docs/evidence/2026-11-12-file-blame.md`。新增完成0，累计28不变，仅本地提交、不推送/部署，学校SSO排除。
