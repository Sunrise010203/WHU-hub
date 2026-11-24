# P0 排程配置异常收口（2026-11-24）

## 结论与边界

- **P0 本地验收通过**，不是 R02.4 或全 B 完成。45 目标仍为 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，全量 goal active。
- 候选基线 `4d96f510f27ec5323aa445f15b11f24aa934a680`；用户已授权每个阶段验收后同步 GitHub main，当前待远端集成验证。没有部署、生产启用、A/C 独立代签或扩大身份/资源授权。
- 原历史正常 archive 的 UNCERTAIN 日志缺内部 trace；**不能确定以下竞态是该次失败的唯一原因**。本轮确实复现同症状的实际提交/只读核对/原始错误链并修复确定缺陷，不以多次跑绿代替诊断。

## 可复现错误与最小修复

1. 其它 SQLite 最后连接关闭时会 unlink/recreate WAL/SHM；原路径检查在 existsSync 与 realpathSync 间观察到消失，抛 ENOENT。
2. 全新隔离临时目录、独立真实 SQLite 进程、无文件系统 mock：路径诊断首轮即失败。worker 诊断仅在归档实际 COMMIT 后的 audit 回调启动 peer churn，复现 UNCERTAIN/cause ENOENT；实际 revision2、archived=true、history[1,2]，当前授权公共 GET200，native 业务写0。
3. 首个“ENOENT 且缺失才回退父目录”方案仍因快速重建失败，原件保留。最终仅对其它库**生成的 regular/缺失 sidecar**采用 canonical parent+filename；链接仍完整 realpath。自己的 DB/sidecar、其它 main DB、static roots、权限错误、hardlink/nlink/dev/ino 与当前授权/CAS均不放宽。
4. 修复后真实独立 peer churn 的500次路径检查零错误；同一真实提交后归档诊断返回成功、revision2和完整历史不变。没有自动业务重试、重复追加或假回滚。
5. worker UNCERTAIN 保留原始内部 cause；HTTP 仍仅返回原错误，不泄露 cause/路径。移除临时 console 原始异常日志。不改 Go/native、SQL schema、scope、开关默认值或公共409语义。

## 最后候选验证

|验证|结果|
|---|---|
|配置 path/routes/store|79/79，0 skip|
|直接相关 portfolio/recursive/resource/config|281/281，0 skip|
|标准默认并发 `npm test`|4403/4403，0 skip，退出0|
|`npx tsc --noEmit` / `npm run build`|均退出0|
|真实 OAuth 配置 / 旧资源预览|原四scope双身份10组 / 11组全部通过|
|真实重启与只读边界|native两次独立重启；portal/写禁用/独立默认关闭重启通过；native业务写0|
|旧证据逐hash保全|87索引、7947制品、37patch/native、1133旧源、5交付存档不变|

真实运行 `.runtime/phase2-isolated-1795504228738`；精确 binary SHA256 `335001209abd2e674a1bb6fb8d9620b9ae7b37728ea704de45ce67cabbbb920a`，native commit `a8bf87ad67498fe2950969b0a0cbb335796582c1`，未修改或替换原生构建。自己的实例停止、4786/4686端口释放，不停止既有服务。

## 保留失败与证据位置

- 原归档失败 `.runtime/r02-project-scheduling-config-api-20261124/tests-full-intermittent-archive-failure.log`：SHA256 `74b60e14b696b34e1359277bf7f29a98af498aecdcc444e55fc54bf6e5a1ecbd`。
- 旧默认全量 Git runtime 失败、concurrency4控制成功、cause-loss RED、path有效RED、真实peer竞态与首修失败均保留；不放宽 Git 门禁或删断言。
- `native-race-before.json` 曾被首修运行误覆盖，已从未覆盖的原始 `native-race-before.log` 精确重建；JSON明确作为重建摘要，不冒充原件。
- Windows创建文件symlink为EPERM；对应测试用真实junction并仅mock最终file target，不声称真实文件symlink验收。hardlink、junction-parent、实际SQLite竞态均真实执行。
- 原始证据在 `.runtime/r02-project-scheduling-config-api-20261124`、`.runtime/p0-scheduling-config-closeout-20261124`、`.runtime/p0-scheduling-path-race-20261124`；候选源码另作快照，验收器核对退出码、计数、真实结果和旧保全后冻结。未运行旧的过时finalizer。
- 逐文件位置/大小/SHA256：[索引1](p0-scheduling-path-race-20261124-artifacts-1.csv)、[索引2](p0-scheduling-path-race-20261124-artifacts-2.csv)。原始日志/数据库不进Git；本机外置制品不代表永久远程留存。

## 后续

先保留远端main现有功能与生产禁用保护，解决历史分叉并做集成验证后同步；再按优先级启动 R04.1。配置保存不是日期应用、跨Project原子事务、全局资源预订或生产容量签收，R02.4其余范围仍待完成。
