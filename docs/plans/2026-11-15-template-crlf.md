# CRLF Markdown Issue frontmatter兼容 Implementation Plan

> 使用brainstorming → writing-plans → executing-plans；用户已要求直接连续开发、不重复展示方案或等待审批。不委派；独立工作分支，学校SSO排除。基线aa68aae，累计82限定子项，全B目标保持active。

**Goal:** 原生Gitea把全CRLF Markdown frontmatter当正文时，门户能够正确提供模板名称/描述/标题、标签/负责人/ref提示及去头正文，并沿现有显式预览/创建和元数据授权链实际应用；不写回模板，不改变Issue默认权限或旧显式title/body-only行为。

**Architecture:** 只处理原生Markdown content精确开头`---\r\n`且原生未剥头的情况。原生响应内已有完整源文件，直接解析其中有界header，无第二内容源/额外网络请求。对比不修复、手写正则YAML、成熟YAML库：选维护中的yaml固定版本，避免自制不完整引号/块语法。LF和form仍走旧原生投影。正文切片原字节换行保留；header只有解析视图规范换行，完整原生raw仍进入revision和双观察证明。内部有效rows给已有metadata读取assignees，原raw保留用于证明，不用labels/assignees空值冒充CRLF解析完成。

**Tech Stack:** TypeScript/Fastify、yaml固定依赖、Node tests、全新隔离Gitea及真实四scope OAuth。

## Task1 原生门禁与失败用例

- 新`scripts/verify-template-crlf-gate.ts`，接入`--template-crlf-gate`；全新私仓真实提交LF/CRLF标量与序列提示、块描述、带CRLF正文、缺可选项；保留原生字段和独立source字节，证明同header语义的LF结果及CRLF fallback；真实read/撤权与refs/原Issue保留。只fixture写入，不算产品交付。
- `server/template-crlf.test.ts`单元覆盖LF等价、原始body、完整source32KiB、header/别名/多document/重复key/非字符串/控制字符/非法name/ref/labels、缺结束分隔不吞正文、危险tag和URL不执行、未知key不授予额外权限。
- 集成测试复用既有Issue fixture：目录/form/markdown/metadata一致、两轮header改动409、revision绑定原CRLF源、末段失权/actor/token/grant拒绝；先运行并保存真实RED。

## Task2 最小实现与依赖

- package.json/package-lock.json固定yaml生产依赖，npm audit记录；不升级其它包。
- `server/template-crlf.ts`只解析明确CRLF头；单文档string字段与string或string数组提示，安全YAML核心schema，不执行tag/不加载远端、不接受重复key或alias扩展；未知字段不参与授权。缺头结束/错误语法明确422，不返回未正确解析的假元数据或部分目录。
- `server/issue-templates.ts`两轮observe先派生effective raw再走旧template校验；完整原始raw保持revision，full回调仅rows换成有效rows。不改变其它目录/写守卫及CSRF/维护/未知结果协议，无新开关/表/库/scope/UI/源文件写。

## Task3 真实链及冻结回归

新真实OAuth verifier使用CRLF源和普通非admin writer实际预览/创建，两种提示写法、块描述、原body和期望label/assignee/ref核对；read只能旧title/body-only，显式元数据仍需write。真实header修改使旧确认409，201后撤权仍503未知、不得自动重试；HEAD/CSRF/Origin/单元/归档/退出及重新启动/refs保留。解析不额外请求。

冻结源码后串行新专项/相关模板全链/全服务/tsc-build/工作台，新native及OAuth、旧templates/forms/markdown/metadata/config；OAuth期间不重建dist。失败日志、全部历史证据及根browser原字节保全，精确停止本批实例。

## Task4 交付

契约说明支持边界、原生与有效投影、source revision不是CAS、写后未知及A/C待办；证据真实满足后再考虑计数（兼容修复本身不虚增业务能力，仍82）。仅本地提交，不push/main/部署/启用；完整模板管理/高级表单/其它F域仍由B继续承担，非作者及生产PENDING。
