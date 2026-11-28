# Markdown模板CRLF语义兼容验证回执

2026-11-15执行，2026-11-16恢复后核对并归档。**兼容修复，累计仍82，不新增能力计数；不代表F08或全B完成。**

- 基线aa68aae，计划8e58765，初版1fe2a6f（已被反例推翻），产品修正aebaa42，最终冻结 **93b51fd9e2f2547951f03c70feba64c497cb4d3d**。
- [契约](../backend-template-crlf.md) / [计划及自审修订](../plans/2026-11-15-template-crlf.md) / [摘要（已归档，见索引）](large-artifacts-20261116.csv) / [真实运行映射](template-crlf-20261115/runs.json) / [SHA256](template-crlf-20261115/SHA256SUMS)。
- 相对基线新增38服务测试；最终187/187相关、2449/2449全服务、tsc/build、工作台4/4通过。757源码SHA、3321历史证据逐字保全，工作台生成报告后根browser旧报告已恢复。
- 全部最终真实链在同一冻结源码下串行运行：原生3组、新CRLF四scope OAuth11组、旧templates4/forms5/Markdown8/metadata7/config6。JSON均completed=true，原始报告、日志和实例映射归档；不是把初版绿灯当最终结果。OAuth期间没有重新构建dist。

## 实际覆盖

全新私仓真实提交CRLF标量/序列提示与块描述；独立读取源、原生未解析fallback及门户有效投影。门户正确提供name/about/title/labels/assignees/ref和原字节CRLF正文，不写源文件。合法LF外层模板的正文是CRLF头示例时仍保持原生投影、不二次解析。源读取过程中实际撤权404、修改头409，整请求拒绝、不回传部分提示。

真实read成员仍可沿旧title/body-only规则创建普通Issue且不自动附加模板元数据；当前非admin writer显式预览确认后，两格式元数据各一次原生POST。真实header-only变更使旧确认409，候选标签/表单源变化也需重新确认。真实201后撤权仍503未知，已创建Issue保留、不重试、不补偿。归档/Issue单元/write降级/CSRF/Origin/HEAD/退出/跨actor、重启、原Issue与refs及ID-only审计守卫均保留。

单元另覆盖源JSON严格UTF8/type/path/base64/size/Git blob SHA、默认分支变化、双轮源变化、固定及独立刷新actor/token/grant、缺失结束头/重复key/tag/alias/多文档/非文本/控制字符/容量限制。它们不冒充真实OAuth注入的身份分离或生产并发验收。

## 失败、反例及修正保留

- 初始RED为缺模块导致一个测试文件失败，不称全部断言已执行失败；集成RED为2失败、3旧守卫通过。
- 首次相关164/165：旧测试仍要求返回完整未解析CRLF源，随有意语义修复更新；不是放宽授权。初版171相关/2433服务及10组OAuth绿灯仍保留，但不能交付。
- 自审新增实际产品缺陷反例（先单测复现，后真实OAuth验证）：LF外层name Bug的CRLF示例正文被再次解析为Inner example。修订为读取并校验完整源，只有源等于原生content才解析；此前冻结流程由源码SHA变化准确停止，保留stop记录。
- 源证明初跑60/61：新fixture对rows=null误用find，修正fixture后扩展通过，不修改产品错误处理。
- 产品修正后旧Markdown链完成4组，随后旧“CRLF不解析”断言失败。保留失败JSON/日志；改为分别断言原生完整CRLF源、门户正确正文/描述/提示和源未改写，旧显式正文回显/四次创建/未知守卫不变。提交93b51fd后重新冻结并完整重跑全部最终链，最终Markdown8组通过。

## 容量、依赖、清理与剩余

新固定生产依赖yaml@2.9.1及ISC通知；仅根依赖与新包lock变化，无其它包升级。本工作树独立npm ci及当日audit零已报漏洞（非安全保证）；原node_modules旧目标未安装/删除，旧junction保存在本批runtime，根junction只指向新独立runtime。安装日志保留既有esbuild postinstall未批准警告，最终构建已通过。

源候选每轮额外GET一次，单目录两轮最多100次另授权；新OAuth整链实际221次候选源GET，**不是单请求/完整提交预算**。128KiB源证明JSON、完整CRLF源32KiB及旧完整响应256KiB整拒；特殊LF示例候选也受证明容量门禁。source SHA/revision不是CAS，两轮不是全局原子快照，无ABA/最终观察后窗口消除、整体deadline或生产容量承诺。

恢复后精确核对17个本批隔离实例路径均无Gitea子进程，4480/4580/4180无监听；未强停任何进程或旧服务。只归档报告/日志，不归档实际env、ini、数据库、密码或会话头；文本凭据模式扫描零命中，不冒称普遍秘密证明。

未支持YAML构造、完整模板/配置管理、高级表单/更多元数据、可靠依赖写/高级Issue及其它F域仍缺；A/C非作者、UI和生产签收PENDING。学校SSO排除，仅本地提交，不push/main/部署/启用，长期全B目标active。
