# 2026-11-14 Issue表单展示属性兼容回执

基线`d11f367`，分支`codex/b-issue-form-presentation-20261114`，冻结源码`bbcbb7c2949948aae7dfd037a17f35b0d2092487`。新增**1限定兼容能力，60→61**，不是61完整工作包、F08或全B完成。[契约](../backend-issue-form-presentation.md)、[计划](../plans/2026-11-14-issue-form-presentation.md)、[汇总/实例](issue-form-presentation-20261114/summary.json)。仅作者本地隔离验证，未push/合main/部署/生产启用。

## 交付

- 新严格默认false `WEB_ISSUE_FORM_PRESENTATION_ENABLED`依赖forms/templates，不启提交/元数据写。原四scope、原路径/权限/审计/HTTP/旧summary不变，无新前端/业务表/缓存/执行器或依赖。
- textarea原生render投影为可选render，安全ASCII语言标记1..64字节；显式答案输出大于全部连续反引号段的围栏，CRLF/HTML形状/波浪线等正文原文保留，不执行代码。无render仍原作者Markdown，无属性不改旧目录/预览形状。
- dropdown原生default投影为可选defaultIndex，仅options范围内零基安全整数，单/多选均只一个索引。只作建议，required仍需明确答案，不隐式提交源value/default，不放行类型转换/数组/未知属性。
- 统一policy贯穿目录、预览、read普通title/body提交与当前write元数据五字段提交，包括两种写后重读；属性纳入旧完整canonical revision。写后未知503保留可能创建结果、不重试/认领/补写/删除补偿；无事务/CAS/持久幂等或原子撤权保证。

## 红绿、原生及冻结验证

| 检查 | 原始证据 |
|---|---|
| 先红 | [red.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-form-presentation-20261114/red.log)：14项中12失败、2旧边界已过（无新属性兼容/关开关拒绝），不伪称14全红 |
| 首绿 | [green-first.log](issue-form-presentation-20261114/green-first.log)：14通过 |
| 专项 | [specialized-first.log](issue-form-presentation-20261114/specialized-first.log)、[冻结专项](issue-form-presentation-20261114/specialized-frozen.log)：104＝14新＋90旧模板/表单/两种提交/Markdown/身份守卫，通过 |
| 完整服务 | [services-frozen.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-form-presentation-20261114/services-frozen.log)：1363＝1349＋14，通过 |
| 类型初轮失败 | [types-first.log](issue-form-presentation-20261114/types-first.log)：native UI locator元素类型与两处implicit any；修正声明，未忽略诊断 |
| 类型通过 | [types-2.log](issue-form-presentation-20261114/types-2.log)、[types-3.log](issue-form-presentation-20261114/types-3.log)、[冻结类型](issue-form-presentation-20261114/types-frozen.log)为空且命令成功 |
| 构建 | [build-first.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-form-presentation-20261114/build-first.log)、[build-frozen.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-form-presentation-20261114/build-frozen.log)通过，无依赖更新 |
| 原生初探 | [native-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-form-presentation-20261114/native-first.json)，实例1794649794415，3组执行完；当时短template路径实际打开普通空表单，**没有证明默认选择UI**，不改写该报告 |
| 修正UI探测 | [native-ui.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-form-presentation-20261114/native-ui.json)，实例1794649910865，3组；按原生chooser给出的完整编码链接进入后真实字段和默认值可见 |
| OAuth首轮 | [oauth-first.json](issue-form-presentation-20261114/oauth-first.json)，实例1794650365881，7组通过 |
| 冻结原生 | [native-frozen.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-form-presentation-20261114/native-frozen.json)，实例1794650532733，3组通过，已含实际表单字段/默认值断言 |
| 冻结OAuth | [oauth-frozen.json](issue-form-presentation-20261114/oauth-frozen.json)，实例1794650585293，7组通过，无mock返回/直写业务行 |
| 旧OAuth兼容 | [forms5](issue-form-presentation-20261114/legacy-forms.json)、[submit5](issue-form-presentation-20261114/legacy-submit.json)、[metadata7](issue-form-presentation-20261114/legacy-metadata.json)，分别实例1794650646985/1794650690590/1794650739985，均通过；新开关未启用 |
| 旧工作台 | [browser-frozen.log](issue-form-presentation-20261114/browser-frozen.log)，4通过；新OAuth内375px截图是加载中旧壳层，仅入口可达，不证明新仓库已加载或新表单UI验收 |

