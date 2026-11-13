# B阶段发布验证（2026-11-13）

用户明确要求先将现有内容合并main，再继续下一批。PR [#13](https://github.com/Sunrise010203/WHU-hub/pull/13)，阶段分支`codex/b-milestone-20261113`。B成果截至`2de241c`，与main基线`827d9118f460c31b775137ec300060ee8570c303`分叉；先普通merge保留双方历史，得到受测源`56c2052441a8e0ec6e7e307aed01a30a5ffdc644`，无冲突。未改写main历史，未覆盖A/C工作区。

## 独立验证

从受测源`git archive`导出到全新忽略目录`.runtime/b-completion/milestone-main-20261113/source`，按lock独立`npm ci --ignore-scripts`成功，226包；不带真实.env/数据库，不借用共享node_modules，不安装浏览器或外部运行资源。

| 检查 | 实际结果 |
|---|---|
| 服务 | 1052/1052，失败/取消/跳过0；其中main新合入的C测试不归计B新增能力 |
| 类型及Vite构建 | PASS |
| npm audit | 当日已知漏洞0，不代表系统无其它风险 |
| 完整现有浏览器 | 274/274，失败/跳过/flaky0，约12分钟 |
| 随后课程及Pages | 7/7，失败/跳过/flaky0，与完整浏览器串行 |
| 额外可选trial单测 | 2通过/2跳过/0失败；干净导出无预备event handler和pinned trial portal源，未伪造或下载运行夹具，不称trial全量通过 |
| 源码/配置 | 574份导出字节与Git ZIP运行前后保持一致 |
| 历史原始证据 | 带SHA256SUMS的877份内容文件：Git ZIP、独立导出、原工作区三方一致；未覆盖原工作区浏览器报告/截图 |

日志、完整JSON、源码/历史逐文件核验、凭据模式扫描、脚本和SHA见`b-milestone-main-20261113/`。原始文件以专用`-text`属性保全，并核对磁盘/index/HEAD字节。浏览器结束4180/4480/4482无监听，没有停止他人旧服务。

首次Git字节核验脚本按LF拆SHA清单，未剥Windows CRLF，因文件名尾部残留CR而ENOENT；不是证据内容差异。保留同脚本复现日志`git-bytes-initial.log`，修正为兼容CRLF/LF后再完成index/HEAD核验，没有修改原始测试日志或放宽字节比较。

Windows/Node26本机验证，不声明其它平台。此次合入A/C既有运行和界面修复后，完整浏览器/课程在此版本通过；先前main基线252通过/12失败、课程6通过/1失败的原始报告继续保留，不追溯改成当时成功，也不把修复归为B新增业务。

## 范围及发布边界

相比上次阶段发布新增7项后端能力/修复子项，累计36＋7＝43，包含跨仓PR搜索、附件目录/下载、卡片解绑、单列sorting、附件更名、单文件上传及默认列切换。阶段回归本身不另计能力；不是43个完整包、完整F域或全B完成。[A/C交接入口](../b-milestone-ac-handoff-20261113.md)保留契约、成本和未完成范围。

本次不重跑全部历史原生/OAuth，新切片各批既有真实证据随Git保留；现有demo/mock界面回归不代替新管理UI、非作者或生产验收。安全审核提交、Wiki历史正文REST、卡片排序REST及Blame真实隔离的NO_GO/未通过状态不改写，不计完成。

所有新开关默认false，无新增产品scope，无生产部署或真实配置/业务库变更，无付费模型/Runner/项目代码真实执行。非原子写无CAS/事务/持久幂等，派发后未知503不重试/反向恢复/补偿。学校统一登录排除，其余B职责和A/C独立签收保留。

采用普通feature push和PR合并，以实际head SHA校验，合并前再次fetch核对main；远端变化则重新检查，不force push、不绕过保护。PR最初以draft建立，验证后再转Ready并合并；本机通过不称GitHub云CI通过。实际main是否已合入以PR状态和远端祖先检查为准。
