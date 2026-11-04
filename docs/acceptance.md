# 验收事实与证据记录

## 2026-11-04 增量验收

下表记录最新阶段 1–6 开发增量，后续 2026-10-30 表格保留为历史基线，不代表当前测试数量、OAuth 授权范围或功能上限。

| 检查 | 结果 | 限定范围 |
|---|---|---|
| 服务端自动测试 | PASS · 89 项 | 权限、上下文、AI 协作、安全门禁、受控 Agent、运维探针和离线恢复 |
| 浏览器自动测试 | PASS · 43 项 | 桌面/移动端、按需助手、Markdown、协作、安全页面与人工确认流程；模型/Agent 响应模拟 |
| 独立 Gitea 联调 | PASS · 12 组 | 新建隔离实例和虚构账号，实际 OAuth、协作、保护分支与签名事件；Agent 实际提交新增/修改/删除文件到新分支并创建 PR，目标主分支未变 |
| 类型检查与生产构建 | PASS | `npm run build` |
| 生产 Compose 配置 | PASS | 使用示例变量执行语法校验；不代表构建镜像或部署服务 |
| 备份/恢复工具 | PASS · 临时夹具 | 文件校验、损坏/穿越/链接/覆盖拒绝；临时 SQLite 恢复可查询且 `integrity_check=ok` |
| 实际模型、OSV 与隔离执行 | NOT_RUN | 联调使用显式模拟响应；没有付费模型请求或 Docker 项目代码执行 |
| 生产部署、真实数据灾难恢复与学校登录 | BLOCKED | 尚需服务器、DNS/TLS、认证配置、独立沙箱和正式验收 |

原始本机增量报告位于开发机仓库外的 `E:/WHU-hub/review-20261104-phase56/`，不随 Git 分发；仓库中的旧 `docs/evidence` 文件保留历史版本，不能当成上述最新原始报告。可通过 `npm test`、`npm run build`、`npm run test:e2e` 复验；Windows 独立 Gitea 联调使用 `npm run verify:collaboration`，需要已安装的测试 Gitea 二进制和空闲测试端口，不读取原有凭据。不要在正式数据目录运行开发验收脚本。

功能与配置：[Coding Agent](coding-agent.md)、[自动化安全](automation-security.md)、[部署运维](production-operations.md)。

## 2026-10-30 历史基线

更新：2026-10-30（Asia/Shanghai）。版本0.2.0。本机Windows、Node.js 26.4.0、Microsoft Edge 154.0.4258.53、Gitea 28.2.0。只使用新建虚构账号。

PASS为表内限定场景实际通过；PARTIAL为部分通过；NOT_RUN为未执行；BLOCKED为缺少外部条件。正式环境单独验收。

## 开发与UI

| ID | 场景 | 状态 | 实际结果与证据 |
|---|---|---|---|
| D01 | 依赖安装 | PASS | 锁文件及实际安装完成 |
| D02 | 类型与构建 | PASS | npm run build成功，包含前后端、共享类型和测试 |
| D03 | 服务端测试 | PASS | npm test：10项通过 |
| D04 | 浏览器测试 | PASS | 10项通过，0跳过与不稳定；evidence/browser-tests.json |
| U01 | 桌面主要页面 | PASS | 1440px截图及约1280px内嵌浏览器查看；evidence/screenshots |
| U02 | 手机页面 | PASS | 390px主要页面与375px代码阅读工具通过；自动换行后阅读区无横向溢出 |
| U03 | 键盘与缩放 | PARTIAL | 弹窗焦点、Tab循环和Escape通过；完整遍历与200%缩放待人工验收 |
| U04 | 空态与失败 | PASS | 空搜索、网络失败不显示假数据，重试成功；加载组件已提供 |
| U05 | 快速文件切换 | PASS | 连续20次后URL、选择项和内容一致 |
| U06 | 版本一致 | PASS | 分支解析为固定提交，刷新后版本与文件一致 |
| U07 | 行号复制历史 | PASS | 行链接、前进后退与目录保持通过；已读取并断言文件原文和固定版本链接的剪贴板内容，Windows换行归一比较 |
| U08 | 文件边界 | PARTIAL | 中文、空格、二进制下载、服务端大小/行数预算通过；更多长名大目录待扩展 |
| U09 | 原生衔接 | PASS | 主题、原创标志、中文术语、讨论链接与双向导航；截图08及live-browser-tests.json |
| U10 | 官方视觉签收 | BLOCKED | 品牌色已核实；智慧珞珈登录后规范与校方签收待取得 |

## 权限与真实协作

