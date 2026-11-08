# A-04 本地前后端接通

本批按用户指令在 `D:/WHU.hub` 本地推进，保留已有工作台、滑动选中、面板调宽和轻量/专业双模式。未推送 GitHub，未发布 CloudBase，未改现有 `.env` 或原 Gitea 数据。根目录仍是解压源码目录，没有 `.git`，本批属于有来源清单和备份的源码整合，不是 Git merge。

## 来源与改动

B 分支固定在 `2c0d51105754ad15f8a06600dfbbc9eb32706a43`。100 个后端、共享契约、验证脚本和交接文件的 Git blob SHA1 与固定提交的树逐一核对后整合。清单、原文件和原 UI 快照位于 `.runtime/b-integration-20261107/receipt.json` 与 `before/`。没有覆盖 `src` 为 B 的旧版 UI，没有新增依赖。

- 工作台用 `/workspace/repos` 聚合仓库、最近提交、直接协作者摘要和待审核 PR。聚合失败显示重试，不能降级为零或空名单。项目列表仍兼容原仓库分页接口。
- 创建项目增加场景选择；课程作业在 UI 锁定成员可见，并由 B 的场景策略执行最终约束。设置页也按课程场景 topic 禁用可见范围切换。
- 项目导航和轻量项目卡片进入站内 `/repo/:id/upload`，不再仅跳转原生协作空间。
- 上传抽屉支持文件、文件夹、拖放、手工编辑文本与删除项；跳过缓存目录，明确显示不支持与超预算的原因。
- 专业模式显示基线到新分支的流向、逐行文本 Diff、完整 SHA 与提交确认；成功后进入已有 PR 创建表单，预选真实分支，不自动提交 PR。
- 轻量模式调用 B 的自动 PR 接口；初次创建、同 PR 安全追加、关闭后单独确认重新打开均使用当前会话身份。后端未开放安全追加时按钮禁用。
- 一个上传草稿固定其创建时的模式。收起抽屉后切换顶栏模式不会暗改提交目标；“按当前模式新建草稿”明确清除旧草稿后采用新模式。
- 所有写入使用 CSRF 和固定 SHA，不自动重试。旧 SHA 必须重新读取并核对，内容变化的文件必须逐个选择保留现有版本或采用本次上传，再次确认。未知结果记录目标元数据于当前浏览器会话，刷新仍锁定重复写入，只提供只读核对入口；不存文件正文，不假称回滚或自动覆盖。未提交草稿只在当前页面内存中，浏览器返回可能丢失草稿；刷新/外链离开有离开提示。
- 模态面板不透明、隔离背景焦点，支持 Escape 收起、键盘焦点循环；无权限、归档、空仓库均给出明确限制。

主要实现：`src/WebUpload.tsx`、`src/web-upload-data.ts`、`src/web-upload.css`、`src/Collaboration.tsx`、`src/Workbench.tsx`、`src/RepositoryCard.tsx`、`src/api.ts`。

## 本地查看与重跑

本节原为示例预览记录。用户随后授权真实本机验收，4484 已切为持久化 Gitea 模式；当前启动、账号和验收步骤见 [真实本机验收](A-04-local-real-acceptance-20261107.md)。下方 `preview.ts` 命令仍会启动示例模式，请勿与新的真实入口同时使用。

```powershell
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vite/bin/vite.js build --logLevel warn
node node_modules/tsx/dist/cli.mjs .runtime/b-integration-20261107/preview.ts
# 另一个终端
node node_modules/@playwright/test/cli.js test --config .runtime/b-integration-20261107/playwright.config.ts
node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --a04-ui
```

真实验收脚本只使用本地已安装的 Gitea 28.2.0 二进制，创建新的 `.runtime/phase2-isolated-*` 数据库及 OAuth 测试账号，使用 4580（Gitea）和 4480（门户）端口，结束后关闭本次创建的进程；端口已占用则退出，不停止原服务。只有这个一次性环境启用网页写入和自动 PR/追加，不改变全局开关。

## 验证与边界

服务端基线 427 项、完整浏览器 77 项通过。最后修正 Diff 末尾换行显示后，受影响的上传 10 项和 5 个 EOF 断言再次通过；TypeScript 检查与最终构建通过。7 组真实 Gitea/OAuth UI 检查通过。最终结果、文件指纹及已实际查看的桌面/手机截图位置记录于 `.runtime/b-integration-20261107/qa.json`，避免把旧轮次计数混用。

真实 Gitea/OAuth 验收包含课程场景私有创建，专业模式三文件原子提交和 PR 表单，轻量创建、同 PR 追加、单独重新打开，以及第二个真实只读身份拒绝；逐次读取 Git SHA、文件内容、提交父节点和 PR 身份/编号，确认受保护 main 未变。另有合成传输夹具检查 403、409、未知结果、不支持追加、二进制/预算、文件夹缓存过滤和移动布局；这些夹具不冒充真实 Git 写入。

当前预算沿用 B：1–8 个 UTF-8 文本文件，单文件 48 KiB、总新内容和总旧内容分别不超过 192 KiB，完整目录少于 1000 条。二进制、符号链接、子模块和工作流配置不支持。秘密扫描尚未接通；不是任意项目完整上传或行级三方自动合并工具。合并后的自动新一轮和已删除草稿分支恢复由 B 继续维护，目前明确阻止重建或覆盖。

真实 AI、独立执行环境、CI、OSV、安全扫描和生产部署没有在本批验收；已有 AI 测试使用模拟模型。未宣称 A/B/C 整个项目完成。可复用候选经验是“前端未知写入回执锁定 + 显式刷新 SHA 冲突 + 隔离真实 OAuth 验收”；没有自动写入 WPS 共享知识库。
