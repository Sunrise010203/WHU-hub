# R04 最终候选双provider会话撤销与竞争

承接`afd8235`，继续既有A5/A6，不新增产品功能或替换旧冻结制品。新ignored `.runtime/r04-final-session-providers-20261126`，精确clean ec26962/47补丁/b421a17f binary/1718static；新db与file各独立DB370，各两个native OS进程/独立队列和索引，顺序运行4891–4892与4901–4902。

1. 核对29旧索引2768制品和1097产品源；新普通owner/other账号、另设仅用于impersonation拒绝的隔离admin夹具。→ 不使用admin代理本人或扩大OAuth scope，生产/Actions/SSH关闭。
2. 每provider至少两个独立真实浏览器上下文完成密码+remember及会话页；核对本人单个/其它/当前、分页外真实登录、他人/CSRF/impersonation拒绝、同remember双实例赢家及撤销顺序、真实审计ABORT回滚。→ 终态及remember删除/控制账号逐项一致，不靠seed目录或重放成功撤销。
3. 从精确当前源码独立构建provider探针，真实登录store先Set无敏感夹具值，撤销提交后屏障放行实际Release。→ 0047下不是把只读TTL续期误称数据迟到写；旧proof及旧完整/remember凭据跨两个冻结Web进程仍拒绝。实际native双进程重启后再核对终态与控制组。
4. 相关完整原生包/构建身份、实际捕获凭据及SID/hash去敏、全旧制品保全、停止本批浏览器/进程后冻结SHA索引。→ 失败保留，产品缺陷先有效RED再最小修复；纯验证器修正不得伪称产品RED。

普通source轮换、首次启用/历史升级、原生COMMIT确认、门户A7/A8与A11/A12按原矩阵分别核定，不以本批替代其完整边界或独立签收。45目标仍12 VERIFIED / 2 IN_PROGRESS / 31 TODO，全B goal active；完整阶段验收前不推main，生产另需批准。

## 本批执行结果

四步完成；db/file各八组真实当前链、双native实际重启及32组旧凭据拒绝通过；10完整Go包160顶层/383通过事件，0 fail/skip。无产品变更，八失败回执及验证器修正保留。29旧索引2768制品/1097产品源和1718 static保全，实际捕获622私有值零命中；自建浏览器/native全停。范围与未覆盖边界以[当前证据](../evidence/2026-11-26-r04-final-session-providers.md)为准，不签完整A6/R04.1。
