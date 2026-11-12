# B 增量回执：当前 Wiki 页面提交历史

## 交付与范围

基线 `e0ed1f2`、源提交 `30ddde7`，分支 `codex/b-wiki-history-20261112`。用户要求直接继续开发、不再展示方案，在已授权F13内推进[当前页提交历史只读后端](../backend-wiki-history.md)。学校SSO排除，不推送合main/部署，不改真实配置/业务库/旧服务。

新增 `GET/HEAD /api/portal/v1/repos/:id/wiki/pages/:name/history`，独立 `WEB_WIKI_HISTORY_ENABLED=false`且依赖原生Wiki读取开关；原精确四scope不变，无新UI/DB/写操作。只返回当前页名/最后SHA、完整有界sha/message清单和nonAtomic，不透传作者/邮箱/URL字段。提交message是用户文本，可能主动包含个人信息，不能称正文已脱敏。两次完整枚举、前后当前页和最终身份/凭据/仓库/Wiki/会话复核；100提交/6窗口/说明4096字节，异常或超限不返回部分结果。

新增完成 **1个限定后端能力，累计28＋1＝29**，不是完整工作包数。历史正文/Diff/恢复/删除页/跨路径重命名、附件/完整名称和UI仍未交付；F13和全B未完成。Blame worker真实隔离资源依赖保留，本项不为Blame计数。

## 最终验证

| 检查 | 结果 |
|---|---|
| 新增历史专项 | 11/11 |
| Wiki受影响 | 33/33（既有22＋新增11） |
| 全服务 | 869/869（基线858＋新增11） |
| TypeScript/Vite构建、最终tsc | PASS |
| 全新实例原生门禁 | 4组，52条历史真实分页50/2/0 |
| 真四scope双context OAuth | 4组，52条完整历史，零page.route/mock/种业务volume |
| 完整主浏览器 | 206/206，4.3分钟，无失败/跳过/flaky |
| 随后课程/Pages | 7/7，38.0秒，严格串行 |
| 新Wiki UI/非作者/生产签收 | 未实施/未完成 |

最终原生实例 `.runtime/phase2-isolated-1794468778280`：真实Swagger的revisions契约，目标Home52条完整历史/Guide独立1条，current page count/last SHA精确对应；普通read200、缺scope403、缺页404、归档200、禁用/独立外部Wiki404。主私库恢复内部Wiki后撤权前重新读取200，再实际移除成员后404，消除单元状态混淆。主仓Git refs未变。原生夹具token不是产品OAuth。

最终产品OAuth实例 `.runtime/phase2-isolated-1794468948174`：两个独立真实登录context，精确 `write:user write:repository write:issue read:organization`，owner/read均看到52条完整投影，无作者邮箱/链接字段；Guide历史独立。旧Wiki列表/正文、HEAD无正文、请求正文/query/路径拒绝、写开关关闭503；归档保持读取，禁用/独立外部Wiki422。旧375px代码阅读器截图已查看、无横溢；真实撤权API404/刷新清私有信息，退出401，页面运行错误0。当前Wiki正文和主refs未变，持久化产品Wiki写审计0。新历史API为API-only，不冒称新UI验收。

## 失败与修正

- 最初新增11项全部因接口未实现失败，保留两轮红测。初实现32/33，Demo测试未登录/缺CSRF，随后用真实Demo用户与正常CSRF登录修复夹具；没有降低产品授权。TypeScript曾拒绝可能undefined的total比较，修正为已校验的当前页count后通过。
- 原生首轮33条全部落在真实50条窗口内，不能证明分页，主动断言失败后扩为52条。第二轮分页通过，但外部Wiki空URL恢复未断言，导致“撤权404”可能仍是外部单元404；该报告明确作废为最终授权证明，不复用结项。
- 第一轮OAuth的非法路径探测遗漏 `/repos/:id`，实际命中不存在路由404，修正验证器URL。第二轮已验证52条历史，但原生拒绝空外部Wiki URL422，未完成。按原生真实语义改成独立外部Wiki夹具，主内部Wiki另行恢复并明确撤权前可读；重跑全新最终原生/OAuth均通过。产品规则未因此放宽。
- 所有失败/早期通过和最终日志、原生/OAuth发现快照均在新原始目录保留，不改写成成功。

## 受限保全与交接

原始目录 `wiki-history-20261112/` 包含原生/OAuth报告和截图、失败/成功日志、最终源指纹（含ops）、SHA256SUMS、环境清理与444份历史证据清单；原始证据磁盘/index/HEAD逐份核对。浏览器新输出独立保存后恢复旧报告/截图，444份历史证据最终SHA256全部一致，不以新结果覆盖旧事实。

原两份他人文档SHA/mtime、node_modules junction与原共享static10.1.7/当前10.1.10只读核对一致；4180/4480/4482/4580/4606/4498/8092测试监听均关闭，不改真实.env、库、旧服务或共享安装。成功读取仍非原子权限快照，没有全站并发/整个请求deadline/生产容量保证；A/C非作者、UI及生产签收继续保留。
