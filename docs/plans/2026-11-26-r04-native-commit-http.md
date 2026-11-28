# R04 当前原生HTTP路由的COMMIT确认故障

承接`6470da3`，单代理，原A6范围。旧`3ed5d29`独立helper证据不重标当前；不改产品/旧源码/47补丁/冻结binary。

1. 新ignored `.runtime/r04-native-commit-http-20261126`，核对32旧索引3432制品、1097产品源与clean`ec26962`/b421a17f/1718 static。→ 新库及普通双账号、db/file真实provider，双native进程4931–4932顺序运行。
2. 使用Go `-overlay`只替换当前models/db/driver_sqlite_modernc.go的注册包装和验证器驱动代码，独立构建明确标记的测试Web binary；产品源不写入。→ 未armed时真实驱动正常；仅在选定目标撤销事务内已写revoked后消费一次私有arm。真实rollback后返回确认错误、真实COMMIT成功后返回确认错误分别各一次，不伪造HTTP响应。
3. 通过真实原生HTTP本人撤销触发两模式；测试进程与精确冻结Web控制进程均只读核对active/revoked、旧凭据/remember与控制组、同事务审计/actor版本。→ 错误不能假报成功、不盲重放；实际两个native停止并以冻结binary重启，再核对终态与控制身份。
4. 标准及overlay相关完整原生包、构建元数据/精确overlay差异、真实日志/凭据去敏和32旧索引保全，停止自建进程后冻结/本地提交。→ 明确测试Web binary不是原冻结binary，不宣称生产磁盘故障/其它驱动/数据库或完整A6/A8/A11/A12；全B goal active，不推main/启生产。

## 本批结果

四步完成：db/file各4组真实HTTP COMMIT/重启链，两种模式各注入一次，另各完成双冻结native实际marker表故障401/500与恢复终态/控制组。标准和overlay各7完整Go包141顶层/340通过事件、0 fail/skip；89实际私有值零命中，32旧索引3432制品/1097产品源及1718 static保全，12个自建native生命周期结束。初始相对gofmt路径ENOENT、扫描器路径更正及Windows清理警告保留；无产品变更/成功撤销重放。测试binary不冒充冻结binary，边界见[证据](../evidence/2026-11-26-r04-native-commit-http.md)。
