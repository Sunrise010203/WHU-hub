# Issue模板多行描述兼容修复

**Goal:** 合法的原生多行描述不再使整个模板目录和已有应用链失败；不新增模板解析器、产品API、权限、写入或新UI。

**Architecture:** 模板源文件编辑已有通用Git新分支写入契约，本批不重复包装、不把有效配置revision当源SHA。只把既有目录的about校验由单行改为有界多行文本，原样保留LF/CRLF/tab；名称、标题、ref及路径仍单行。CRLF frontmatter若原生不识别，原文照常作为正文，不推断labels/assignees/ref。

**Tech Stack:** TypeScript/Fastify、Node test、Gitea28.2.0、真实OAuth/Playwright。

用户已要求直接开发、不重复方案审批；执行writing-plans/executing-plans流程，不委派子代理。

## 1. 基线与原生事实
- 基线ff4f357；先保全2197历史证据文件原字节，新建本地codex分支，不push/合main/部署。
- 在已有一次性模板fixture中增加LF YAML块描述和CRLF表单描述。原生目录与源字节/metadata独立核对；产品修改前保留真实OAuth失败日志。

## 2. 红测试与最小修复
- 测试Markdown/form的LF、CRLF、tab与HTML/URL形状描述按原文投影；合法描述不触发任何资源访问。
- 2048 UTF8字节边界、不合规控制字符/损坏Unicode/类型仍整请求拒绝，不截断；名称/标题/ref仍拒换行。
- 描述变化仍改变revision，两轮变化仍409；Markdown显式预览/提交与form预览不应用隐式元数据。
- 仅about一处改成multiline=true；修改旧CRLF失败断言为原文保留断言，不重写历史证据。

## 3. 验证与交付
- 专项、全量服务、tsc/build；冻结源码后重跑真实原生与四scope OAuth完整Markdown链、旧forms/metadata/config及工作台。
- 真实201后撤权保持未知503且结果保留；只fixture编辑模板，产品不修改源文件/refs，不添加写能力。
- 原始失败日志保留；历史证据恢复SHA核验，新archive -text/SHA256SUMS/Git索引字节一致及凭据模式扫描。
- 契约/台账交接：只计缺陷修复，不增加63限定能力计数；完整CRLF语义/模板管理及全B仍未完成。