| ID | 场景 | 状态 | 实际结果与证据 |
|---|---|---|---|
| P01 | 示例身份隔离 | PASS | lin/zhou/chen权限不同，私有项目不能跨身份读取 |
| P02 | 匿名限制 | PASS | 示例API拒绝；真实已分享项目API/raw/archive/HTTP Git匿名拒绝 |
| P03 | 直接越权 | PASS | 无权限ID、目录、文件和下载拒绝；每次重查当前身份和仓库权限 |
| P04 | CSRF与会话 | PASS | Origin与CSRF校验、会话轮换、跨来源拒绝 |
| P05 | 只读授权 | PASS | 只申请已知读取scope，真实读令牌PATCH返回403；令牌留服务端 |
| P06 | 真实OAuth | PASS | code/state/PKCE登录、私有代码、门户退出后401；live-browser-tests.json |
| G01 | 建库上传下载 | PASS | 真实私有项目及HTTP Git clone/commit/push；live-gitea.json |
| G02 | 讨论审核合并 | PASS | 成员授权、Issue、分支、PR、APPROVED和合并通过 |
| G03 | 分享撤回 | PARTIAL | 非成员API拒绝→允许→拒绝；全角色网页/Git组合待复验 |
| G04 | 移除成员 | PARTIAL | 原成员下一次API拒绝；所有客户端组合待正式环境复验 |
| G05 | 账号停用 | PARTIAL | 停用虚构账号后原读令牌失效；本机SSH关闭，学校生命周期待接入 |
| G06 | 登录限制旁路 | PASS | 匿名API/raw/archive/HTTP Git拒绝；本机未开放SSH |
| G07 | 课程组织隔离 | NOT_RUN | 未配置真实课程组织和作业团队 |
| G08 | 学校认证 | BLOCKED | 需学校接口、稳定身份编号与停用来源 |
| G09 | 空仓库 | PASS | 真实empty状态和明确提示，没有伪造提交 |

## 运维与正式开放

| ID | 场景 | 状态 | 实际结果与证据 |
|---|---|---|---|
| O01 | 本机Gitea | PASS | 新目录3180、官方程序SHA256、SQLite仅开发 |
| O02 | Compose/PostgreSQL | NOT_RUN | 已提供可选配置，本轮未运行Docker |
| O03 | 本地恢复 | PASS | 停服复制75文件并SHA256校验；独立3182恢复账号权限代码Issue/PR并Git上传；local-restore.json |
| O04 | 正式备份恢复 | BLOCKED | 正式PostgreSQL、LFS附件和异机目的地待定 |
| O05 | 负载 | PARTIAL | 示例API200逻辑客户端、1000请求、0错误、p95 20.4ms；非完整Git/CI容量；local-load.json |
| O06 | Actions隔离 | BLOCKED | 隔离资源未落实，Actions关闭 |
| O07 | 工作流执行 | NOT_RUN | Python/Node模板已提供，未在隔离环境执行 |
| O08 | 正式HTTPS | BLOCKED | 域名入口待定；生产配置在代码中要求HTTPS并禁止demo |
| O09 | 升级回退 | NOT_RUN | 已有流程，未执行跨版本迁移回退 |
| O10 | 维护责任 | BLOCKED | 校方管理员、告警和故障联系人待确认 |
| O11 | 统一开放 | BLOCKED | 正式条件验收后统一开放，不分批 |

## 重现命令与记录

已执行：npm run build、npm test、npm run test:e2e、npm run verify:gitea、npm run test:live、npm run verify:load。

真实Gitea检查10项通过；真实OAuth浏览器1项通过。JSON报告和脱敏截图保存在evidence目录。本地恢复由本任务实例停服后执行scripts/verify-restore.mjs，原实例已重新启动。恢复样例未填充LFS与附件，不代替正式备份验收。运行方法见operations.md。

## 0.2.0 本轮补充

2026-10-30重新通过类型与构建、10项服务端测试、10项浏览器测试、1项真实OAuth浏览器测试。代码阅读新增当前文件查找、匹配行导航、行号校验与跳转、自动换行，375px无溢出已实测。截图09、10记录新功能。

一键真实协作在已有Windows测试环境启动成功，重复启动复用服务。npm run verify:startup的3项检查验证重复启动、成员权限与默认分支提交保持；evidence/local-startup.json记录结果。首次干净电脑下载初始化、关闭可见启动窗口行为尚未实测。

早期开发服务器在Windows浏览器测试子进程中启动超时；浏览器测试现改为自行构建并启动完整静态页面与接口，冷启动后全套10项通过。既有Gitea权限/恢复/容量证据保留原执行日期，未宣称本轮重新执行正式环境验收。
