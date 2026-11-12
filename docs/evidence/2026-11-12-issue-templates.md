# B 增量回执：Issue 模板目录与 Markdown 读取

## 交付与边界

基线`16c7476`，冻结受测源`28bdde9`，分支`codex/b-issue-templates-20261112`。按用户直接继续开发指令补[F08限定只读后端](../backend-issue-templates.md)。学校SSO排除，仅本地提交，不推送、合main、部署，不改变真实配置/业务库/旧服务。

独立`WEB_ISSUE_TEMPLATES_ENABLED=false`、原精确四scope，无新UI/数据库/产品写。GET/HEAD `/api/portal/v1/repos/:id/issue-templates`无query/正文，最多50模板、单Markdown正文32768字节、总投影262144字节；字段容量和错误见契约。Markdown提供原生剥离frontmatter后的纯文本，YAML表单仅摘要且content:null，不解析/执行body/assignees或自动应用标签/负责人、切分支/创建Issue。labels和ref只是未解析提示，不代表当前标签ID/现存分支。

两次完整有界目录**投影及顺序**一致，最后复核当前仓库/Issue单元/默认分支/actor/token/精确grant/本地会话。当前read必需，归档可读；关闭Issue单元主动422。仅完整有效UTF8 JSON的原生200/null或[]表示可用空目录，空HTTP200正文、损坏UTF8、畸形/未知格式/超限/故障不当空或部分成功；原生403/404整目录拒绝。未返回的表单body/assignees不作稳定保证。

**新增1个限定读取能力，累计31＋1＝32个后端能力/修复子项，不是32个完整工作包。** 完整表单、模板管理/应用、子任务/关联/批量、新UI、A/C非作者与生产签收仍缺；F08/全B未完成。Blame真实隔离资源阻塞未变，不计完成。

## 最终验证

| 检查 | 结果 |
|---|---|
| 模板新增专项 | 10/10，包含原始空正文/损坏UTF8、合法JSON null、最小投影/限额、严格输入、观察变化及晚期撤权/身份/grant/退出 |
| 全服务 | 899/899（基线889＋新增10） |
| TypeScript / Vite构建 | PASS |
| 全新原生门禁 | 3组 |
| 真四scope双context OAuth | 4组，无mock/业务库种行 |
| 完整主浏览器 | 206/206，失败/跳过/flaky均0 |
| 随后课程 / Pages | 7/7，严格串行 |
| 模板新UI / 非作者 / 生产 | 未实施 / PENDING / 未签收 |

最终原生实例`.runtime/phase2-isolated-1794475233093`：Gitea28.2.0实际Swagger、私库read读取3个虚构模板（Markdown、YAML表单、最简Markdown）；page/limit被忽略，完整返回。正文与原文件对照；最简模板labels:null、空title、ref:refs/heads/。空目录200/null，归档200，关闭Issue仍200并返回目录，真正成员撤权404；不混淆单元关闭与撤权。

最终门户实例`.runtime/phase2-isolated-1794475261747`：两个独立真实登录context，精确`write:user write:repository write:issue read:organization`。owner/read完整投影与原生一致，Markdown原生编辑后可见、合法空目录可读、归档可读；禁用单元422，恢复后成功，再真实撤权404，owner仍可读，重新授read恢复。HEAD空、非法query/正文拒绝，退出401。仅夹具原生编辑更新refs，产品读取不改refs、无自动Issue创建、模板产品写审计0、页面运行错误0。

375px旧工作台等待`issue-templates-native`项目卡片加载后检查无横向溢出，最终截图已实际查看；这只是已有页面兼容，不是模板UI验收。完整主浏览器后才运行7课程/Pages测试，分别独立保存新输出并恢复561份历史证据。

## 失败、修正及额外验证

- 初始10项专项因新路由未实现全部失败，最小实现后通过。首轮原生门禁误假设空目录为[]，实际为200/null；保留失败及后续2模板、3模板观察，按固定成功目录GET收窄空语义，不增加原始404例外。
- 初次产品提交后真实OAuth通过，但构建/tsc拒绝验证器Array.find结果可能undefined。新增显式assert.ok后中间源`5fe1e9b`通过专项、899服务、构建/类型、原生/OAuth；这些结果保留为pre-raw-fix日志，不当最终修复验收。
- 后续复核发现通用JSON adapter把HTTP200空正文也归一为null，且先替换损坏UTF8。先加红测，两种原始响应均实际错误返回200（预期502）。只对本固定目录GET改用已有bounded bytes读取、严格UTF8往返校验和完整JSON.parse，未修改通用adapter。合法JSON null仍可用；最终修复源`28bdde9`重新完成全部验证，旧失败不覆盖。
- 一次验证命令误用未识别的`--issue-templates-native`，实际运行了既有COMPLETE_INTEGRATION。让隔离harness正常完成并自行清理：30条顶层报告通过，原始日志及报告独立保留；随后重新运行正确`--issue-templates-gate`及真实OAuth。额外套件中的model/OSV/verifier仍mock、无项目执行，不据此宣称完整B、真实Runner或生产验收。

## 保全与交接

原始目录`issue-templates-20261112/`保存54份内容文件及SHA256SUMS，包括全部失败/成功日志、早期发现报告、最终原生/OAuth报告/手机截图、完整浏览器JSON、561份历史清单、446份含ops的受测源码指纹和环境只读核对。磁盘/index/HEAD逐份核对；受测源与冻结提交一致。旧证据先备份、新浏览器与课程输出独立保存后分别恢复，561份SHA256全部一致。

原两份他人文档SHA/mtime、node_modules junction、原共享static10.1.7/当前10.1.10不变；测试监听4180/4480/4482/4580/4606/4498/8092全部关闭。不改真实.env/库/旧服务/共享安装，不启动或下载Blame依赖。

顺序观察并非原子权限/Git快照，无固定commitSha，最后观察后仍有并发窗口；complete仅指原生可识别目录投影，不代表全Git树/完整表单/完整Issue生命周期。沿用单次原生超时/响应上限，无整体deadline、取消/全站并发/速率或生产容量保证。A/C独立UI/安全/运行签收见[集中清单](../backend-ac-handoff.md)，不能以作者通过替代上线，也不把其它B业务差距写成只等A/C。
