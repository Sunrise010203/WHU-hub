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

## 自审修订：证明是完整源文件，而不是已解析模板的正文（2026-11-15）

初版1fe2a6f的171相关/2433服务和初始OAuth8组通过，但覆盖审查发现反例：原生已解析的LF模板，其正文可以是CRLF frontmatter示例。初版会把正文再次剥头，新增真实失败测试得到模板name从Bug误变Inner example。因此上文“只凭响应content、不增加请求”的选择撤回，初版不作为最终交付。冻结流水线的源码SHA检查会因新增反例停止，保留对应日志，不把旧绿灯冒充修复后验收。

修订：仅对正文精确以`---\r\n`开头的Markdown候选，在每轮完整原生观察中读取同仓库/同默认分支/同文件contents，前后复核权限、actor/token/grant/Issue单元和默认分支。路径先沿旧目录严格验证；只接受type=file、精确path、200严格UTF8 JSON、规范base64、实际size及Git blob SHA。完整source必须等于原生content才修复；源文件为已解析LF头且实际以该body结尾则保留原生投影，否则409变化，不猜测或用fallback外观代替源证明。

候选source SHA进入双轮观察及提交revision（没有候选时旧revision形状不变）；额外GET每轮每候选1次，单目录最多100次另授权。候选contents JSON上限128KiB，完整待修复CRLF源仍32KiB，完整输出256KiB；不承诺巨型LF源在候选证明路径也无新容量门禁。仍没有全局原子快照、ABA隔离、整体deadline或生产容量承诺。两种源观察/源变化/畸形或失权整目录拒绝；不返回部分结果、不写源文件。添加LF外层+CRLF正文、源码不匹配/损坏/别名/源读取中撤权/两轮源变化的专项及真实OAuth反例验证，重新冻结重跑全部。

## 执行结果（2026-11-16归档）

产品修正aebaa42后发现旧Markdown verifier仍断言“CRLF不解析”，保留失败并在93b51fd加强为原生fallback/门户有效投影/源未写三方面独立断言。最终重新冻结，同一源码下187相关、2449服务、类型构建、工作台4、原生3、新OAuth11和五条旧链4/5/8/7/6均通过；757源码及3321历史证据逐字保全，根browser恢复，17本批实例均关闭且未停旧服务。[完整回执](../evidence/2026-11-15-template-crlf.md)。Task1–4的本次限定兼容修复完成，累计仍82不加能力计数；上文初始“无额外GET”方案以自审修订和最终契约为准。仅本地提交，不push/main/部署/启用，学校SSO排除，非作者/生产PENDING，长期全B目标active。
