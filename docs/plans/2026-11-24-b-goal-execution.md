# B 全量 goal 执行记录（2026-11-24）

## 目标和授权

- 2026-11-25接续检查点：设计已获用户“通过”，R04.1已IN_PROGRESS；原生持久会话族内核局部完成，四完整包/fmt/相关Linux lint与0038/38补丁重放通过，尚无运行时接线/新binary。详见 `docs/evidence/2026-11-24-r04-native-session-core.md`。45项为12 VERIFIED/2 IN_PROGRESS/31 TODO，不推内核片段、不启生产；直接继续同一批准设计的原生认证集成，不再次索要设计批准。
- 同日下一检查点：5632581/0039增加持久单调标记/启动防降级、默认关闭开关和Session.Verify证明消费端；四完整auth/迁移包81顶层/202通过事件、fmt/七包Linux lint/router编译及39补丁tree通过。完整setting包15失败与5353f1d原包源/测试overlay基线相同，不删断言、不伪报全绿。下一步按 `2026-11-25-r04-native-session-enforcement.md` Task2继续完整登录/轮换及remember，尚无新binary/实际启用/完整R04.1，不push此片段。

- 当前 goal active：按 `2026-11-24-b-priority-order.md`，保留12已验证目标，先P0，再顺序完成33剩余业务目标及最终F01–F27/A/C独立验收。不得按接口、测试或内部内核计完成。
- 接续原对话 `01a1c4fa-8e6b-77a0-8b55-65f3af85f8f6`，实际工作目录仍为该对话的 b-backlog-completion/repository；当前 app 因原对话持有工作树而拒绝再次附加，命令显式指定此路径。原对话读取时 idle，不向其它对话发消息。
- 用户新增授权：每完成一个阶段目标同步 GitHub main。仅在完整阶段验收后整理明确提交范围、fetch核对远端、非强制集成并验证后同步；不把未完成内部片段当阶段完成，不覆盖他人更改，不由此启用生产或部署。
- 原计划和历史证据的“不push”是旧时点约束；新授权仅替代后续已验收阶段的GitHub同步边界。

## 当前 P0（进行中）

1. 原工作树 HEAD `4d96f510f27ec5323aa445f15b11f24aa934a680`；继承16个已暂存文件及worker诊断未暂存改动，不清除原暂存区。
2. 原始归档失败：全服务4389/4388通过/1失败，`project-scheduling-config-routes.test.ts:45` 预期200但返回UNCERTAIN。原错误链尚未捕获，不能认定抖动或无害。
3. 随后诊断全服务4389通过、12轮happy专项通过，只是未复现，不作为原因定位或修复证明。
4. 本轮独立目录 `.runtime/p0-scheduling-config-closeout-20261124` 保留继承的暂存/未暂存patch、状态及新的诊断日志；不覆盖旧失败。
5. 验收出口：确定实际提交/审计/读回及失败原因，保留有效回归，专项/全量/类型/构建及受影响真实链通过；正常archive无意外UNKNOWN，提交后确实失去证明仍UNCERTAIN且不盲重试。

## 后续顺序

P1：R04.1 → R04.2 → R04.3 → R08.3 → R08.2 → R07.4。
后续P2–P5逐目标按优先级原表，不改原范围或依赖。R02.4保持IN_PROGRESS；真实Runner、存储/备份、模型预算及A/C独立签收按各自明确授权核对，不预先统标阻塞，不以mock结项。

## GitHub基线

已fetch；远端 `origin/main` 为 `ba0f4f9`。当前分支与main分叉：远端独有9提交，本地独有221提交。后续同步必须审查/验证集成，不能直接覆盖main或只看当前批次16文件误称完整同步。

## 本轮诊断进展（尚未收口）

- 新全量 `full-diagnostic-1.log`：4389测试、4388通过、1失败（退出1）；本次正常配置create/update/archive/restore链通过，原archive故障未复现。唯一失败在既有 `fork-sync-git.test.ts:45` 的 `cat-file -t` 门禁，返回FORK_SYNC_GIT_UNAVAILABLE；未修改或放宽Git保护，也未把此失败掩盖为通过。
- 原继承源码类型检查退出0。
- 新增可编译因果链RED：create/archive实际提交后审计抛错被包装UNCERTAIN，但原始cause丢失，两项失败；UTC日期跨日控制项通过。初次测试代码存在返回联合类型读取错误，保留types-new-tests.log；修正夹具后types-red-compiled.exit=0，cause-red-compiled为3项/1通过/2失败，不用类型错误代替有效RED。
- 当前最小修改仅让UNCERTAIN内部Error保留原始cause，不改变409、授权/CAS、回滚判断或客户端错误正文；原worker诊断日志暂保留以继续定位原归档失败。针对正常归档、已提交审计失败/字段变化/撤权以及只读历史核对正在验证。
- 这只改善UNKNOWN分类/错误链证据，**不是原偶发archive故障原因已定位或P0完成**。没有阶段签收，也没有向GitHub main推送未验收代码。

