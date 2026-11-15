# Issue form presentation attributes implementation plan

**Goal:** 推进F08模板兼容缺口，支持原生textarea render和dropdown default的经核验子集，贯穿目录、预览、普通提交与元数据提交；不将其当完整表单/模板管理完成。

**Architecture:** 新独立默认关闭WEB_ISSUE_FORM_PRESENTATION_ENABLED依赖forms/templates，不隐式启用提交。原生模板唯一来源，旧原始结构revision保留；显式布尔policy传入forms、preview及两种submit，避免某条链路绕开开关。textarea只生成Markdown围栏，不执行代码；dropdown default只返回建议，仍需要显式答案。

**Assumptions:** 连续开发已批准，不再逐方案确认、不委派。学校SSO排除；只本地提交，不push/合main/部署，不改真实.env/旧服务/业务库或新增资源/scope。前轮d11f367仅核验原生热力图NO_GO，累计仍60，历史证据基线2014。

## 1. 原生门禁 → verify: 经核验的字段/默认行为

- 新scripts/verify-issue-form-presentation-gate.ts及harness native-only注册，复用全新form fixture，原四scope，私有仓库真实read成员。
- 真实模板Git提交包含textarea render、单选和多选dropdown default，读取原生JSON；原生UI只读确认默认选择/输入，不从schema猜测规则。记录不支持/畸形值是否原生校验，不将200当有效结构。
- refs在fixture建好后冻结；原生读取不得创建Issue/改变refs；归档/关闭单元/真实撤权记录。产品保持独立单元/授权守卫。

## 2. 红测试 → verify: 旧行为和新属性明确隔离

- server/issue-form-presentation.test.ts新专项复用现有测试fixture，不扩大共享测试helper。覆盖严格依赖/默认off、无新属性时旧结构/正文相同、on/off所有链路、显式默认提示但无隐式答案、render语法/容量、闭合围栏注入、CRLF/反引号/波浪线原文保留、隐藏字段仍校验但不输出、旧未知属性仍拒绝、revision包含属性及最后变化拒绝。
- 普通submit仍read+title/body单POST；元数据submit仍当前write+五字段单POST；预览无写，失败前无派发，201后真实撤权/模板改变仍未知503、不重试补偿。

## 3. 最小实现 → verify: 先红后绿

- shared/issue-forms.ts仅新增textarea render及dropdown默认索引的可选类型字段，不请求新属性的旧形状不变。
- server/issue-forms.ts只在policy开启接受经核验属性；render为有界安全语言标记，不允许换行/HTML/围栏字符。围栏长度大于答案内所有反引号连续段且至少3，完整答案保留，结果仍原32768字节限制；不用执行器/解析器/额外依赖。
- 原生default使用经核验数字索引，必须在options内、安全整数，不把false/null/string转换为0。是否多选也不隐式提交；所有required/显示规则保持。
- issue-form-submit.ts、template-metadata.ts及issue-templates-routes.ts传递同一policy到所有重读/预览/写后核验；.env.example增加false说明，不修改旧开关/范围。

## 4. 冻结与真实回归 → verify: 无伪造产品验收

- 新真实OAuth模式：owner/write和read member、同一原生属性投影及显式预览/普通创建/元数据创建；实际修改render/default使旧revision409、真实写后撤权未知503且保留单次创建；严格HTTP/权限/单元/归档/logout/旧375px工作台兼容。无mock返回或直写业务行。
- 源码本地提交冻结后：新专项＋旧全部模板链路、全服务基线1349、types/build、native/new OAuth、旧forms/submit/metadata真实OAuth、工作台4。CPU重测与native建仓不并行，build先于浏览器。
- 保留全部原始失败/成功报告与日志；2014历史证据SHA备份/覆盖输出另存/恢复，源SHA、raw archive/-text/SHA256SUMS/Git index字节核验/凭据扫描/清理。只新增1限定兼容能力，不按字段/测试/接口数计数，完整规则/配置/更多元数据/模板管理/CRLF frontmatter/可靠依赖/其它F域和非作者/生产继续保留。
