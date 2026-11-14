# 直接 Fork PR 内容编辑验证回执

日期 2026-11-14，基线 `4c7613b`，分支 `codex/b-fork-content-20261114`。产品实现 `84170d3`，最终冻结源码 `31e88db`（补完整字段并发门禁/限制测试，不改产品语义）。[契约](../backend-fork-content.md)、[原始证据 SHA](fork-content-20261114/SHA256SUMS)、[机器摘要](fork-content-20261114/summary.json)。

## 结果与权限边界

新增 1 个限定后端能力，累计 **56 个能力/修复子项**，非完整 F06/全 B。新默认 false 开关依赖旧 discussion content；原四 scope，无新 UI/业务表/依赖。只本地提交、不 push/合 main/部署、不修改真实 `.env` 或旧服务。

直接 Fork、未合并 PR 的新 `/fork-content` GET/HEAD/PATCH 支持作者 base read 或目标 write，open/closed；两端当前可读、同 visibility、有效 parent 和非归档必需。源 write 不代替目标授权，源撤权后即使目标 PR 原生仍 200 也隐藏。旧 `/content` 跨 Fork 仍 422；审核/合并/同步、安全审核 NO_GO 不变。

固定/独立刷新 identity 都绑定 actor/token/精确 grant，绑定两仓身份及 PR ID/ref/SHA/选择性 metadata/原生版本。PR bytes 严格 UTF8 JSON。只一次目标 PR PATCH title/body/content_version，单次回读/版本+1、选择性 metadata 保留、成功 ID-only 审计。无产品 Git 写；真实两仓 refs 不变为验证结果，不等于运行时冻结整个 Git。

## 并发门禁的失败与补证

1. 首实例 `1794638320599`：read-base 作者与目标维护者真实编辑允许，归档/关闭 unit/关闭 PR/双端撤权及 refs 记录，3 组通过。
2. `1794638395260`：发现 native `content_version` 字段；顺序错误值 -1/1/999999999 均 409 不应用，原始观察保留。错误 If-Match 仍 201。
3. `1794638571605`：正确完整 title/body/version 请求 201 并 +1；随后两个同版本 **仅 title** 并发请求都 201，原“应有一个 409”断言失败，报告 completed=false，仅首组完成。原生存储版本**没有前进**，不是“只前进一步”。完整失败/报告保留，原子 PR 版本保证明确 NO_GO。
4. 首归档校验误假设 title-only 后版本 +1，真实校验失败日志及原版 archive 脚本也保留。回看 raw report 后纠正文字与断言，不能把这个归档假设冒称产品行为。
5. `1794639639951` 追加与产品相同的 **title/body/content_version 三字段**并发，实测 [201,409]、版本 +1；不能用前述 title-only 结果冒充该 payload 的并发失败。
6. 最终冻结实例进一步证明跨原生通道的限制：外部仅 title 修改 201、version 不变，随后携带该旧 version 的完整三字段编辑仍 **201 并覆盖外部标题**。因此即便完整字段并发某次拒绝一个请求，也不能保证整个 PR 的原子防覆盖。服务有一条显式限制测试：最后预检后同样 title-only 交错仍可返回 nonAtomic 成功并覆盖；**该测试不是保护性成功或已修复竞态的证明**。

新路径发送版本仅作尽力过期检查；跨请求/外部通道、ABA/原子撤权/归档隔离、持久幂等仍缺。要求不能丢失任何并发编辑的环境不得启用，不能只靠 UI confirm/nonAtomic 消除风险。

## 测试与冻结

- 初始 9/9 全红；补版本要求后实现前 10/10 全红，原始日志保留。
- 初实现新旧内容 22/22；补固定/刷新身份、精确 grant、坏字节与审计后 26/26，追加畸形身份/refs 后 27/27。类型检查各次无诊断。
- 首冻 `84170d3`：79 专项、1278 服务、构建及工作台 4 通过；其原始日志保留，不冒充最终新增限制测试结果。
- 终冻 `31e88db`：新增 **16**＋旧内容/Fork **64**＝**80/80 专项**；**1279/1279 全服务**，零失败/跳过/取消，类型/Vite 构建、工作台 **4/4**通过。未重跑完整 browser/campus，不宣称新编辑 UI 验收。

## 真实 OAuth 与兼容

新功能真实四 scope、独立双 browser context，无 mock upstream bytes 或业务行种入。最终新实例 **6 组**：

1. read-base 作者与目标 writer 实际编辑，原生 payload 恰为三字段；选定 PR metadata、两端 refs 保留，旧路径仍拒绝。
2. 原生撤销源 read 但目标 PR 仍 200，门户 404；撤销作者 base read 也 404；明确 regrant 恢复。
3. 两端实际归档/解档、目标 PR 单元关闭/重开；closed 未合并 PR 编辑不重开，refs 不变。
4. 原生外部内容修改后旧 portal revision 在派发前 409，无额外产品 PATCH。
5. **原生 201 后**独立 fixture 分别撤销 owner 的源 read、作者的 base read：两次均未知 **503**，每次单写，实际 title/body 保留；重新授权后只读核对。无重试/回滚/补偿。
6. HTTP/body/query/HEAD/CSRF、真实退出一 actor 后另一会话可用；产品 **5 PATCH＝3 成功 ID-only 审计＋2 已应用未知结果**，无浏览器 pageerror。

首次 OAuth 在五组通过后误用 `/edit/` 正则检查整条审计，匹配了固定合法 event 名 `discussion.content.edited`，原失败报告保留。修正为精确 `pulls:<number>:non-atomic` detail 断言，不改产品审计、不过滤错误。

旧内容/里程碑真实 OAuth **7 组**（含既有 desktop/mobile 阅读截图）、固定 Fork Diff 真实 OAuth **7 组**兼容通过。终冻后的首次旧内容复验有 **6 组通过**，最后因一次 CSS preload pageerror 失败；当时与 Vite build 重叠，构建后该资源存在，疑似构建替换 dist 的瞬时可用性问题，不据此宣称生产原因已证实。原失败/JSON/截图保留；确认构建已终止后新实例重跑，**未改旧断言或产品**，最终 7 组通过。后续不在构建同时进行静态 UI 验收。

## 完整性与未完成项

616 个源码文件最终逐 SHA 不变；浏览器前备份、保存两轮新 browser JSON，恢复 **1618 份历史证据**逐 SHA 一致。归档含全部失败/通过日志、分实例原生/OAuth/兼容与 harness、源/历史 manifest、原错误归档器与修正版、cleanup/凭据模式扫描/SHA256SUMS；Git `-text` 和 index 原始字节一致核验。扫描无模式匹配不等于普遍保密保证。

只读检查本批子进程及测试端口 4580/4581/4480/4481/4288 均关闭，未停止既有服务。快照最多 11/编辑 33 固定资源 GET＋1 PATCH，另身份 API 核验；无整体 deadline/全站并发速率/生产容量。

merged/非直接 Fork 内容、安全审核 NO_GO、完整多行线程/suggestion、团队审核人、独立草稿/冲突与可靠防覆盖、新 UI/非作者/生产及全部其它 F 域/全 B 未完成。学校 SSO 排除，其它身份职责不取消；本回执不代替 A/C 签收。
