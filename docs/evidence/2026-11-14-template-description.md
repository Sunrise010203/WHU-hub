# 2026-11-14 Issue模板多行描述兼容修复回执

基线`ff4f357`，分支`codex/b-template-description-20261114`，冻结源码`f69eb0cbfa1cffb1edd8717016e62a5e4adcd9f1`。[契约](../backend-template-description.md)、[计划](../plans/2026-11-14-template-description.md)、[运行汇总](template-description-20261114/summary.json)。这是既有能力缺陷修复，**新增能力0，累计仍63**，不是完整模板管理、CRLF语义或F08/全B完成。仅本地提交，无push/合main/部署/生产启用。

## 根因与交付

原生Gitea28.2.0返回合法多行about（LF Markdown YAML块描述及CRLF YAML form的description），门户却用单行文本校验，导致整个目录及复用链失败。产品仅修改`text(raw.about,2048,true)`这一处参数，保留既有多行严格UTF8/C0/DEL/C1规则、2048字节与总响应限额；没有新API/flag/scope/数据库/依赖或产品原生写。

不放宽name/title/ref/label/路径；不截断、不换行归一、不抓取about中的URL或执行HTML。不新增源文件写入/解析器，不用有效配置revision充当Git源SHA。原默认关闭开关及当前授权/两轮目录/完整revision不变。

## 测试、失败与复验

| 检查 | 原始证据 |
|---|---|
| 初始测试 | [tests-red.log](template-description-20261114/tests-red.log)：12项，2安全守卫已过/10失败；其中form fixture字段误写成templates，1项是测试自身TypeError，不能当产品复现 |
| 初始类型诊断 | [types-red.log](template-description-20261114/types-red.log)：TS2339准确指出该fixture字段错误，修正测试，不忽略诊断 |
| 校正后先红 | [tests-red-corrected.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/template-description-20261114/tests-red-corrected.log)：12项，10个行为失败/2原有安全守卫通过；此时产品实现仍未改 |
| 原生先探 | [native-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/template-description-20261114/native-first.json)：5组，真实原生支持多行描述，源字节和元数据独立核对，不用mock推断原生行为 |
| 真实OAuth先红 | [oauth-red.log](template-description-20261114/oauth-red.log)、[oauth-red.json](template-description-20261114/oauth-red.json)：合法多行目录实际502、预期200，真实四scope/零产品写；报告completed=false/0通过组，没有伪造成功harness |
| 首绿 | [tests-first.log](template-description-20261114/tests-first.log)：57通过；[specialized-first.log](template-description-20261114/specialized-first.log)123通过，含12新增 |
| 追加元数据兼容 | [specialized-second.log](template-description-20261114/specialized-second.log)：124通过，另加1个两格式显式元数据应用回归；该新增是在修复后加入，不称13项全部先红 |
| 冻结专项 | [specialized-frozen.log](template-description-20261114/specialized-frozen.log)：149＝136既有＋13新增，通过，含两组固定/独立刷新身份守卫 |
| 冻结全量 | [services-frozen.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/template-description-20261114/services-frozen.log)：1447＝1434＋13通过；[types-frozen.log](template-description-20261114/types-frozen.log)空且命令成功、[build-frozen.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/template-description-20261114/build-frozen.log)通过；首次修复后类型/构建也通过 |
| 冻结原生 | [native-frozen.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/template-description-20261114/native-frozen.json)：5组通过；fixture原生创建/重复/权限行为不等于新增产品能力 |
| 修复后OAuth | [oauth-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/template-description-20261114/oauth-first.json)、[oauth-frozen.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/template-description-20261114/oauth-frozen.json)：均8组，原四scope，真实owner/read成员，未mock响应或直写业务行 |
| 旧链回归 | [forms5](template-description-20261114/legacy-forms.json)、[metadata7](template-description-20261114/legacy-metadata.json)、[config6](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/template-description-20261114/legacy-config.json)通过；普通表单/显式元数据/有效配置仍各自保留开关和权限边界 |
| 工作台 | [browser-frozen.log](template-description-20261114/browser-frozen.log)：4通过，不是新模板UI或非作者签收 |

新增13项包括：9目录描述/字节/控制符/单行字段/两轮变化/最终撤权；2 Markdown原文fallback及revision；1 form描述/预览；1两格式显式metadata应用。所有C0（除CR/LF/tab）、DEL及C1逐codepoint测试，不以类型诊断或早期502误判最终业务守卫。

## 真实行为与边界

1. native Markdown LF块描述保留多行和tab；CRLF YAML form description由原生规范化成LF。门户保留**原生投影**，不是保证原始源文件所有换行均不变。
2. 真实四scope read成员可读旧目录/Markdown目录、form结构及显式答案预览；描述HTML/URL只作文本，产品fetch只到当前Gitea origin。既有普通Issue创建仍只发送title/body，不隐式应用实际labels/assignees/ref。
3. 第一个真实目录200后，由独立fixture实际Git修改description，第二个目录200返回新值；门户整请求409且没有部分描述，fresh请求读取新描述。只有fixture改Git，产品不写模板源或refs。
4. 全CRLF Markdown frontmatter原生仍不识别。现在容量内的about/content按原生返回，frontmatter保留在正文，labels/assignees为空；真实OAuth显式preview保留全文，旧revision提交409。服务测试另验证这种原文显式创建仅一POST/title-body，没有解析或推断metadata。不能据此宣布完整CRLF语义或任意大小CRLF文件可用。
5. 修复后每次Markdown OAuth原有创建链均4次产品POST（均真实201）：3次完成，1次在201后独立fixture撤销read而返回未知503。一个Issue仍真实存在，不重试、删除补偿或同名认领，3条成功ID-only审计；不是事务/持久幂等。
6. 旧metadata回归另有既有产品创建写，forms/config只读；native/fixture另有仓库、Git、Issue和权限变更。**无新增产品写能力不等于整个批次零写**。源refs/原始Issue在应保留的各阶段按既有脚本核对。
7. 2048字节、危险控制字符/损坏Unicode、50模板/正文32KiB/总响应256KiB等既有限额未扩大；修复本身不增加原生GET。非原子、ABA/最后观察后窗口、CAS/持久幂等、整体deadline/生产容量和非作者验收仍未解决。

## 完整性与交接

[source-manifest.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/template-description-20261114/source-manifest.json)记录651个源码文件及冻结提交，最终SHA复核不变。[history-before.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/template-description-20261114/history-before.json)2197历史证据在浏览器产物另存后[恢复逐字核验](template-description-20261114/history-restored.json)。失败日志/真实红报告与成功报告分别保留，旧档案不改写成新成功。

本批48个原始archive文件加本回执，新增49个证据文件；下一轮历史基线为2246。新archive使用`-text`与[SHA256SUMS](template-description-20261114/SHA256SUMS)，显式force暂存忽略日志并检查Git index原字节；[文字凭据模式扫描](template-description-20261114/credential-scan.json)无命中（不是普遍无秘密保证）。[清理记录](template-description-20261114/cleanup.json)核验本批八个隔离Gitea子进程及4580/4480/4288监听均关闭，没有停止旧服务、操作真实业务库或启用生产。

已更新F08实际矩阵（补列既有有效选择器配置读取，仍保留完整配置管理缺口）、当前状态/路线/台账/全量原计划指引和A/C交接。完整模板源管理/源审计、CRLF frontmatter语义、更多表单规则/高级Issue及其它F域、新UI/非作者/生产仍缺；学校SSO排除，B目标继续。