CPU全服务验证完成后才跑冻结原生建仓；构建先于浏览器。native-only与真实四scope OAuth scope标签分开，不把CLI令牌探测当产品OAuth验收。新功能没有新增UI，旧工作台回归不替代A签收。

## 实际原生事实与故障边界

1. 原生JSON返回textarea render=shell、单选default=1、多选default=0；原生实际表单隐藏值分别为1/0，不能把widget焦点selected状态当多选的active集合。字段来源为原生模板，不做第二套YAML解析器。
2. native default为数组/负数/null/string均导致该fixture模板被丢弃，原生返回200/null。门户只能验证收到的目录；不能用complete证明Git源树没有损坏/原生忽略的模板。服务专项的畸形default502是对收到坏行的守卫，不冒称实际native会返回该坏行。
3. 原生归档/关闭Issue单元后目录仍200；门户独立拒绝关闭单元，并阻止归档写入；归档read预览继续允许。实际read成员撤销后私有目录404，owner仍可读。
4. 新OAuth真实read成员普通创建仅title/body，源bug/owner/ref提示未应用；提升为write后元数据创建同一围栏正文，bug/owner/refs/heads/main完整原生回读，单POST五字段。两条成功各一条，成功审计仅旧ID-only事件。
5. 删除required severity/platforms显式答案，两类预览/提交均400且零额外派发。原生Git真实编辑render/default后旧普通/元数据proof409，fresh读取新render=text/defaultIndex=0；只有该fixture编辑改变refs，产品不改Git。
6. 两条新提交链路分别在真实native201后由独立fixture API撤权，均未知503、各保留**恰好一条**新Issue，不重试/认领/回滚；重新授权后可fresh读取。冻结新OAuth共4次产品原生POST＝2完成＋2未知、成功审计2条；首轮另4次，旧submit/metadata兼容也有其既有写，不能把整个批次称零写或只4次写。
7. 安全围栏/类型/UTF8/容量、隐藏required字段、旧无属性兼容、属性迟变、HTTP/CSRF/session守卫由新专项与旧身份/模板测试覆盖。围栏导致正文超限仍413不截断；无整体deadline、生产容量或非作者签收。

## 字节保全与交接

[source-manifest.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-form-presentation-20261114/source-manifest.json)639源码冻结后SHA相同。[history-before.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-form-presentation-20261114/history-before.json)记录运行前2014历史证据；工作台覆盖输出另存后[2014文件逐字恢复](issue-form-presentation-20261114/history-restored.json)。49个本轮归档文件加本回执，原生初探/UI修正/类型失败和所有成功日志/报告/截图都保留，不覆写旧失败。

[SHA256SUMS](issue-form-presentation-20261114/SHA256SUMS)、-text属性和Git index原始字节比对保全归档；[凭据模式扫描](issue-form-presentation-20261114/credential-scan.json)文字无命中，PNG不在自动扫描范围，不是通用无秘密保证。[清理](issue-form-presentation-20261114/cleanup.json)确认八个本批Gitea进程及4580/4480/4288监听关闭，未停止现有服务、改真实.env/业务库或启用生产。

完整表单条件/规则/配置、其它元数据/模板管理、CRLF frontmatter、可靠依赖写/子任务/重复/批量/高级治理、新UI/非作者/容量/生产和其它F域/全B仍缺。前轮贡献热力图直接包装NO_GO不因此解决完整贡献展示；学校SSO排除，原总目标不缩减。
