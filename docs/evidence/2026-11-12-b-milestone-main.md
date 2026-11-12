# B 阶段发布验证回执（2026-11-12）

## 版本与授权

用户明确要求“先取得一个阶段性成果，再push并合并到主分支上，供AC参考”。以远端main `9e072fa1ce3b4c2e3d9990fe955227f5294c4d6b`为基线，发布截至`78cbc9c02e08110bf4e0ad516230e0f0ed6792e5`的B后端增量及本次交接文档，分支`codex/b-milestone-20261112`。基线为成果祖先，无分叉；推送前再次fetch核对，PR以实际head SHA合并，若远端变化则重新检查而非force push。

本次不增加完成能力数，累计36个能力/修复子项（含此前已入main部分），不是新增36项或完整工作包。[交接入口](../b-milestone-ac-handoff-20261112.md)说明A/C接口、开关、失败恢复及未完成项；全部新开关默认false，不部署、不改真实配置/业务库/旧服务、不代签非作者或生产验收，学校SSO排除。

## 独立干净导出回归

从上述已提交版本`git archive`导出到全新忽略目录`.runtime/b-completion/milestone-main-20261112/source-zip`，未带入真实.env/业务库/原node_modules。按提交的lock独立安装，不依赖原共享junction。

| 检查 | 实际结果 |
|---|---|
| `npm ci --ignore-scripts` | 成功，226包；不修改全局脚本策略或共享依赖 |
| `npm test` | 952/952，失败/取消/跳过均0 |
| `npm run build` | TypeScript noEmit与Vite构建通过 |
| `npm audit --json` | 当日已知漏洞0，不保证系统无其它安全风险 |
| `CI=true npm run test:e2e` | 206/206，失败/跳过/flaky均0 |
| 随后`npm run test:campus` | 7/7；课程与Pages严格串行，不并发构建 |
| 受测源码字节 | 467份源/配置与Git archive导出字节一致，运行前后核对 |
| 历史原始证据 | 18份SHA256SUMS共630份内容文件，Git归档与原工作区均匹配；最新卡片回执另核对745份历史文件未改 |

Windows/Node26.10.0验证，不声明其它平台兼容；浏览器为现有demo/mock界面回归，不是新Wiki/社交/Projects管理UI验收。模型/Runner/项目代码真实执行未实施。此次发布不重跑所有历史能力原生/OAuth，各切片既有真实报告及失败记录随Git保留，最新卡片切片原生4组/真OAuth4组结果见其[最终回执](2026-11-12-project-card-placement.md)，不冒充本次全部门禁重跑。

Windows tar初次导出解压因中文路径失败（尚未运行测试），保留忽略目录的部分导出，改用Git ZIP及Python标准zipfile解压；未改文件名、测试源码或断言。安装、服务、构建、浏览器和课程各首次实际执行均通过，没有隐去失败测试或减少用例。

原始日志、audit、浏览器JSON、源码/历史摘要核验、实际验证脚本及状态见`b-milestone-main-20261112/`，10份内容文件和SHA256SUMS。日志原始字节通过本目录专用.gitattributes保全，磁盘/index/HEAD逐份检查。浏览器输出仅写干净导出目录，不覆盖作者工作区既有报告/截图；测试结束4180/4480/4482监听关闭。

## 发布边界

采用普通feature push和PR merge，不force push、不覆盖其它分支、不操作A/C工作区、不发送跨聊天消息。GitHub合并状态以PR和实际远端main为准，不把本地通过写成云CI通过；PR未提供远端检查时明确无该层证据。

安全审核提交仍NO_GO；Blame worker真实隔离门禁未通过、无门户功能，不计完成。Projects卡片放置无原生CAS且最坏1362固定JSON GET加1写（另身份仓库复核），整体deadline/取消/全局并发及速率容量仍需C评估，默认关闭。B剩余及A/C签收见[当前范围](../backend-b-current-status.md)，此次合并不等于全量完成或上线。
