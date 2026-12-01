# C 最新成果引入与独立复验（2026-11-13）

## 结论

**C 限定核心专项通过；整体验收未通过，不能生产放行。** 本地 main 已引入 C 提交 `da6baef0dc54d9e004efa2edf30900c3bfd14048`。完整入口执行完毕，但因页面回归失败退出 1，原始 `summary.complete=false` 保持不变。没有推送远端、部署、启用 Agent 或真实模型，也没有代替团队实名签收。

## 引入与可重复性

- 原本地 main `5ca8638` → 快进同步远端 main `214d8aa` → 快进引入 `origin/codex/c-runtime-security-recovery-20261112` 的 `da6baef`。未混入 B 尚未合入的 PR 搜索候选或自主 Agent 工作区内容。
- 在全新独立副本执行 `npm ci` 与 `npm run ops:accept:c -- --with-browser-regression`。仅复用 Gitea 可执行文件及校验文件；未复制旧 `.env`、数据库、账号或原生配置。
- Windows、Node v26.10.0、Git 2.53.0.windows.1、Gitea 28.2.0（Go 1.27.2）、Edge headless。
- Gitea SHA-256 为 `d13471c433903d8c6c8b4cc7dd2783cff8b8ffb66d4698a76c2c0213ac378d53`，与已有校验文件和 C 交付记录一致；本轮未额外核验供应商签名，不作生产供应链批准。
- 488 个选定源码/配置文件的开始/结束原始指纹一致：`f2b176fd4d123d009b3dbaf5902d9edc3d3471ae7594310de6b82da3f81dd91f`。CRLF→LF 规范化指纹为 `5cf22f0f5135cd757470a8d9ed9b3b128b8fccaa54deb7629d9f86c780fe4a81`，与 C 发布的规范化指纹完全一致。
- 主工作副本与独立验证副本的受版本控制文件均无额外修改。原有未跟踪的自主 Agent 计划及项目交接文档逐字节校验未变。

## 本轮结果

| 验证 | 结果 | 边界 |
|---|---|---|
| 全服务测试 | PASS，962/962，0 失败/跳过 | 含 C 新工具正例与拒绝场景 |
| 类型检查 / Vite 构建 | PASS | 不等于 Linux 镜像构建或生产部署 |
| 完整浏览器 | FAIL，252/264 通过，12 失败 | 已保留原始失败、截图和 trace |
| 课程/Pages 页面 | FAIL，6/7 通过，1 失败 | 手机导航场景失败 |
| 双角色真实 OAuth 核心协作 | PASS | 上传、PR、审核合并、通知、撤权、退出等限定流程 |
| Pages 公开资格专项 | PASS | 真实原生/OAuth/HTTP；不是生产 Pages 签收 |
| 账户/门户会话撤销 | PASS | 不等于撤销 Git/PAT/SSH 或学校会话 |
| 生命周期、协议撤权、停机恢复 | PASS | 各专项使用本轮新建隔离实例 |
| 受管理 CLI dry-run / backup / restore | PASS，退出码均 0 | 先确认本轮原生写入者退出，再备份到新目录、恢复到新目录 |
| Agent 示例证据门禁 | 按预期拒绝，退出 1 | 无启用动作；不据旧“无 VM”文字推断今天所有机器的可用性 |
| 补充 trial 测试 | 2 通过，2 跳过，0 失败 | 未提供 CloudBase 打包阶段及旧线上测试源码，不计全部 trial 通过 |
| npm audit | 0 已报告漏洞 | 仅为当前锁定依赖的审计结果，不是完整供应链认证 |

协议检查先证明成员可通过原生 API/raw/固定 SHA ZIP/HTTP Git 读取，再移除成员：前三条返回 404，Git 明确非零拒绝且不是超时；owner 仍能读取。实际 Gitea 就绪探针通过。

