# Issue template configuration implementation plan

**Goal:** 推进F08模板配置缺口，读取并验证当前原生空白Issue及contact links配置；不给旧创建路径偷偷增加“授权”语义，不把只读配置当模板管理/全F08完成。

**Architecture:** 原生issue_config及issue_config/validate是唯一数据源，门禁先核实实际响应与默认/损坏/优先级。独立默认false WEB_ISSUE_TEMPLATE_CONFIG_ENABLED依赖templates，新增GET/HEAD issue-template-config路径；两轮验证/配置/验证及完整当前资格复核，错误不返回默认或部分配置。无本地YAML解析、source拼接、额外资源/scope/UI/写。

**Assumptions:** 已批准自主连续开发、不逐方案审批、不委派，学校SSO排除；只本地提交，不push/合main/部署/启用，不改真实.env/旧服务/业务库。基线0a91fa7累计61限定子项，历史证据2064，完整F01–F27范围保留。

## 1. 原生门禁 → verify: 当前接口真实配置语义

- scripts/verify-issue-template-config-gate.ts及verify-collaboration.ts native-only注册，原四scope、全新私有仓库/read成员。保存完整当前Swagger两路径/引用定义。
- 无文件、config.yml及config.yaml优先级、blank false/true、contact links、坏YAML/坏类型/未知字段/危险协议的真实GET/validate响应；不将native200默认fallback当有效配置。
- 原生chooser只读取，不跟随外部链接；验证blank false不等于阻止API普通创建。fixture造一条Issue与Git配置编辑单独计；冻结后目录读取不改变refs/Issue集合。
- 归档/关闭Issue单元/实际私库撤权行为记录，不能把native忽略单元当产品准入。

## 2. 先红测试及最小实现 → verify: 独立只读、有界及最终授权

- shared/issue-template-config.ts与server/issue-template-config.ts，严格解析已核验结构，原生validate不通过整请求422且不回显原始诊断。字段类型/UTF8/JSON坏502、超限413，不把缺值当空/default。
- contact links有界完整列表，name/about/url安全文本；URL只允许显式HTTP(S)、无凭据/控制/反斜杠/前后空白，不重写、不请求，不自动跳转或嵌入。危险链接整项422不部分返回。
- 绑定固定与独立刷新actor/token/精确grant、当前repo/default branch/visibility/archive/Issue单元；原生bytes请求前后检查，两轮原生validate/config/validate共6固定GET，投影相同才返回revision/nonAtomic。未知/变化/撤权不返回假空/旧私有配置。
- issue-templates-routes.ts新增严格默认关闭开关及GET/HEAD路径，无query/正文，原有开关/创建权限及摘要/表单输出不变；.env.example增加false说明。
- 新专项先红：依赖/off、原生默认及false/contacts、严格URL/类型/容量、损坏native验证、六窗口稳定性和迟变、相同内容而验证失败、身份分离/精确grant/单位/撤权/归档、HTTP/HEAD/Demo/无写、旧templates/forms不隐式启用。

## 3. 冻结真实验收 → verify: 无mock、新旧兼容

- scripts/verify-issue-template-config-portal.ts真实四scope owner/read OAuth：默认/实际配置读取、无外链请求、实际配置Git编辑及坏config拒绝、原生200后实际撤权/分支或单元变化、旧模板摘要/表单及严格HTTP/logout。新产品零写；fixture编辑/造Issue不混作产品写。
- 源码本地提交冻结，专项＋旧全部模板链路、全服务基线1363、types/build、native/new OAuth及旧templates/forms/presentation真实OAuth、工作台4；build先于浏览器，完整CPU服务测试与native建仓不并行。
- 2064历史证据SHA备份/浏览器覆盖输出另存/恢复；保留全部失败日志/报告，不原地改写；源码SHA/raw归档/-text/SHA256SUMS/Git index字节比对、凭据扫描、监听/进程清理。

## 4. 交接 → verify: 不缩减原目标

- 契约区分native有效配置/工作流提示与授权，说明未配置/坏源/优先级/未知字段/协议及非原子、ABA/原生fallback/容量边界。不改变旧blank创建/API权利。
- 新增1限定配置读取能力，不按字段/端点/测试计数；完整配置管理、表单规则、CRLF frontmatter、子任务/重复/批量/可靠依赖、其它F域、新UI/非作者/生产继续保留。若原生路线不可验证则不伪造产品能力，记录问题并继续其它真实缺口。

## 最终固定契约

成功为blankIssuesEnabled/contactLinks/revision/complete/nonAtomic；完整有效原生配置而非源树审计。≤20联系项、name256/about2048/url2048 UTF8字节，name非空、about单行可空；每native回包131072、诊断16384字节。URL显式HTTP(S)、禁止userinfo/控制/空格/反斜杠和percent-encoded ASCII控制/DEL/反斜杠，保留作者字符串/重复/顺序，允许内网作不可信显式导航数据，不访问。

初始19项全红；追加13项独立固定/刷新身份测试共32。首次green前测试夹具可选回调导致read计数不增长、Demo缺CSRF；类型检查另发现readonly.reverse和测试headers类型，修复仅测试。所有原始失败/日志保留。没有新截图/UI验收；工作台仅既有回归。

补充复核：诊断message本身不展示，允许原生多行错误（CR/LF/tab）而非误报坏响应；加在既有测试中，先重现502/预期422失败后修复。新增能力数/测试总数不另计；初始源码b956b14、最终源码e82cee3，两轮成功/失败/manifest均保留，最终源码重新完成服务/类型构建、native/OAuth/三条旧链路及工作台验证。
