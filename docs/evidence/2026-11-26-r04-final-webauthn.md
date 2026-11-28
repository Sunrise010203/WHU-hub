# R04 原生61e5f31 WebAuthn 成功链与失败封存

2026-11-26，门户基线`407365d`，原生clean`61e5f31cfbb60958297bc0d7c5305d97a3e23c29`、46补丁和既有binary/static不改。新独立DB370、两个普通非管理员账号、原生localhost:4860与实际双门户4861/4862，原四scope真实OAuth在MFA注册前完成。此批不是完整A4签收。

## 已通过的真实链

- 实际原生页面JS注册Chromium resident/UV软件认证器，另一个普通账号不能删除目标；独立浏览器的原生JS二次验证登录新增一个会话族并推进counter。
- 注册错误origin/challenge拒绝并消费挑战；二次验证与passkey均拒绝错误origin/challenge/签名/RP hash/counter。必要的测试私钥重签隔离服务端检查，不把签名本身失效当origin/RP验证。
- 二次验证错误后挑战消费；passkey拒绝错误输入后允许正确签名重试，这是原生实际契约，不伪称所有失败均消费挑战。成功后同context或另一个pending context的精确重放不能新增登录。
- 实际原生页面JS无密码passkey登录；真实native重启后再签名登录。可见modal确认删除后，删除前准备的签名断言及删除后新passkey挑战均403；其它账号/原生会话不误注销，独立密码登录恢复。
- 本库只成功创建/删除一把主链key，actor为第二个普通账号；没有沿用旧runtime的失败key或第三账号。

## 必须保留的失败

| 执行 | 实际结果 | 不能推导的结论 |
| --- | --- | --- |
| `verify-counterless` | request_register200，合法标准none-attestation零counter注册POST500；native `no webauthnName`，没有credential提交 | 不能称零counter验证通过，不能将其简单归为夹具问题 |
| `verify-counterless-idle` | 等待networkidle因原生后台轮询超时，exit1；未再次执行注册 | 等待、sleep或禁用后台请求不是修复 |

后台notifications/stopwatches响应与注册相邻只提供线索，不单凭日志排序认定根因。随后独立源码的真实SQLite双Read/迟到Release确定性测试复现旧只读快照覆盖新挑战，见[0047修复与新候选回归](2026-11-26-r04-readonly-release.md)。本库已成功的注册/删除没有被盲重放。

## 原件、边界与后续

ignored `.runtime/r04-final-webauthn-20261126`保存上述请求、软件key和失败原件；[SHA索引](r04-final-webauthn-20261126-artifacts.csv)只列可公开制品，DB/认证对象/私钥/签名留private。23旧索引2140制品、1097产品源逐项保全；未入旧索引的本库168个原始文件另有新批次哈希保全回执。公开日志去敏时原始字节私有保留。

改进扫描实际收集128个私有值，包括此前仅PEM收集器会漏掉的一行base64 privateKey/signature、clientDataJSON、authenticatorData、challenge、cookie及OAuth材料，并检查解码协议字节；公开文本与5个门户DB零命中。不是完整凭据审计、Windows ACL或实体硬件签收；先前17值的旧批次扫描不被追溯扩称完整。

本批未另跑门户4474/类型/build或完整native包，不借用新候选的门禁冒充父候选本批重跑。当前父库全部自建进程已停；原native/source/binary/static保留。全B仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，R04.1继续进行；未push main、部署生产或代签A/C。
