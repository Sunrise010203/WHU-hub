# R04 历史binary/schema升级与首次强制启用

承接`daf18d9`，按已批准A6单代理执行。新ignored `.runtime/r04-historical-upgrade-20261126`，只操作新隔离库；旧候选、binary、索引和现有部署不动。

1. 核对31旧索引3299制品、1097产品源；历史clean`a8bf87a`/binary33500120和当前clean`ec26962`/binaryb421a17f、各自模板/资源身份。→ 两份冻结binary逐hash复制，不重新构建或混用未来模板。
2. db/file各新独立库、普通双账号、双native进程，顺序使用4921–4922。历史binary实际创建DB368及密码/remember会话；排空后当前binary迁移到DB370并重跑迁移。→ 真实旧session存储/remember/user原行和字节不变，新增族/审计/marker表空、绑定默认0，幂等；不是手造旧schema或同binary关闭模式替代历史升级。
3. 当前默认disabled仍接受实际遗留认证；补当前disabled登录，然后排空并首次强制启用。→ 旧/disabled完整/session-only/remember-only均拒绝且不收养；新密码登录建族、关闭配置拒绝启动、marker与新身份重启保持；当前撤销及实际再重启终态/控制组保持。
4. 相关完整Go包、实际日志/凭据去敏和原件保全、自建进程停止、逐hash核对/冻结/本地提交。→ 不签其它历史版本/数据库、binary降级、真实运维窗口或A12；原生COMMIT未知/门户A7/A8/A11剩余继续，全B goal active，不推main/启生产。

## 本批执行结果

四步完成，db/file各六组真实历史升级/首次启用/撤销/重启通过；5完整Go包117顶层/280通过事件，0 fail/skip。126实际捕获私有值公开材料零命中，31旧索引3299制品及1097产品源保全，24本批native生命周期全部结束。旧static缺frontend manifest与Windows临时SQLite清理警告原件保留，不宣称历史UI全绿；数据升级和限制见[证据](../evidence/2026-11-26-r04-historical-upgrade.md)。无产品变更，不签完整A6/R04.1。
