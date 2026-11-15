# 团队与个人审核人统一管理验证回执

2026-11-14；基线`f26b37c`，分支`codex/b-team-reviewers-20261114`，受测源码`4f51085`。[契约](../backend-reviewer-management.md)、[SHA](team-reviewers-20261114/SHA256SUMS)、[机器摘要](team-reviewers-20261114/summary.json)。新增1累计**58限定能力/修复子项**，不是58完整包/F06或全B完成。仅本地提交，不push/合main/部署/启用；学校SSO排除。

## 交付与原生事实

新增独立默认关闭的组织PR团队/个人混合请求快照、完整有界候选及单项添加/撤销入口。普通目标write，无org-owner或团队成员前提；原四scope，组织写权限只属于独立虚构fixture provisioner。支持同仓/既有直接个人Fork双端当前授权，旧个人入口输出不变，遇非空team仍422。不是review提交/批准，不解决安全草稿隔离。

原生首实例`1794642155240`3组，后续`1794642473517`4组、`1794642988581`5组，最终`1794644156985`5组通过：repo teams返回非成员可审核团队且organization:null，org清单/search却隐藏它、detail/binding403；完整repo catalog才是正确来源。真实24团队仍忽略page/limit，不能按第一页20条假设截断。requested teams带显式组织，产品须匹配。POST201/DELETE204保留个人请求；重复请求、错误If-Match、未绑定/缺失团队、实际撤权/归档/关闭unit和直接Fork均记录。**closed PR仍可原生201**，不能省门户生命周期核验。原生重复行为与CAS结论以原报告为准，不包装为可靠幂等。

## 保留的失败与修正

- 首红12项中11失败/1既有拒绝通过；初实现新12＋旧25＝37通过。新增数组输入复现String强转漏洞（12中1失败）；末次PR请求集合变化复现（16中2失败，另一个仍是数组输入）。改为实际string，并对末次PR集合显式比对，不把它仅作授权刷新。
- 前两OAuth实例`1794643137275`/`1794643334011`均0组后502；原生Owners团队合法visibility=limited原先未接受。补红17中1失败后按已观测枚举修正，非放宽任意权限数据。
- 直接Fork源owner类型缺少显式individual约束，红19中1失败。初修误用映射值user，专项44中43通过、1条合法Fork失败；按实际Repository契约individual修复，保留两份失败。补原生确认/晚变PR ID和分支、完整个人候选分页/重复/满请求及256KiB响应预算测试。
- OAuth `1794643387485`通过3组后，直接Fork显式后续撤销触发Playwright API默认30秒超时；上游已204，不能把客户端超时当没写。仅将验收POST等待改为120秒，不改产品超时/重试或降低断言。原始日志本地字节不变；含虚构CSRF/cookie（原call log及异常callLog数组共四处）的归档做定点脱敏，原SHA/原因见redactions.json，其余失败/通过日志原字节复制，历史证据完全不改。
- `1794643711709`全部6组已通过，最终审计断言误算18，真实只读DB得到8 started＋6 completed＋2 uncertain＝**16**。这是验收算术错误而非漏审计。保留原日志与只读diagnostic（明确非原harness报告；原脚本断言抛出前未写报告），修正总数并保证今后断言失败也写失败报告，没有改产品审计。
- 早期native harness未分类新flag而标为COMPLETE_INTEGRATION；原报告留存，不据此声称完整集成。最终标记TEAM_REVIEWER_NATIVE_ONLY/TEAM_REVIEWER_REAL_OAUTH_API_ONLY。

## 最终验证

- **新21＋旧25＝46/46专项，1315/1315服务**，零失败/跳过/取消，类型/Vite构建通过。最终manifest625个源码逐SHA保持`4f51085`，后续只补文档/证据。早期44/1313等日志是追加预算测试之前的真实结果，不能冒充最终数。最终只调整验收超时/审计及追加测试，没有以旧失败结果作成功证据。
- 新真实四scope双独立browser context OAuth **6组**：非owner/非团队成员writer候选与team/个人共存管理，真实改名/解绑/归档/unit/关闭PR派发前拒绝；直接Fork来源实际撤权404；原生201后真实source撤权/target writer降级均未知503且写入保留，无重试/回滚，恢复授权后的删除是新的显式操作；HEAD/body/query/数组/CSRF/logout及另一actor仍可用。无mock upstream bytes、无业务行种入，无新UI验收。
- 产品8次原生写：4 POST201/4 DELETE204，payload只一字段reviewers或team_reviewers；6完成/2未知，16条ID-only审计，全部Git refs保留。独立夹具provisioner创建/改名/权限/绑定及OAuth app配置不算产品写，也不冒充原四scope可以管理组织。
- 旧个人请求真实兼容实例`1794643717679`原生4组/OAuth6组通过，既有pending draft未被提交，无review submission；工作台4/4通过。未重跑完整browser/campus，不自签A/C新UI或生产。
- 静态浏览器前构建已结束；备份、保存本轮JSON并恢复**1754历史证据**，逐SHA相同。归档含全部阶段日志、原始报告/诊断、源码/历史manifest、cleanup及凭据模式扫描；SHA256SUMS和Git index原字节核验。模式扫描不是普遍保密保证。只读核验本批隔离进程/端口已关闭，没有停止旧服务。

## 限制与后续

快照/候选有明确100团队/请求、20×50个人候选须短页和256KiB预算，超限整单失败；多轮双仓/分支/commit/actor/token/精确grant校验仍非原子，不保证观察间隙撤权与并发。无CAS/事务/持久幂等、整体deadline/全局并发速率或生产容量签收，未知写不自动重试/补偿。安全审核NO_GO、完整多行线程/suggestion、草稿PR/冲突、其它F域/全B仍缺；非作者、生产、新UI待签，默认关闭。
