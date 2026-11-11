# B 连续三批集中回执

日期：2026-11-11。用户要求“多做几批任务再报告”；按[计划](../plans/2026-11-11-b-multi-batch.md)在同一会话连续实施，不委派、不创建定时后台任务。基线47358c8，本地分支`codex/b-multi-batch-20261111`；未推送/合并/部署，无真实.env/业务库/旧服务变更。学校统一登录仍排除。

原始证据保存在[本批目录](b-multi-batch-20261111/)，包含失败与成功日志、真实原生/OAuth报告、截图、安装与audit结果、源码指纹和SHA256SUMS；无凭据、DB、app.ini、安装目录或node_modules junction。

## 1. 依赖安全补丁

[交接](../backend-dependency-security.md)。唯一直接依赖变更：@fastify/static 10.1.7→10.1.10。必要链glob 13.0.6→14.0.4、minimatch 10.2.6→11.0.8、path-scurry 2.0.2→3.0.0及glob新增的非递归matcher按lock解析。未audit fix --force、未追新其它直接依赖。

- `audit-before.json`：exit1，3项moderate（静态插件及glob/minimatch链），附具体npm advisory信息；未假称全部直接可达或已利用。
- `audit-after.json`：exit0、0项当日已知告警；不是无风险声明。`static-fixed-metadata.json`为当时npm元数据，`outdated.json`只盘点、不全量升级。
- 先package-lock-only --ignore-scripts，后全新忽略目录`dependency-runtime`内npm ci成功226包；只替换当前工作区junction，原`E:/WHU-hub/repository/node_modules`仍10.1.7。没有递归删除junction目标或向共享目录安装。
- `npm-ci.log`含现有esbuild postinstall尚未allowScripts批准的npm提示，未修改全局策略；实际平台二进制和构建成功。已验证环境Windows、Node v26.10.0，不冒称跨平台验证。
- 新静态测试覆盖真实静态插件的JS/HEAD、SPA、敏感dotfile/目录穿越不泄漏、未知API/auth不回退HTML。`static-tests.log`、`dependency-tests.log`：739服务通过，`dependency-build.log`构建通过。

## 2. 普通标签定义生命周期

[交接](../backend-label-lifecycle.md)。新增3接口和一个默认false开关，旧元数据API不变；仅普通本仓库标签。编辑只传三字段；删除定义会移除全部Issue/PR绑定，必须confirmDetach；没有新标签UI或自动恢复。

新12项测试，先写11项因缺路由全部失败（`label-red.log`），追加删除404/仓库撤权测试后受影响55/55（`label-green-final.log`）；全服务751/751（`label-full-tests.log`），TypeScript/Vite成功（`label-build.log`）。中途一项logout写预期401实际先被CSRF403拦截，`label-green.log`保留；修正夹具断言为旧会话GET401且写403/零派发，未修改认证逻辑。

最终原生门禁实例`.runtime/phase2-isolated-1794399798216/`，Gitea4597、原4scope夹具token，不是真正门户OAuth；`label-native-verified.log`、`label-lifecycle-native.json`五组通过：

1. read能读、不能修改/删除；非admin write能PATCH三字段。
2. 错误If-Match仍200，明确无原生CAS。两次revision与授权预检只能减少竞态，不消除最终窗口。
3. 外库GET/PATCH404；DELETE204是无效果确认，外库标签仍存在且名称未变。门户必须先查本仓库标签而非凭204判断归属。
4. 定义删除从两个Issue和一个PR解除该标签，无关anchor及原正文/标题保留。
5. 归档原生竟仍PATCH200/DELETE204，门户需自行409拒绝归档写，不能依赖原生。

首次原生实例1794399242637因错误期待外库DELETE404而失败，原日志/部分报告保留；修正为记录实际状态并核对外库状态，实例1794399326733及最终新实例完整通过。不把纠正测试假设当产品授权放宽，原失败父报告的generic scope不作完整集成通过证据。

所有派发后错误均503未知、单次调用无重试/补偿；原生204后标签404须再证仓库write授权。`label-audit.json`为**已关闭的本轮专用库只读核验**，证明真正OAuth的owner更新、普通write更新/删除各有持久ID-only审计，未打开任何业务库。