停机恢复覆盖五类真实门户存储、安全审计、课程/Pages 静态字节、生命周期回收 UUID/读取排除、邀请主体/origin、Agent 任务解密及主体隔离、配置与独立密钥。所有恢复库 SQLite quick_check 通过；恢复后的真实 Gitea 启动并核对仓库/权限、分支 SHA、Issue 与评论。核心演练备份 246 文件；补跑 CLI 时新增两份验收报告，因此 CLI 备份/恢复 248 文件。时间只是本机复制/检查耗时，不作为生产 RPO/RTO。

## 保留的页面失败

本轮 13 个失败的用例名称与 C 原交付失败索引**逐项一致**，没有为凑全绿修改用例、权限断言或浏览器身份。抽查手机失败截图时，导航处于收起状态，退出入口尚未展示；不能把该前置断言失败直接解释为 AI 功能本身已失败。

| 套件 | 当前用例定位 | 用例 |
|---|---|---|
| browser | `tests/browser/ai-collaboration.spec.ts:85` | 375px dock traps focus, closes by Escape and avoids horizontal page overflow |
| browser | `tests/browser/collaboration.spec.ts:108` | mobile collaboration fits viewport; read-only users cannot access admin or create PR |
| browser | `tests/browser/collaboration.spec.ts:133` | 375px PR form, Markdown and horizontally scrollable Diff stay contained |
| browser | `tests/browser/presentation-refinement.spec.ts:9` | cards separate owner and name while keeping upload, review and restricted member information |
| browser | `tests/browser/presentation-refinement.spec.ts:27` | grouped settings persist reduced effects and preserve mode, input and keyboard dismissal |
| browser | `tests/browser/retest-polish.spec.ts:7` | layout settings close outside and Escape; mode switch never moves |
| browser | `tests/browser/selection-refraction.spec.ts:20` | only two decorative selections use SVG and real edge pixels change |
| browser | `tests/browser/selection-refraction.spec.ts:52` | route and query changes refresh the absolute filter URL without duplicate definitions |
| browser | `tests/browser/selection-refraction.spec.ts:73` | pointer resizing produces no maps until settling and restores both modes |
| browser | `tests/browser/selection-refraction.spec.ts:95` | restricted image policy and unverified browser identity retain working frosted controls |
| browser | `tests/browser/selection-refraction.spec.ts:117` | reduced transparency stops SVG and mobile controls stay reachable |
| browser | `tests/browser/ui-cohesion.spec.ts:74` | project cards use three readable columns at 1280 and keep touch actions visible |
| campus | `tests/browser/campus.spec.ts:114` | mobile: new pages fit screen and navigation exposes four entry points |

建议由 A 对照当前导航/卡片/设置与 Edge 的 SVG 降级行为核对产品和测试前置，再修复复跑；本次不越界修改无关 UI。B/C 配合确认权限断言和业务验证仍保留。

## 未验收与放行边界

SSH、LFS、原生账号停用、外置 PostgreSQL/MySQL、外置对象存储、跨机灾备、Docker 镜像构建、正式容量/告警/值守与生产 RPO/RTO 均未由本轮通过。Agent 的获准独立 Linux 资源、镜像/SBOM/漏洞与许可证批准、故障清理/网络隔离/监督、模型与代码外发批准及费用硬限额仍需真实证据；不得用本次加密存储恢复代替执行验收。

本轮是非原实现会话对固定提交的限定复验，不代替团队实名安全签收、学校身份接入或正式统一开放批准。

## 证据

- [原入口完整摘要](c-integration-20261113/summary.json)
- [集成、指纹、保留文件、失败索引与补充验证](c-integration-20261113/verification.json)
- [协议撤权](c-integration-20261113/channels.json)
- [真实多库/原生恢复](c-integration-20261113/managed-recovery.json)
- [受管理 CLI](c-integration-20261113/managed-cli.json)
- [脱敏 JSON 校验和](c-integration-20261113/SHA256SUMS)

原始日志、截图、trace、合成账号配置和备份仅保留在本机 `E:/WHU-hub/c-integration-20261113-evidence/`，未复制进 Git。唯一验收入口私有目录为其中 `checkout/.runtime/c-acceptance-1794529406306/`。不要直接转发整个私有目录。
