# Markdown Issue模板CRLF语义兼容

## 支持的修复

Gitea 28.2.0把完整CRLF frontmatter当普通Markdown正文，返回文件名、截断描述及空labels/assignees。门户在既有模板开关启用时，修复有界安全YAML头中的name/about/title、labels/assignees（逗号文本或文本数组）及ref；name/about必须文本，未知属性不参与授权。只匹配明确CRLF开头的候选，不将任意正文猜成元数据。没有新API、开关、scope、数据库、源文件写或UI。

正文在结束分隔符之后直接切片，保留原CRLF/Unicode与正文内的后续`---`。描述块按YAML语义解释，源字节不被修改。LF模板及form仍以原生解析结果为准；LF模板正文恰好是CRLF头示例时也不能再次剥头。

## 完整源证明与授权

**原生content开头像模板头并不能证明它是完整源文件。** 每轮完整目录观察，仅对这些候选读取同仓库/当前默认分支/精确相对路径的contents。路径先通过旧目录校验，读取前后检查当前仓库/Issue单元、会话和固定及独立刷新actor/token/精确grant；200严格UTF8 JSON、type=file、精确path、规范base64、size与Git blob SHA均须一致。不得跟随响应提供的URL或把symlink当普通源。

完整source与原生content完全相等才解析CRLF头；若完整source是LF外层模板且确实以该原生正文结尾，则保留原生投影；无法对应409，不以空提示或部分目录降级。每轮候选source SHA参与双观察比较，提交用revision仍绑定完整原生raw，另加source证明；没有候选时旧revision形状不变。文件消失/隐藏、源变化、无效结构/编码/哈希或授权变化均整请求拒绝，不返回私有部分结果。

## 容量与安全边界

- 完整待修复CRLF源（含头和正文）最多32KiB；候选contents JSON最多128KiB。已有50模板、各投影字段限额和完整响应256KiB继续适用，不截断。
- YAML仅核心数据schema，单文档、重复key/自定义tag/alias扩展拒绝；错误或未结束的明确CRLF头422 `UNSUPPORTED_ISSUE_TEMPLATE_FRONTMATTER`，非法源502，容量413，源变化409。并非完整任意YAML语法/锚点或任意模板源管理器。
- 不执行作者代码、不加载外部资源、不渲染可执行HTML。模板及描述仍是作者不可信数据；A按安全文本显示，不自动请求其中URL。
- 额外资源GET：每轮每候选一次，一次目录最多100次（两轮各50）另授权检查；零候选无新增源GET。预览/确认本身会多次读目录，不能将100误当完整提交链总预算。特殊LF候选的巨型源也受128KiB证明容量门禁，不承诺所有历史LF源无新限制。
- 两轮不是原生/源文件/权限的全局原子快照，ABA与最终观察后窗口仍在；source SHA/revision不是源分支CAS，没有整体deadline/限流或生产容量承诺。

## 应用与兼容

已解析标签/负责人/ref只是提示，不自动授予写权限。旧Markdown显式title/body-only创建仍只发送用户明确编辑的title/body（即便用户主动保留模板头也不自动剥除或附加元数据）；read可以沿旧规则创建普通Issue，但显式元数据预览/创建仍要求当前非归档write。解析后的提示经过既有真实label/assignee/branch候选及用户确认链，不接受客户端自行提供的元数据。

创建仍一次原生POST，后读/授权/模板变化可能发生在201之后；此时既有503 `ISSUE_TEMPLATE_METADATA_UNCERTAIN`保持，不假称回滚、不自动重试或补写/删除补偿。CSRF/Origin、维护、归档/Issue单元、独立actor与注销规则不变。

yaml固定为2.9.1，生产依赖及lock随源码交付；只新增该依赖，ISC通知见[许可证](licenses/yaml-ISC.txt)。本机独立npm ci，原依赖目标保留、未向旧运行目录安装；当日audit结果不是无风险承诺。无新持久状态/迁移或解析缓存，重启重新读取实际源。

## 验证及范围

[计划和自审修订](plans/2026-11-15-template-crlf.md) / [验证回执](evidence/2026-11-15-template-crlf.md)。最终冻结93b51fd：187相关、2449全服务、类型/构建、工作台4；原生3、新真实OAuth11及旧templates4/forms5/Markdown8/metadata7/config6均通过。完整模板管理/高级表单、未支持YAML构造及其它F域不因此结项；兼容修复不虚增业务能力，累计保持82。仅本地提交，不push/合main/部署/启用；学校SSO排除，A/C非作者、UI和生产容量PENDING，全B目标active。