- 因果链最小修复后的6项定向全部通过（cause-green.log，退出0），涵盖原正常归档/恢复链、create/archive审计失败后的已提交历史及禁止重复追加、跨UTC日控制、字段证明变化和提交后撤权。已保全87旧索引/7947旧制品、37补丁/native、1133旧源及5交付存档，逐hash退出0。
- 新增HTTP归档审计失败隐私回归，确认内部cause不进入错误正文；正在重跑配置routes/path/store全专项。类型检查和构建已退出0。
- 将完整服务测试以原断言、相同全部文件、显式concurrency=4再次控制验证；不增加Git超时、不删测试，也不覆盖默认并发下失败日志。此控制验证仍不能单独证明旧archive故障原因或替代P0出口。

- 全配置专项最终69/69通过（targeted-final.exit=0），含真实SQLite事务、丢COMMIT确认、四种进程退出、三轮独立进程CAS竞争、HTTP cause隐私与正常归档/恢复。类型与构建均0，diff --check通过。原失败仍保留，P0未签收。
- 追加独立诊断：同一真实SQLite配置串行20轮archive/restore（40次写入、41条不可变历史），异常时先只读输出head/历史数和native写次数以区分未提交/已提交；这不是业务自动重试，也不修改保护或替代原回归。

- 串行20轮真实SQLite archive/restore诊断全部通过：40次实际写、41条连续不可变历史，无原生业务写、无UNKNOWN（archive-lifecycle-stress.exit=0）。与原12轮/本轮正常链一样，这仅说明本次未复现，不能倒推历史失败无害。
- 旧 `finalize-project-scheduling-config-api.mjs` 仍含26/267/4389和16文件等旧候选假设，且缺原archive故障结论；不得直接运行旧finalizer或冻结未验收批次。后续以实际候选、运行结果、允许的GitHub同步政策和保全清单更新签收步骤。

## 本轮最终检查点（P0 仍进行中）

- 全服务控制运行（明确 `--test-concurrency=4`，全部原测试文件/断言）：4393测试，4393通过，0失败/跳过，退出0；运行572秒。默认并发的4389/4388通过/1个Git运行时失败日志保留，不被此次成功覆盖。
- 配置专项69/69、类型检查、构建与旧制品逐hash保全均通过；20轮归档/恢复诊断通过。原archive偶发错误本轮未复现，实际失败的原始内部原因仍未取得，不能宣称已修复原故障。
- 本轮确定改动：UNCERTAIN保留内部原始cause，补4项归档/创建已提交历史、跨日控制、客户端隐私回归；不改409/授权/CAS/SQL存储/原生/Go/开关，不重试业务。原worker临时console诊断仍保留，待原故障定位后决定移除或按现有安全日志规则收口。
- 保留原暂存区，新增修改尚未提交。没有完成的阶段可同步，故尚未push/merge main，也未部署。下一步继续P0原故障定位/证据收口；不越过P0启动R04.1，不把本轮诊断改进计业务目标完成。

## P0 真实竞态复现与候选修复（待最终真实链收口）

- 在全新临时目录、独立真实SQLite进程开关连接、无文件系统mock下，复现其它库WAL/SHM在existsSync与realpathSync之间消失的ENOENT；worker归档诊断只在实际COMMIT后的audit回调开始peer churn，复现UNCERTAIN/cause ENOENT，revision2/archived=true/history[1,2]，当前授权GET200，native业务写0。历史原失败没有内部trace，不能宣称本竞态是其唯一确定原因。
- 最小修复：仅其它库自动生成的regular/missing WAL/SHM使用canonical parent+filename；链接仍完整realpath，其它main DB、排程自己的文件/sidecar、static路径及nlink/dev/ino保护不放宽。首个“ENOENT且缺失才fallback”方案仍因快速重建失败，原件保留。修复后真实peer churn 500次路径校验无失败，真实提交后archive同诊断通过。无业务重试。
- 内部UNCERTAIN保留cause，HTTP不泄露；移除临时console原始异常日志。不改公共409、身份scope、授权、CAS、SQL或Go/native。增加10项path和4项cause/隐私/跨日回归。Windows文件symlink创建EPERM，link测试使用真实junction并仅mock最终file target，不冒称真实文件symlink验收；hardlink/junction-parent和独立SQLite竞态均真实。
- 最终候选配置专项79/79、相关281/281、标准默认并发npm test 4403/4403（零skip）、tsc及build退出0。旧默认Git运行时失败和concurrency4控制成功均保留。真实四scope双身份配置10组已通过，旧资源预览11组仍运行；完成前不冻结/提交/推送。
- native-race-before.json曾被首修运行误覆盖，现从从未覆盖的原始native-race-before.log精确重建；明确标注重建，不冒充未改原件。证据位于.runtime/p0-scheduling-path-race-20261124。
- 原生37patch/binary、87旧索引/7947旧制品、1133旧源/5交付存档逐hash保全通过。Git集成无副作用预探测14冲突，尚未真正merge；远端main的轻量文件、报告/贡献及生产禁用保护必须保留，验证后才同步。

