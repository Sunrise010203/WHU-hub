# Issue Forms Implementation Plan

**Goal:** 补受限原生Issue表单结构、填写校验与Markdown预览，只在真实验收后计45→46一个能力；不是完整表单/自动创建或F08完成。

**Architecture:** 独立 `WEB_ISSUE_FORMS_ENABLED=false` 依赖模板read，原四scope。复用完整目录两轮UTF8/权限核验，新内部观察另外绑定完整原生body和actor/token/grant/仓库/默认分支生成revision，不改旧HTTP。支持markdown/input/textarea/dropdown/checkboxes的明确子集；未知规则/可见性/属性拒绝而非执行或假装校验。GET表单目录，POST预览仅fileName/expectedRevision/title/answers，校验必填、索引/多选/勾选后按明确门户格式生成纯文本Markdown，返回前再核验当前模板revision；不创建Issue/应用标签负责人/ref，不加UI/DB/依赖/执行器。

**Tech Stack:** TypeScript/Fastify/Gitea28.2.0/node:test/Playwright。

用户要求直接开发、不反复方案审批/不委派。基线`39c491b`；本批仅本地提交，不自动push/合main/部署，不改真实.env/业务库/A/C页面/共享依赖，学校SSO排除。

1. 全新虚构私库原生门禁：五种字段真实body、validations/visible/defaults、read/归档/关闭单元/撤权、零Issue和refs保留。
2. 失败先行测试→最小实现：严格schema白名单/容量/可见性、必填和答案校验、稳定revision/模板及身份变化、HTTP/CSRF/HEAD/旧接口兼容/零原生写；专项/全服务/类型构建。
3. 真实原四scope双context OAuth：read成员填写预览/错误答案/旧revision/跨actor、实际模板编辑/单元/归档/撤权/退出、零产品原生写和Issue/ref保留。冻结源码后全新复验。
4. 既有工作台专项兼容，历史证据备份/另存/逐SHA恢复。契约/台账/AC/回执、全部失败、源码指纹/凭据模式扫描/SHA和Git字节验证后提交；未重跑全浏览器/课程、新UI/非作者/生产明确保留。
