# Fork 自身父图预览：作者验证证据

日期：2026-11-10。独立工作区，基线 `5ca8638cab18e066b8a6752b266d9da80f218c64`。真实 `.env`/数据/服务不动，旧compare门禁仍NO_GO；不提交/推送/部署，不代签A/C。

## 代码与测试

- `server/fork-sync-preview.ts`、路由、共享类型、app注册、默认关闭开关；契约 `docs/backend-fork-sync-preview.md`。
- `server/fork-sync-preview.test.ts`：31通过。四态、只读第三方、二父/多根、无关历史、缺失/重复/循环/错误SHA父、128/129边界、17父/8MiB超限、阶段预算、双权限/身份/分支变动、最终撤权、logout、parent URL忽略、strict query/flag、Demo无伪造。
- 真实OAuth涵盖同树异史；合并图/畸形图/配额/时钟/logout中途等由合成服务夹具验证，未冒称均是自然发生的原生故障。
- 红灯因新模块缺失，日志 `.runtime/b-completion/ancestry-red.log`。初次实现26/28：测试误期望原路径rename后409（实际404隐藏）及错误信封顶层code；修正断言，不放松授权/实现。后续28与最终31均通过。
- 受影响Fork专项初次111通过（当时新增28）；最终全服务 **612通过、0失败**（新增31），日志 `ancestry-full-tests-final.log`。TypeScript/Vite构建通过，`ancestry-build-final.log`；保留原有大chunk警告，无新构建错误。
- 最终源码SHA256清单：`.runtime/b-completion/ancestry-fingerprints.json`，只含路径与哈希，无凭据。

## 原生与真正 OAuth

最终全新实例 `.runtime/phase2-isolated-1794312966165/`，Gitea28.2.0，端口4796/4797：

- `fork-ancestry-native-report.json`：4组，`GO_BOUNDED_OWN_PARENT_READS`。自身固定SHA父闭包，无PR；外来提交/文件前后404，refs/PR不变，撤去源权限后上游也无副本。
- `fork-ancestry-portal-report.json`：6组，`realOAuth:true, complete:true`。三账号真正浏览器OAuth，精确原有四scope，无扩大授权；非owner、双read-only用户四态；上游owner缺Fork授权拒绝、显式grant后可读；同树异史；strict/stale；撤权/logout。
- 仅预览阶段的仓库流量均为GET自身branches/commits或ID授权读取，没有compare/import/fetch/clone/PR/ref调用；前后外来commit及文件404。授权grant变动及contents写入只用于独立的虚构夹具准备，不算产品写入口。
- `report.json`范围为 `FORK_ANCESTRY_NATIVE_AND_REAL_OAUTH`，不是完整历史integration套件，也不是同步写入验收。

失败/标签修正历史保持可查：

1. 初次原生 `.runtime/phase2-isolated-1794312522428/` 四项通过，但harness scope误落到旧默认 `COMPLETE_INTEGRATION`；已为新模式添加精确范围并全新重跑，初报告不能当完整集成通过。
2. 初次OAuth `.runtime/phase2-isolated-1794312860805/` 已通过四态及授权，流量断言因登录后首页后台读取PR列表而失败。保留 `ancestry-portal.log` 与不完整报告；改为 `staticRoot:false` 的纯后端验证门户，隔离首页无关流量，全新原生/OAuth最终4+6通过。没有放宽“预览不读取PR”的断言，没有加写重试。

## 已有页面与环境

- 课程/Pages **7通过（17.8s）**，端口4800/4801，`ancestry-campus.log`。
- 首轮浏览器199通过/1失败：构建与页面回归并行，Vite重建dist期间登录首页404，超时于“进入示例工作台”，并非新预览请求失败。保留 `ancestry-browser.log`、`ancestry-browser-tests-initial.json`、`ancestry-browser-initial-failure/` 的trace/截图/上下文；未改前端或测试断言规避。
- 构建完成后串行重跑完整浏览器套件：**200通过（4.3m）、0失败**。最终日志 `ancestry-browser-final.log`、JSON `ancestry-browser-tests-final.json`。最终截图另存 `ancestry-browser-screenshots/` 后，仅还原本轮生成的8份已跟踪历史PNG；没有截图/旧报告差异混入实现。
- 原4484/3180健康检查均200；原checkout仍只有原先未跟踪的自主Agent计划，未改其服务或配置。
- 最终受测源码指纹未变，`git diff --check`通过；4796/4797/4798/4800/4801无本轮遗留监听。新能力仍默认关闭。

## 尚未完成

实际同步写入、长历史/多层Fork、高级PR/保护、贡献关系全量、其它B职责、A/C独立验收、生产部署均未完成。新接口默认关闭，没有新增前端入口。此方案避免本接口主动扩大对象可达性，不修复/删除旧原生操作已产生的副本，不外推所有Gitea版本与协议安全性。
