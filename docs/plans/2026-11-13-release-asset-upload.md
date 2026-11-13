# Release Asset Upload Implementation Plan

**Goal:** 补F18单文件有界附件上传，不删除/替换已有附件，不改变Release状态；41→42只在真实业务验证后计1子项。

**Architecture:** 独立默认false依赖Releases及附件read，原四scope；当前非归档write/明确Release单元与同actor/token/grant/门户会话。GET/HEAD管理返回完整有界目录、actor-bound revision及maxBytes；POST仅expectedRevision/confirm/nonAtomic/name/contentBase64（规范base64，至多1MiB）。两轮完整metadata预检、拒绝精确同名/容量满，单次原生multipart attachment POST（固定ASCII传输filename，实际名称用原生受支持name query精确编码），不设置原生URL或外部链接；严格201新id/uuid/name/size与目录成员绑定、既有附件/Release/tag保留，两次固定UUID字节回读与提交内容逐字节一致、末次完整目录及授权检查、ID-only审计。不建持久层/新scope/依赖/UI，不自动重试/按同名认领/删除补偿，派发后失败未知503；无CAS/持久幂等/原子并发隔离。

**Tech Stack:** TypeScript / Fastify / Gitea28.2.0 / node:test / Playwright。

用户已要求直接开发而不再方案审批，不委派。学校SSO排除、独立工作区；不改真实.env/业务库/旧服务/A/C页面/共享依赖，不自动push/合main/部署。选JSON base64复用现有JSON/CSRF/请求上限，避免引入multipart解析依赖；比原始二进制有约4/3请求体开销，不支持流式/续传。可接受空文件须以原生门禁实测为准。

1. `scripts/verify-release-asset-upload-gate.ts`新私库/真实nonadmin writer，published/draft/空文件/1MiB/Unicode/同名/错误If-Match/归档/单元/外来Release仓库/实际撤权；验证新id/uuid、真实字节、21既有附件/Release/refs保留。无可靠限定语义则NO_GO不做伪接口。
2. `server/release-asset-upload.test.ts`先红：开关依赖/HTTP/规范base64/安全名/ID/容量/字节、身份和晚期变化、单次multipart/严格确认/写后保留与所有不确定分支。最小扩展release-assets/release-routes/shared/.env.example；沿当前测试夹具，仅增加FormData记录以核对传输。
3. 专项和类型通过，新增真实四scope双context OAuth脚本接入harness，提交冻结。全服务/类型/Vite；冻结后新原生/OAuth实例及既有Release浏览器10项，浏览器前完整备份历史证据，新输出另存并逐SHA恢复。
4. 契约/回执/台账/AC/总计划、源码指纹含ops、所有失败/原始报告及SHA保全、凭据扫描、环境/依赖/他人文档/端口清理、index/HEAD逐字节核验后本地证据提交。全浏览器/课程未跑就保留旧main252/12及课程6/1，不冒称全站全绿。
