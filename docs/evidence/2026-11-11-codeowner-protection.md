# CODEOWNERS 候选作者验证（2026-11-11）

本批收尾此前被Pages P1打断的受限CODEOWNERS管理子集，不宣称全F07/签名策略/全B完成。没有新增UI、提交/推送/部署或修改真实配置；原生夹具review/merge只在新虚构仓库中，不作为产品开放审核提交的依据。

## 原生及真正OAuth

最终本轮入口 `scripts/verify-collaboration.ts --codeowner-protection-portal`，全新隔离Gitea4810/门户4811；报告 `.runtime/phase2-isolated-1794382693742/`。

- `advanced-protection-native-report.json`：3组观察完成，决策 **GO_CODEOWNER_CONFIGURATION_ONLY**。缺owner审核及非owner批准均405，明确owner批准后同head merge200；非admin PATCH403，最小PATCH保留其它规则；原生规则列表忽略page/limit。
- 签名观察：unsigned被明确拒绝，但禁签名后同head仍405“Please try again later”，不能证明正向放行或根因；决策 **NO_GO_RELEASE_RECEIPT_NOT_PROVEN**。未重试merge写入，未把其混为CODEOWNERS GO或开放签名写接口。
- `codeowner-protection-portal-report.json`：`realOAuth:true`、`complete:true`，6组通过：admin精确规则/固定源码读取；启停只改一个flag/保留全部其它字段且旧基础PUT409；非admin/CSRF/nonAtomic/额外签名字段/重复query拒绝；旧revision及第二条规则拒绝；真实PATCH完成后注入丢回执→503未知且只有一次派发、GET核对生效；撤权/logout拒绝，所有门户写入只有一个原生字段且无review/merge调用。
- `candidate-codeowner-oauth.log` 保留终端回执；此前 `.runtime/phase2-isolated-1794320021713/` 是历史观察，不能代替本轮重新验证。

## 服务端与合集回归

`server/advanced-protection.test.ts` 19项覆盖严格六字段、禁用/依赖/Demo、admin权限、schema/白名单/重叠规则/文件预算、revision规范化、原生其它策略保留、pre/post权限/身份变化、丢回执/无效果/其它字段变化、审计和HTTP门禁。此前Pages最终全量695、构建、主浏览器200及课程7已覆盖相同保护源码；本轮候选从包解压后的重验以随包 `evidence/acceptance.json` 和日志为准，不以旧套件或当前启动状态冒充通过。

契约 `docs/backend-codeowner-protection.md`。签名、可信发布者、队列、实际Git/SSH撤权及其它B业务继续保留；C须独立复核原生运行通道和安全约束，A须按非CAS/未知结果接入，作者报告不代签。
