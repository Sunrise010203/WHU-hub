# B 第二批验证记录（2026-11-10）

工作区 `C:\Users\Sunrise\.codex\worktrees\b-backlog-completion\repository`，基线 `5ca8638cab18e066b8a6752b266d9da80f218c64`，保留第一批账户全部修改及历史证据。本批实现/限制见 [接口交接](../backend-version-lifecycle.md)。

## 单元、HTTP、持久性与构建

- 二进制用例先因缺少导出失败（`binary-red.log`）；组织转移用例先因缺少方法失败（`org-transfer-red.log`）。refs沿用已测读取/命名校验，新增5组服务用例及HTTP独立开关/CSRF验证，不将其描述成全部先红后绿。
- 本批新增18项测试：二进制严格编码/原子树/旧文本边界/未知结果与撤销；refs精确对象/命名空间/默认分支/保护/权限/旧SHA/晚到回执；组织资格/ID/同名/开关/持久资源锁/只读核对；默认关闭/维护/CSRF。已有SQLite跨连接/重启测试追加新kind保持uncertain及锁的验证。
- 最终专项81通过（包含原有受影响用例）；全服务581通过（首批563）；TypeScript/Vite构建通过。日志 `.runtime/b-completion/version-unit.log`、`version-full-tests.log`、`version-build.log`。

## 原生门禁与真实OAuth

```powershell
$env:ISOLATED_GITEA_PORT='4790'
$env:ISOLATED_PORTAL_PORT='4791'
node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --version-lifecycle-portal
```

最终 `.runtime/phase2-isolated-1794311483958/`：

- `version-native-report.json` 4组：scoped PAT门禁验证任意字节/空文件的单父原子提交；native rename/default/delete授权；annotated tag对象与commit分开；错误If-Match仍204（非CAS）；本人组织立即转移后同一ID、private、历史和Issue保留。
- `version-portal-report.json` 6组：两个独立账号真实Edge/OAuth精确4 scopes；二进制增改删、字节与父提交/main不变；规范编码/CSRF/read-only/撤权/旧文本拒绝；原生rename/default及typed tag删除；旧SHA/保护分支和原生tag保护；组织转移+未知回执核对；元数据审计与登出失效。
- 组织转移丢回执是**原生响应返回后注入的故障**，不谎称自然断网。实际仓库已到目标组织，journal=uncertain；原编号重发409无重派发；只有明确只读reconcile才completed，其他账号查询404。
- 夹具用户/组织/仓库/日志/SQLite均新建，准备组织使用独立scoped token，产品OAuth仍read:organization。没有模型、Runner、外部导入、SSH/LFS实体写入或仓库内容执行。报告与日志不保存密码/token/client secret；原生隔离配置/数据库不分发。
- 保留两项排障事实：首次复用刚推送删除的仓库转组织，Windows native目录rename被Git后台句柄占用而500（旧夹具日志 `.runtime/phase2-isolated-1794310733532/log/gitea.log`）；改用独立新仓库才通过，产品没有添加自动重试。第一次OAuth脚本错误期待源身份变化返回403，实际正确返回409，已修正断言后全新重跑通过。

## 既有回归与部署边界

完整浏览器200通过（4.0分钟，隔离端口4792）；课程/Pages7通过（16.2秒，4794/4795）。日志 `.runtime/b-completion/version-browser.log`、`version-campus.log`；生成的JSON/截图复制到该目录的 `version-browser-tests.json` / `version-browser-screenshots/`，已还原历史跟踪截图/JSON，不把它们混入功能diff。两个构建串行，不共享运行中的静态产物清理。

原main工作区仍仅保留用户原先未跟踪的自主Agent计划，真实环境文件、数据库和4484/3180服务均未写入/重启；两健康端点仍200。新子开关保持默认false；既有回执只追加新kind兼容识别和label，没有新增管理页面入口。不代签A/C或生产验收，不宣称其他B批次完成。