## P0 本地验收出口

最终真实链已全部完成：全新phase2-isolated-1795504228738，原四scope双身份配置10组+旧资源预览11组，native两次独立重启、portal与默认关闭/只读开关重启通过，业务native写0、自己的实例退出且端口释放。配置79/相关281/标准全量4403、类型/build通过；P0本地收口，历史原失败唯一根因仍无法追溯。最终摘要与逐hash索引见docs/evidence/2026-11-24-p0-scheduling-path-race.md。下一步仅集成/验证/同步main，再启动R04.1；R02.4和33未完成目标不加完成数，未部署/未启生产。

## P0 main 集成验收

本地候选0271e66与远端ba0f4f9的14文件/22块冲突已逐块处理，保留远端双工作区/文件、项目举报、贡献、完整数据库备份及生产禁用保护；不覆盖main。修复重复导入和六种UI字段类型边界，不启高级类型；只纠正浏览器原测试旧模式标签。标准全量4440/4440、浏览器43/43、类型/build、原四scope双身份配置10组+旧预览11组及native两次/portal开关重启通过。首轮类型/浏览器/真实夹具创建取消均保留，原保护/产品deadline不改。集成记录见docs/evidence/2026-11-24-p0-main-integration.md；验收后执行正常非强制main同步，具体远端hash见本对话Git回执。无生产部署/启用，不增加业务目标完成数；同步后按序进入R04.1。

## R04.1 原生完整登录/轮换局部检查点（2026-11-25）

native2544096/0040完成接线计划Task2，40patch独立index精确tree重放；六完整相关包99顶层/239含子测试pass事件、fmt/Linux lint通过，三个有效行为RED与两项测试夹具首轮失败均保留。真实file/db证明旧proof/迟到Release及CAS前撤销拒绝，独立完整认证可创建不同family而不复活旧族。57制品及最终12源码快照冻结，前112制品逐hash一致。见docs/evidence/2026-11-25-r04-native-session-login.md。Task3 remember与退出接线正在实施，Task4本人页面和真实各认证仪式/多实例/新binary仍缺；不启用flag、不推中间内核。完整R04.1和全B仍active，12/2/31不变；阶段完整验收后按授权同步main。

## R04.1 remember/退出局部检查点（2026-11-25）

native912b57b/0041完成Task3接线局部冻结：完整登录remember绑定当前family、旧未绑定不收养、同事务旋转token及SID/gen/期限、到期cookie恢复同family、普通logout同事务终态及审计；原impersonation退出分支保留。41patch独立index精确tree重放，六完整相关包113顶层/266含子测试pass事件、fmt/Linux lint/router编译通过；有效RED、服务撤销后Expired与原通用Invalid的分类断言首轮失败及修正均保留。47制品与最终8源码快照冻结，前169制品逐hash一致。见docs/evidence/2026-11-25-r04-native-session-remember.md。Task4本人页面/真实浏览器/多实例/重启/丢COMMIT确认尚缺；门户共享目录与完整PAT/MFA/WebAuthn/grant链未做，不启用flag、不push中间内核，12/2/31与全B active不变。

## R04.1 本人会话页局部检查点（2026-11-25）

nativef759ad6/0042完成Task4页面/路由/本人状态核对局部接线；42patch独立index精确tree重放，九完整相关包147顶层/364通过事件、fmt/Linux lint/djlint/原生全模板编译/router依赖编译通过。原同请求登录后当前撤销500不是无害夹具：另保留同请求回归，修复底层Destroy取首个旧SID，普通两请求往返及同请求均通过；type assertion lint失败保留且修正。50制品及最终9源码快照冻结，前216制品逐hash一致。见docs/evidence/2026-11-25-r04-native-session-pages.md。Task4仍进行中，下一步先对session provider错误/日志可能含SID做可执行去敏核查，再新binary/实际浏览器/CSRF/多实例/重启/丢COMMIT确认门禁；MockRender与模板编译不是实际渲染。门户共享目录与完整账户/grant链仍未完成，不启用flag、不push中间内核，12/2/31与全B active不变。