## 3. 真正双角色静态UI整合闭环

实例`.runtime/phase2-isolated-1794399821638/`：Gitea4597、门户4498，当前实际构建。`integrated.log`、`integrated-roles-report.json`、`integrated-native-report.json`记录七组全部通过。

不使用page.route、不模拟上游/模型/执行器、不种入业务volume。两个独立浏览器context真正登录，精确原4scope+read:notification；read notification由既有通知功能明确请求，不是标签能力扩权。原生fixture凭据仅用于角色变更/绑定准备和独立核对，产品写入用真实OAuth会话。

| 步骤 | 实际层级与核验 |
|---|---|
| owner建私有项目 | UI点击创建；原生独立核对private及main SHA；协作者无权API404 |
| read角色读取 | 实际UI读README，工作台API卡片无collaborators，fixed-tree完整清单绑定同SHA |
| 非admin write上传 | UI上传文本/预览/确认，一次原生自身auto-pr分支提交与PR；原生内容与作者/SHA核对，main保持原SHA；UI确实请求fixed-tree |
| owner阅读与讨论 | UI读真实Diff并评论，author UI回复，原生评论集合核对双方真实作者；未调用审核提交或合并 |
| 真实通知 | owner API window包含真实PR，静态UI显示同一PR通知；不冒称邮件/可靠队列投递 |
| 标签组合 | owner及普通write各API编辑，旧revision409、read降权403，write删除后实际Issue/PR只保留anchor及正文；无标签生命周期UI |
| 撤权与退出 | 实际撤销协作者后repo/fixed-tree/PR均404，刷新UI不再含旧内容/评论；其通知窗口无该仓库条目。owner仍能读取；owner UI退出后旧会话GET401 |

`errors:[]`；报告明确`frontendVerified:true,upstreamMocked:false,seededBusinessRows:false,fullBusinessAcceptance:false,noReviewSubmissionOrMerge:true`。四张1440px截图已查看：只读代码、真实上传回执、真实通知、撤权后无旧私有内容；不是模拟浏览器截图。

## 4. 最终总回归与证据保护

主浏览器205/205（4.5分钟）、课程/Pages7/7（17.0秒）严格串行通过，保存新报告后恢复原始164份历史证据，逐文件摘要一致；`browser.log`、`browser-full-report.json`、`campus.log`、`restored.json`随Git。不覆盖旧历史报告冒充本轮报告。`cleanup.json`证明4298/4299/4597/4498本轮监听已关闭；原4484/3180仍无监听未重启，原checkout两份未跟踪文档摘要保持之前记录、没有写入。

源码manifest涵盖342份server/src/shared/scripts及package.json/lock实际受测字节，已核对安装用lock与当前lock语义一致；40份原始证据文件加SHA256SUMS随Git保留，日志单独force-add并用.gitattributes禁文本归一化。最终从git show逐项复算SHA256，不能只在作者磁盘上校验。

## 5. 复现与仍未完成

**安装前先确认node_modules不是指向他人/共享checkout的junction**；本批先建立隔离安装再换本工作区链接，不可照抄npm ci去重装共享目标。

```powershell
npm ci
npm audit --json
node --import tsx --test server/static-serving.test.ts server/label-lifecycle.test.ts server/issue-metadata.test.ts
npm test
npm run build
$env:ISOLATED_GITEA_PORT='4597'; $env:ISOLATED_PORTAL_PORT='4498'
node --import tsx scripts/verify-collaboration.ts --label-lifecycle-gate
node --import tsx scripts/verify-collaboration.ts --integrated-roles-portal
# 先备份docs/evidence，以下严格串行，分别保存报告后恢复历史文件
$env:CI='true'; $env:TEST_PORT='4298'
npm run test:e2e
$env:PAGES_PORT='4299'
npm run test:campus
```

这是真实双角色的**受限闭环**，不是覆盖全部F01–F27的非作者签收。仍未完成：旧审核草稿隔离/安全提交、实际Fork同步、Release附件/编辑等、Projects、可靠通知投递、全站容量与真实运行交接等。学校统一登录排除；A/C独立签收及任何上线授权仍单列。F04/F05/F06/F10和本三批均未随历史PR7进入main，不称已经部署。
