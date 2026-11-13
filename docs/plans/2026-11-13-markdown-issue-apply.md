# Markdown Issue Template Application Implementation Plan

**Goal:** 完成Markdown模板目录→显式可编辑标题/正文预览→明确确认创建普通Issue的独立受限后端闭环；验证后计1个限定能力，50→51，不是F08/全B完成。

**Architecture:** 默认关闭WEB_ISSUE_MARKDOWN_APPLY_ENABLED依赖templates read，不依赖/开启forms或form submit。独立GET/HEAD /repos/:id/issue-markdown-templates返回Markdown投影及完整原生目录actor-bound revision；POST /preview只fileName/expectedRevision/title/body，明确传入完整编辑正文而非变量/拼接/隐式默认值。200 UTF8字节标题trim、32768字节正文保真；两次完整目录观察各自双读。POST /submit再加confirm:true/nonAtomic:true，非归档read成员/Issues明确开启，复用两种真实调用者共享的普通Issue单次创建核验，专用未知503和ID-only审计；不应用labels/assignees/ref，不执行模板，不修改旧HTTP。

**Tech Stack:** TypeScript/Fastify/node:test/Gitea28.2.0/Playwright。

用户已要求直接开发无需重复方案审批。不委派，学校SSO排除，不改真实.env/业务库/A/C页面/共享依赖/既有服务，不扩scope/付费资源/真实项目执行；只新虚构实例，本地提交，不push/合main/部署。空正文显式允许；用户编辑可与模板原文不同。revision绑定完整目录包含未展示表单/原生未知字段，变化时失效，不是幂等键。无事务/CAS/持久幂等/ABA隔离，相同显式请求可重复创建且触发原生通知；未知不重试/认领/删除补偿，需exactly-once环境不得启用。

1. 新原生门禁：真实Markdown前置元数据/CRLF/UTF8投影、显式编辑title/body仅一次普通创建、实际标签/owner/ref提示不应用、重复同请求/错误If-Match产生不同ID，归档/单元/撤权记录；旧Issue/refs保留。失败停止，不用mock替代。
2. 失败先行：新专项覆盖开关依赖/HTTP、完整proof revision和旧HTTP兼容、编辑内容/容量/编码、空目录/格式选择、原生失败、写后未知及末次身份/模板/仓库/审计变化。最小抽出已有表单创建核验供两处调用，旧16提交/17表单/10模板专项必须仍过。
3. 真四scope双context OAuth：read成员明确编辑和空正文创建、owner/member revision隔离、实际模板编辑旧revision失效、归档/单元/撤权/退出、产品只title/body、ID-only审计、原Issue/ref保留。独立真实201后fixture撤权→503且单Issue仍在、无自动补偿；无新UI/直接种业务行。
4. 冻结源码，顺序全服务/类型构建/新原生与OAuth/旧表单OAuth兼容、工作台4项；浏览器前1312+39=1351历史证据备份（以实际计数为准），新输出另存逐SHA恢复。契约/台账/当前矩阵/路线/AC/回执及全部失败/源指纹/凭据模式/SHA/索引字节检查后本地提交。不冒称全浏览器/课程/生产/非作者签收。
