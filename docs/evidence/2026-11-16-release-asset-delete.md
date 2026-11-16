# Release 单附件删除与组织自退出原生门禁回执（2026-11-16）

## 范围与验收

- 基线`d7c134b`；冻结受测源码`6a00611a802b10b5463177d2d65e3dfa07514401`。18新增专项、181相关、2980全服务、TypeScript/构建、工作台4和八条冻结native/OAuth链全部通过。805源码/4113旧证据逐字节保全，旧浏览器报告恢复。92→93 ONE限定业务能力，不是93完整包、完整F18/全B或非作者/生产签收。
- [删除契约](../backend-release-asset-delete.md) / [计划](../plans/2026-11-16-release-asset-delete.md) / [归档](release-asset-delete-20261116/README.md) / [summary](release-asset-delete-20261116/summary.json) / [runs](release-asset-delete-20261116/runs.json)。八链：新删除原生4、组织自退出原生6、新删除OAuth6、旧更名4/上传4/附件读取4、旧管理UI7（外层原生6+UI7共13）、旧本人组织读取9（外层原生6）。

## 新业务及真实证据

1. 独立默认关闭，沿原四scope，目标repo/Release/asset及删除意图、actor/token/grant/完整快照绑定revision；confirm/nonAtomic/irreversible都必须true。两轮预验→一次DELETE→204→完整剩余快照/终授权/ID-only审计。保持其它附件、Release/tag，不读字节，不自动重发/上传/补偿；100完整目录与101整拒、坏metadata/HTTP/授权/会话/故障边界由专项验证。
2. 新真实OAuth6组、没有SQL业务种子或伪造业务响应：非admin writer对正式和草稿附件2次成功删除并分别审计，跨actor/目标确认409；实际归档/单元/降级/撤权拒绝。HTTP接口预检末轮实际撤权无DELETE；原生DELETE返回204后立刻实际撤权，门户503未知，owner独立读取确认已经删除，再授权后旧revision不重放。共3次真实撤权、3次产品DELETE（2成功审计+1未知），2934次产品原生请求，产品无附件字节读取。
3. 剩余完整19附件metadata、Release及固定tag、无关Issue原始字段、PR内容/稳定ID/两端仓库-ref-SHA与全部refs保持。额外原生门禁/夹具另验选中UUID读取404、剩余非UTF8字节保持，不冒称产品删除会下载所有文件。审计只成功2条ID事件，未知删除没有伪装成功回执。详见[OAuth](release-asset-delete-20261116/oauth-final.json)与[原生](release-asset-delete-20261116/native-delete.json)。

## 独立缺口与失败保留

- [组织自退出](../backend-organization-self-exit.md)原生API门禁6组：普通member无论旧read或已批准write组织grant，team/org自行DELETE都403，资格未变；唯一owner两路500但夹具仍为owner，不能据此保证生产安全拒绝；明确增设第二owner后，其自行退出204并移除所属团队。**不交付/不计数，不用owner后台凭据或“请求管理员移除”替代普通成员自行退出。** 等价原生路径/上游方案尚未穷尽。证据是scoped PAT原生探测，不是自退出的真实OAuth产品验收。
- RED：删除函数/路由尚缺。组织首轮门禁误以为产品adapter保留原生403状态；实际私密映射404，修正native固定origin有界HTTP记录原状态，不改产品隐藏语义。首次删除OAuth比较完整嵌套repo对象，遇到原生open_pr_counter/updated_at合法变化；改为精确PR内容/ID/两端仓库/分支/SHA和完整refs核验，未放宽产品数据/权限不变量。保留所有原始日志及completed=false报告；探索不替代最终冻结重跑。

## 安全与交付边界

原生忽略If-Match、归档仍允许DELETE，门户守卫非CAS/原子撤权或发布隔离；回读只能发现部分竞态，不能冻结确认时字节或防ABA。删除不可在门户undelete，不是安全擦除/副本缓存与备份销毁。无持久HTTP幂等/整体deadline/全局限流/生产负载保证；2MiB元数据单测不是实际大文件负载。附件替换/续传/完整签名扫描、新UI、非作者/生产、F14和其它F域仍待，学校SSO排除。

原生新路径只在隔离夹具；[清理回执](release-asset-delete-20261116/cleanup.json)验证本批进程及端口关闭，无强停旧服务。归档仅虚构JSON/日志/脚本/hash，没有数据库/env/ini/密码/session header；文本秘密扫描不是普遍证明。SHA/Git索引原字节及文档链接复核，不改旧证据。仅本地提交，未push/main/部署/启用或真实配置数据库操作，生产feature批准不扩张；全B目标active。

首轮冻结另发现旧组织读取verifier还假设POST /orgs不存在而期望404；现有获批组织管理路由已交付、该read-only profile默认关闭，正确为503 ORGANIZATION_WRITE_DISABLED。修正旧门禁为精确503/code，保留不存在的顶层POST /teams为404并强化原生零写断言；原产品开关/授权未修改。保留原失败报告、旧冻结manifest和全部日志，重新冻结后所有最终门禁完整重跑，不复用旧通过结果。
