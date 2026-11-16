# Issue模板：有效选择器配置只读

> 2026-11-16补充：[候选目录完整有界源快照](backend-issue-template-sources.md)已交付为管理前置，独立默认关闭；不改变本接口有效投影，不等于模板/配置创建编辑删除，业务完成数仍93。


F08新增一个限定后端能力：读取原生有效的空白Issue与联系入口配置。不是模板源树审计、完整配置管理、新UI或创建权限规则。[计划](plans/2026-11-14-issue-template-config.md)。

## 开关与接口

`WEB_ISSUE_TEMPLATE_CONFIG_ENABLED=false`，严格true/false，开启依赖 `WEB_ISSUE_TEMPLATES_ENABLED=true`。不启用forms、普通创建、元数据写或其它旧开关；原四OAuth scope不变，不改真实.env。

`GET/HEAD /api/portal/v1/repos/:id/issue-template-config`：当前登录及仓库read、Issue单元明确true，归档可读；正整数id，无query/正文/transfer-encoding，`Cache-Control: no-store, private`，HEAD无响应正文。未登录401，关闭503，已登录Demo422。其它旧模板/表单/创建接口契约不变。

成功形状：

```json
{
  "blankIssuesEnabled": false,
  "contactLinks": [{"name":"Support","url":"https://example.invalid/help","about":"Authored link"}],
  "revision": "<opaque SHA256>",
  "complete": true,
  "nonAtomic": true
}
```

只使用原生 `/issue_config` 和 `/issue_config/validate`；不读取Git内容、不本地解析YAML、不拼接目录/组织默认，不请求联系URL。每次两轮validate/config/validate，共6固定原生GET，另有多次当前身份/仓库核验。不提供客户端ref或来源覆盖。

## 严格有效配置与错误

每轮原生validation须完整 `{valid:boolean,message:string}`。valid=false整请求422 `ISSUE_TEMPLATE_CONFIG_INVALID`，不返回默认配置/部分链接，不回显原生诊断/源内容；valid=true要求空message。有效配置须完整boolean及contact_links数组；返回JSON未知/缺失字段、坏类型、无效UTF8/JSON或非200为502（上游授权等既有错误保留），容量413，不转换字符串/缺失值、不截断。

- 每原生回包≤131072字节；validation message≤16384字节，允许诊断CR/LF/tab但不返回原文。
- 联系入口完整列表≤20，保留原顺序和重复，不擅自去重。
- name≤256、about≤2048、url≤2048 UTF8字节；name非空白，name/about禁止控制字符及非法Unicode；about允许空但不支持换行。
- URL仅显式绝对HTTP(S)、有hostname，无凭据（含空userinfo）、原始控制/ASCII空格/反斜杠、前后空白，以及percent-encoded ASCII控制/DEL/反斜杠；不支持相对/协议相对/javascript/data/FTP等。危险URL整请求422，无部分结果。不标准化/重写作者字符串。

这不是域名可信名单或内容安全认证：HTTP、localhost、内网地址及作者HTML形状文本可作为**不可信数据**返回。A只能安全文本展示，联系入口须用户显式点击，不能自动跳转、fetch、预览/嵌入或把name/about当HTML。服务不请求这些URL，因此不产生该路径的服务端SSRF；不承诺用户点击后的目标可信。没有新UI验收。

`complete`仅指当前收到的有效原生配置与完整有界联系列表，**不是Git源文件完整性或严格YAML schema审计**。未知源字段会被原生丢弃且validate=true，门户无法从有效响应恢复它们；其它目录/组织fallback与全部扩展名优先级不在本次保证内。

## 当前授权与版本边界

固定派发身份与独立刷新的actor/token/精确支持grant均绑定初始值；每原生请求前后及最终核验当前仓库身份/owner/name/visibility/archive/defaultBranch/Issue单元及read权限。迟撤权404、身份变化401/不支持grant403、单元关闭422，配置或分支/仓库状态变化409；不返回旧私有配置或假空成功。

两轮投影配置必须相同；opaque revision绑定actor/token/exact grant摘要、仓库/owner/root/visibility/archive、默认分支和有效配置。scope顺序不影响revision。revision不是源文件SHA/原子锁，不可用于配置写入或创建确认，也不与旧template/form revision互换。

多次观察仍非事务/原子隐私快照，无CAS、ABA检测、持久幂等或最后核验后变化保证；配置改变再恢复、原生fallback/忽略源字段可能不可见。6资源GET之外授权调用较多，无整体deadline/全站并发速率或生产容量签收，不自动轮询。

## 原生实测边界

全新隔离Gitea 28.2.0：

- 缺配置文件：GET200 `{blank_issues_enabled:true,contact_links:[]}`，validate200 valid=true；不是404。
- 真实config.yaml false+contact：原生chooser含三个模板入口及外部联系入口，没有普通空白入口；浏览器未跟随外链。
- **blank=false后普通原生REST创建仍201**。它是选择器/工作流设置，不是授权或全局禁止Issue创建；旧普通/表单/元数据创建接口不被本次追溯限制。
- 坏YAML、字符串"false"：读取200默认true/[]，validate=false。本接口不会把这个fallback当有效成功。
- javascript联系URL仍原生validate=true；门户须独立限制导航协议。
- 未知源字段原生忽略且validate=true；同时存在这次fixture的`.gitea/ISSUE_TEMPLATE/config.yaml`及config.yml时，返回yaml那份。只描述该fixture，不推断所有目录/组织优先级。
- 归档和关闭Issue单元后原生两路径仍200，门户独立单元守卫；真实私有read撤权后两路径404。

## 交付范围

[回执](evidence/2026-11-14-issue-template-config.md)。新增1限定读取能力，累计62个能力/修复子项，不是62完整包或F08/全B完成；仅本地提交，不push/合main/部署/启用。

完整模板配置创建/编辑/删除/来源审计、联系入口新UI、完整表单条件/规则/管理、CRLF frontmatter、可靠依赖写/子任务/重复/批量/高级Issue、其它F01–F27域以及A/C非作者/容量/生产验收仍缺。学校SSO继续排除。
