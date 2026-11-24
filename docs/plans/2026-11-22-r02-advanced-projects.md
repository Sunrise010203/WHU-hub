# R02.4 高级 Projects 原范围执行计划

> 2026-11-24 P0 本地收口：已真实复现并最小修复其它 SQLite WAL/SHM 消失/重建造成的归档提交后 ENOENT→UNCERTAIN；原历史失败缺内部 trace，不宣称唯一根因。最后候选配置79/相关281/标准全量4403全部通过、类型/build通过，真实原四scope双身份配置10组+旧预览11组及native/portal重启通过。原失败与首修失败保留；详见[P0最终证据]( ../evidence/2026-11-24-p0-scheduling-path-race.md )。用户已授权阶段验收后同步GitHub main，目前待集成验证；不含生产部署/开关。R02.4仍IN_PROGRESS，12 VERIFIED/1 IN_PROGRESS/32 TODO，全B goal active；下方旧时点结论和禁止push描述保留为历史，不替代新授权及当前状态。


> 按已批准的新计划直接执行，使用 executing-plans；不另开设计审批，不派子代理。

**Goal:** 完成原R02.4自动初始化/分配、燃尽、递归依赖与跨项目高级规划，依据实际事件和真实状态变化逐项验收，不以更多同义筛选接口或当前状态快照代替。

**Architecture:** 原生Issue/PR、Project成员和依赖保持唯一事实源；复用已完成的可靠上下文/当前授权及门户有类型字段库。递归读取先证明完整闭包，自动化与燃尽必须有事务事件及可恢复消费依据，不能用GET副作用、猜测历史或重复派发补洞。

**Tech Stack:** 现有TypeScript/Fastify/SQLite及独立Gitea Go候选；仅本地，学校SSO排除，不push/合main/部署/替换旧实例/开启生产/A UI。

## 最新接续点：2026-11-24持久排程配置公共当前授权接线

按[公共接线清单](2026-11-24-r02-scheduling-config-api.md)完成独立默认关闭worker/HTTP。私有绝对路径与真实路径/DB及sidecar别名、原scope/CSRF/严格字节、全部旧/新目标可靠Projects writer、repo/Project出生绑定、完整当前预览后最终同步SQL证明内CAS保存、审计后当前权限/字段/版本再核对及UNCERTAIN。陈旧任务配置GET可读供显式修复，saved preview按当前完整图重算且将完整配置计入未筛256KiB预算，不缓存结果、不写日期；不是全局资源预订。[公共契约](../backend-project-scheduling-config.md)。

26新增/267相关/4389全服务及类型/build通过，第二全新candidate原四scope双身份OAuth新10组+旧资源预览11组、两次native重启与portal/写开关/独立开关重启通过，native业务写0，自己的两实例均停止且5280/5080空闲。初始12项可编译RED、首错选旧binary、路径性能和审计字段夹具误证据等失败原件保留，最终明确断言真实字段store推进两份revision后通过，保护不放宽。87旧索引/7947制品、1133未改源及5交付存档、37patch/native逐hash保全，[本批索引](../evidence/r02-project-scheduling-config-api-20261124-artifacts.csv)。

**直接继续显式版本绑定/CAS日期应用及UNKNOWN、跨Project写回一致性和真实竞争联验，再其它原约定自动动作及原目标完整矩阵**。不重复已接线配置API/旧恢复，仍不签全R02.4/全B。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；无新Go/patch/binary，不push/合main/部署/替换实例/A UI，学校SSO排除。

## 前一接续点：2026-11-24持久排程配置事务内核（当时公共未接线）

按[排程清单3b](2026-11-24-r02-resource-scheduling.md)完成独立schema1内核：精确origin、完整repo/Project出生绑定、单一多Project场景共享日历/资源/工作量、客户端预知UUID、不可变1..N历史与head同事务CAS及归档/恢复；不存图/凭据/结果。每次事务验证全部schema/meta，已打开旧连接拒绝版本变化或同名弱化trigger。真实COMMIT后丢确认而无法证明回滚明确UNCERTAIN，按原ID核对，不盲重建。[内部契约](../backend-project-scheduling-config.md)。

39新增/251相关/4363全服务及类型/build通过，0失败/跳过；初始30项可编译行为28失败/2通过、两项schema RED和两项COMMIT确认RED均保留。四种独立进程COMMIT前/后退出、三轮双进程同revision单赢家、100配置/100版本边界和SQL不可变保护通过。校验从原内核独立提取，无假图验证；现有公共预览双身份原四scope真实回归11组、native重启1次及portal重启通过，**不是持久配置当前授权验收**。

原选5240/5040被占用，未启动/干预其它进程；首次OAuth回归误选浏览器禁用5060端口，实际ERR_UNSAFE_PORT诊断保留。仅改独立夹具端口5270/5070后成功，两个自己的native实例均停止、5260/5060/5270/5070空闲；不改产品/原生或超时门禁。86旧索引/7887制品、1132未改源及5交付存档、37patch/native逐hash保全，[本批冻结索引](../evidence/r02-project-scheduling-config-store-20261124-artifacts.csv)。

**直接继续3b公共当前授权worker/HTTP**：独立默认关闭与私有真实路径/DB别名，当前actor确认、原四scope/CSRF/WEB_WRITE、全部旧/新目标可靠Projects writer、保存前完整预览与保存后审计/权限/版本核对及UNCERTAIN；GET允许读取陈旧配置修复，preview只当前完整重算。再CAS排程应用/UNKNOWN、其它约定动作及原目标联验。本步无公共持久配置/写回/A UI/Go，不签持久资源产品/R02.4/全B。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active，不push/合main/部署/替换实例，学校SSO排除。

## 前一接续点：2026-11-24默认关闭公共资源排程预览

按[排程清单3a](2026-11-24-r02-resource-scheduling.md)完成独立默认关闭公共只读preview、共享响应与真实验证器。临时明确工作量/日历/容量/约束，复用完整递归当前授权及最后同步字段证明；旧递归仅加可选同步观察预算回调，原四scope/Origin/CSRF、32KiB严格字节、完整未筛planning+schedule共256KiB，不接客户端边，不写回/缓存。[公共契约](../backend-project-resource-scheduling-preview.md)。

38新增/212相关/4324全服务及类型/build通过，0失败/跳过；初始可编译31行为RED保留。最终第二全新实例双身份原四scopeOAuth11组、真实容量/日历/固定开始/截止、撤权/单元/终点关系/SQL/成员变化、独立native重启及portal开关重启通过，原生业务写0，两个实例均停止且5230/5035空闲。第一实例因夹具保留已不在图中的task正确422、增强预算夹具先命中旧title门禁均保留；只修夹具，不放宽产品门禁。

85旧索引/7831制品、1125未改源与5交付存档、37patch/native逐hash保全；仅4个旧源码必要接线修改。[本批冻结索引](../evidence/r02-project-resource-scheduling-preview-20261124-artifacts.csv)。

**直接继续清单3b**：持久工作量/资源/日历版本及跨Project一致性、保存后当前授权重算，再显式CAS排程应用与UNKNOWN提交治理、其它约定动作和原目标完整联验。公共preview不再列缺失；仍不签持久资源规划/自动排程应用/R02.4/全B。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；无新Go/patch/binary，不push/合main/部署/替换实例/A UI，学校SSO排除。

## 前一接续点：2026-11-24资源日历/容量/明确约束排程内核

按[排程实施清单](2026-11-24-r02-resource-scheduling.md)实现纯内核：显式UTC工作日历/例外、全部资源日历交集、整数容量/多资源同时占用、FS/原计划release/not-before/start-on/finish-by，跨Project同Issue只占一次且完整计划必须一致。固定字典序拓扑串行生成建议，明确optimal:false；容量冲突不可假装假期，搜索失败不是全局不可行证明，不返回部分建议。[内核契约](../backend-project-resource-scheduling.md)。

70新增/174相关/4286全服务及类型/build通过，0失败/跳过；初始可编译空实现56项真实行为RED保留，30固定种子网络独立核验及完整200节点/100资源/50日历/10000工作日边界通过。84旧索引/7804制品、1126未改源及5个交付存档文件、37patch和native clean源码/binary逐hash保全，[独立冻结索引](../evidence/r02-project-resource-scheduling-core-20261124-artifacts.csv)。

**直接继续该清单任务3产品接线**：严格默认关闭preview、持久工作量/资源/日历版本及跨Project一致性，当前授权递归图/字段终检、显式CAS排程应用与未知提交治理、真实OAuth/竞争及原目标联验；其它约定原生动作仍需逐原要求核对。此步无HTTP/worker/持久配置/写回，不签资源产品/自动排程应用/R02.4/全B。45目标仍12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active。未跑新OAuth/Go，不push/合main/部署/替换实例/A UI，学校SSO排除。

## 前一接续点：2026-11-24公共管理员恢复HTTP与独立CLI

[恢复计划任务3](2026-11-24-r02-project-automation-recovery.md)的默认关闭公共HTTP/共享契约/独立操作员CLI已接线，原CSRF/WEB_WRITE、严格32KiB字节JSON/逐项决策/双确认、私有真实路径及提交后审计失败/撤权UNCERTAIN贯通；原四scope/旧接口/actor隔离不放宽、不启动tick。24新增/363专项/4216全服务及类型/build通过，首个全新实例真实公共三身份OAuth10组/6次登录、8次独立CLI和全部旧链通过，15次native重启后全停止。前83索引/7722制品、37patch、1116未改源及native保全；全部初始类型/断言/工具失败保留，不把初始未编译RED冒称可编译RED。[契约](../backend-project-automation-recovery.md)、[冻结索引](../evidence/r02-project-automation-recovery-http-cli-20261124-artifacts.csv)。

不再重复实施已验证的普通双方handoff或显式管理员恢复worker/HTTP/CLI。直接对照原任务3其余约定原生动作及任务4资源日历/约束/自动排程/跨Project规划、任务5原目标联验继续；不靠本恢复子项签全actor治理/全R02.4/全B。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active，仅本地不push/合main/部署/替换旧实例/A UI/Go，学校SSO排除。

## 前一接续点：2026-11-24指定目标当前授权停用接受worker

按[恢复计划任务3](2026-11-24-r02-project-automation-recovery.md)完成指定目标精确当前四scope授权、完整同epoch独立双轮追平、完整native/字段/history/策略语义及最后同步身份CAS；接受仍disabled、不重放、不发native业务写，保存后漂移明确UNCERTAIN。50新增/339专项/4192全服务及类型/build通过；最终全新实例三身份原四scopeOAuth9组/6次登录和全部旧链通过，14次native重启后全停止。真实source intent后exit79、目标接受前/提交后实际撤权、source位置与收据字节保全、旧offer有效superseded及合法再交接、显式启用后仅新成员产生默认值和一次条件分配、8表审计重启保全均通过。

实机发现原生revision含actor，先补可编译RED后仅跨身份比较完整事实而非签名；目标自身签名终检不放宽，acceptance仍绑定原admin review签名。全部失败保留。前82索引/7555制品、37patch、1116未改源及native保全；[契约](../backend-project-automation-recovery.md)、[冻结索引](../evidence/r02-project-automation-recovery-target-20261124-artifacts.csv)。

直接继续默认关闭公共恢复HTTP/CLI及其真实联验，再其它原生动作、资源日历与高级规划；当前目标worker不再列未实现，但不是公共产品、全actor治理/全R02.4/全B。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；仅本地不push/合main/部署/替换旧实例/A UI/Go，学校SSO排除。

## 前一接续点：2026-11-24原子停用接受持久内核

按[恢复计划任务3](2026-11-24-r02-project-automation-recovery.md)完成schema11不可变acceptance、同事务两策略原语义停用迁移、旧offered精确superseded及已接受原pending精确排除；原UNKNOWN/intent/proof永久不改。31新增/316专项含完整history/4142全服务与类型/build通过，六个事务退出回滚/commit持久/双接受与取消竞争及安装中断回滚通过；旧schema10连接保全、缺失引擎actor/stream/epoch绕回拒绝和以后合法再次handoff通过。前81索引/7463制品、37patch、1098未改源及native保全，全部RED/夹具失败保留。

这是内部接受事务，不是已验证的当前目标授权或独立追平；无新真实OAuth/Go或公共接受入口。直接继续目标当前授权worker、同epoch完整双轮独立追平与默认关闭HTTP/CLI/三身份完整恢复，再其它原生动作、资源日历和高级规划。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；仅本地不push/合main/部署/A UI，学校SSO排除。

## 前一接续点：2026-11-24管理员逐项恢复处理与旧offer恢复关联

按[恢复计划任务2后续](2026-11-24-r02-project-automation-recovery.md)完成schema10不可变resolution、原发起当前repo-admin对每条pending/旧offer的明确保留当前不重放/恢复关联、最新review与重新完整当前事实/字段history/权限CAS。39新增/202专项/4111全服务及类型/build通过；最终第三实例原四scope三身份OAuth11组与全部旧链通过，13次native重启后全部停止。第一混合源码实机和第二验证器跨Project快照失败及全部RED/夹具失败保留，前80索引/7311制品、37patch、1101未改源与native源码/binary保全。[契约与未接受边界](../backend-project-automation-recovery.md)。

直接继续指定目标独立同epoch追平、原子暂停接受，接受后精确pending排除/旧offer实际supersede，再公共HTTP/CLI及完整恢复联验。当前只是明确处理/恢复关联，不改原UNKNOWN/intent/proof/offer或解除执行阻塞，没有接受/启用入口；其它约定原生动作、资源日历/高级规划及原目标联验继续。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；仅本地，不push/合main/部署/替换旧实例/A UI，学校SSO排除。

## 前一接续点：2026-11-24当前管理员恢复worker与不可变核对

按[恢复计划任务2检查点](2026-11-24-r02-project-automation-recovery.md)完成真实当前repo-admin授权prepare/status/cancel/review、独立默认关闭门禁、schema9不可变完整原生/字段history当前事实核对；旧UNKNOWN/intent/proof和offered不改，不消费feed或派发业务写。41新增/163专项（含history）/4072全服务及类型/build通过；全新原四scope三身份OAuth6组及所有旧链通过，12次native重启后全部停止。前79索引/7222制品、37patch、1095未改源及native源码/binary保全，全部行为RED/类型及运行失败原件保留。[契约与边界](../backend-project-automation-recovery.md)。

直接继续显式UNKNOWN恢复处理和旧offer关联supersede、指定目标独立同epoch追平暂停接受，再公共HTTP/CLI和完整三身份恢复联验。当前review不证明原actor授权、未观察窗口ABA或完整未决已解，没有公开接管或恢复接受。其它约定原生动作、资源日历/高级规划和原目标联验继续；45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active，仅本地，不push/合main/部署/替换旧实例/A UI，学校SSO排除。

## 前一接续点：2026-11-24管理员恢复暂停与保全内核

按[管理员恢复计划](2026-11-24-r02-project-automation-recovery.md)完成独立schema8记录、双策略精确暂停与pending/旧offered保全、旧schema7预编译写者冻结及明确取消不恢复enabled。19新增/99专项/最终4031全服务及类型/build通过；独立进程prepare/cancel单赢家、事务内退出回滚和commit退出持久冻结通过，全部真实RED/夹具失败保留。前78索引/7164制品、37patch、1096未改旧源及native源码/binary保全；未跑真实OAuth/Go。[内部契约与未接线边界](../backend-project-automation-recovery.md)。

直接继续计划任务2实际当前仓库admin授权与UNKNOWN恢复事实核对，再任务3指定目标接受、公共HTTP/CLI及三身份原四scope联验；不能把内部admin参数当当前授权证明，没有公开接管或恢复接受入口。其它约定原生动作、资源日历/其它高级规划和原目标联验继续。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；仅本地，不push/合main/部署/替换旧实例/A UI，学校SSO排除。

## 前一接续点：2026-11-24固定自动规则当前授权交接已接线

按[固定交接计划](2026-11-24-r02-project-automation-handoff.md)完成默认关闭worker、公共HTTP/CLI和目标自身完整同epoch双轮追平/当前事实对照。49新增/313专项/最终4012全服务及类型/build通过；最终新实例9组原四scope双身份OAuth与全部旧链通过，11次native重启后全部停止，第一8组中间结果单独保留。新增行为RED发现并用独立schema7修复两份策略未分别交接一致时新actor仍可启用的schema6缺口，未修改已冻结schema6。完整失败历史、前77索引/7045旧制品/37patch/1064未改旧源及native源码/binary保全。[公共契约与范围](../backend-project-automation-handoff.md)、[唯一证据摘要](../evidence/2026-11-20-r02.md)。

直接继续原执行者失去当前授权后的明确管理员恢复治理，不能伪造旧actor取消/ack或静默换绑；其它约定原生动作、资源日历/其它高级规划及原目标联验继续。两种引擎双方当前授权交接不再列为缺失，但不代签无旧身份恢复、全actor治理或全R02.4。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；仅本地，不push/合main/部署/替换旧实例/A UI，学校SSO排除。

## 前一接续点：2026-11-24固定自动规则身份交接内核（非产品签收）

按[固定引擎交接计划](2026-11-24-r02-project-automation-handoff.md)完成 schema6 原子交接和旧 schema5 预编译写者保护，16新增/98相关持久回归/3963全服务及类型/build通过。保留动态 defaults、手动/循环迭代及负责人原语义、真实历史/收据/旧stream；目标接收仍暂停，两个引擎需各自明确交接一致后再启用，不自动更改另一策略。前76索引/6997旧制品、37patch、1071未改旧源及native源码/binary保全。[内核契约与范围](../backend-project-automation-handoff.md)。

直接继续该计划任务2当前授权worker/默认关闭HTTP及CLI，任务3双身份原四scope真实联验；当前只有内部方法，未新增公共入口、worker功能或真实OAuth运行，不用传入binding冒充当前权限。离职actor恢复治理、其它约定原生动作/资源日历/其它高级规划及原目标联验继续。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active，学校SSO排除。

## 前一接续点：2026-11-24通用规则双当前授权执行身份交接

按[交接计划](2026-11-23-r02-project-rule-handoff.md)完成 schema5 持久保护、双方当前授权 offer/cancel/accept、目标独立同 epoch stream 追平并显式跳过积压、仍停用接收及公共 HTTP/CLI；普通规则 actor 绑定不放宽，不存 token、不追认原授权。status 末段同步复核和保存后 uncertain 已覆盖。[执行契约](../backend-project-rule-handoff.md)。

52新/193专项/最终3947全服务和类型/build通过；最终第三新实例原四scope双身份OAuth7组及全部旧链通过，10次native重启后全部停止。两轮实机验证器失败及全部RED保留；前75索引/6856制品、37patch、1056未改旧源及native clean源码/binary保全。未改原生、不重跑Go、不push/合main/部署/改A UI；[证据摘要](../evidence/2026-11-20-r02.md)。

直接继续旧固定引擎身份迁移、离职执行者的明确恢复治理、其它约定原生动作、资源日历/其它高级规划及任务5原目标联验。不得静默把动态 defaults/迭代规则转成静态通用规则。本批不是全actor治理或全R02.4；45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active，学校SSO排除。

## 前一接续点：2026-11-23通用触发下的原生条件负责人

按[本批计划](2026-11-23-r02-project-rule-native-actions.md)接入原生空集合条件负责人，沿既有公共配置和独立 worker/CLI；显式 assignee、独立默认关闭门禁、同事务精确 intent/字段效果/receipt/位置、单派发、完整 feed 只允许精确本次指派事实、人工集合保护、UNKNOWN 不重试、schema4 旧写者保护和当前只读核对全部接线。不是任意原生写或 actor 迁移治理。

44新/158专项/最终3895全服务和类型/build通过；全新原四scopeOAuth9组及全部旧链回归通过，9次native重启后全部停止。保留各RED、首全量3893及并行实机时一项旧表单门禁失败，独立16与最终3895回归通过，未放宽限制。[执行契约](../backend-project-rule-native-actions.md)、[证据摘要](../evidence/2026-11-20-r02.md)。原生37patch/binary未改、不重跑Go、不push/合main/部署/改A UI。

继续执行身份迁移治理、其它约定原生动作、资源日历和其它原高级规划、任务5逐原目标联验；业务12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active，学校SSO排除。

## 前一接续点：2026-11-23通用事件字段规则公共配置

按[通用规则分批计划](2026-11-23-r02-project-field-rules.md)先完成内核和当前授权独立 worker/CLI（本地 `0900328`、`53eee46`）：typed 补缺/条件转换、同前状态冲突、schema3 双引擎/pending 互斥、同事务字段/历史/receipt/位置、事件时成员证明、暂停和 UNKNOWN 只读确认均已验证。不是只剩 pure/core 的状态。

再按[公共配置检查点](2026-11-23-r02-project-field-rules-http.md)接线独立默认关闭 HTTP/共享类型，当前 actor 和双 CAS、完整权限/严格输入、关闭归档停用、明确可能保存与公共只读确认。19 新/96 专项/3851 全服务和类型/build 通过，最终第二实例 8 组真实原四 scope OAuth 及全部旧链回归通过，各 8 次 native 重启并停止。第一轮 7 组仅中间结果；[公共契约](../backend-project-field-rule-http.md)。未改 A UI/原生/37patch/binary，未重跑 Go，不 push/合 main/部署。

直接继续原生条件动作规则、actor 迁移/治理、资源日历和其它原高级规划及任务5原目标联验；不重复把公共配置/实际燃尽列为完全缺失。业务计数保持12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active，学校SSO排除。

## 已核对事实与成功标准

- 起点`a30f7f3`；R02.3已冻结375制品，当前45目标12 VERIFIED/0 IN_PROGRESS/33 TODO。启动本项后12 VERIFIED/1 IN_PROGRESS/32 TODO，不按内部步骤/测试加业务数。
- 旧`project-planning.ts`仅遍历所选完整成员的直接dependencies/blocks，boundary不递归；旧接口/契约保留，不能直接把scope字段换名。
- 原生`ReadIssueDependencyContext`读取完整有界直接关系，隐藏端点整包拒绝；允许源自身作为只读candidate（源码核对，仍需真实OAuth证明）。现严格decoder支持同一身份且验证路径/类型/全部端点。先复用此可靠读取，不能退回会隐式隐藏关系的普通列表或接受客户端edges。
- 字段默认初始化当前仅显式单卡调用，原生加入/移回与GET不自动写。循环迭代是UTC固定日数推演，不是自动归属。旧CPM是当前计划，不是实际完成历史。自动初始化/分配、可靠事件与燃尽均仍缺，必须继续，不由递归步骤代签。

## 1. 完整递归图内核 → 行为测试

新增`server/project-dependency-closure.ts`及同名测试。reader只接收已严格解码且当前授权的可靠原生上下文，显式仓库集合限制发现范围；从所有未筛成员同时出发，遍历全部前置及后续直到闭包，节点稳定Issue ID去重但不合并不同Project的计划。

1. 先写可编译的仅一层实现与测试，保存真实行为RED：三跳/跨仓PR、下游继续发现、双向观察一致性、重复根、循环/自环、外scope及容量拒绝；语法/缺import不算RED。
2. 最小完整遍历；同ID内容/路径/编号冲突拒绝，全部边须两端相互印证。200节点/1000有向边完整拒绝，不截断，不按展示筛选缩小图；闭包中循环保留交给既有SCC诊断。
3. 定向与旧CPM/规划测试通过；本步只是内核，不签收产品接口、真实原生或全R02.4。

## 2. 当前授权的递归规划消费 → HTTP与真实OAuth

新增独立默认关闭递归入口/共享响应类型；不改变旧direct-only入口。复用portfolio完整未筛成员/多份日程、既有严格输入与原scope，先授权所有明确仓库；reader逐节点使用可靠原生上下文，并核对当前actor/token/grants/origin及端点/仓库/单元身份。

1. 源自身candidate的真实只读OAuth先验证，当前原四scope、Issue/PR、隐藏/关闭单元和只读权限；不能以源码猜测代签。
2. 全部递归上下文多轮观察、完整关系相互印证、末段再读全部观察节点/成员/Project及同步字段revision。原生内容/边/成员或SQL变化、退出/撤权均拒绝，不返回部分图；没有计划的递归节点明确boundary，不伪造工期/自动扩大仓库范围。
3. CPM复用原UTC日/完整一致日程规则，逐个实际新增/删除依赖、关闭/重开Issue/PR、成员和跨Project计划变更可核对；真实竞争及旧planning/portfolio/saved-roadmaps回归。拒绝界限非生产容量保证。

## 3. 可靠事件与自动初始化/分配 → 原生事务及恢复

先列出旧/新原生成员、Issue状态/负责人和Project生命周期全部实际写入口，确定共同事务内事件写点，先写回滚/重复/重启行为RED。独立新候选/补丁，不修改已冻结0032源码或binary。事件是事实记录，不是第二份成员/状态图；记录真实事件顺序与覆盖起点，不能补造安装前历史。

自动化规则必须明确触发条件、稳定目标、执行身份与当前权限、无循环/重复派发边界；复用有类型字段校验/必填/公式/预算及SQL CAS，保留既有值和显式清空语义。原生事件与门户库不冒称分布式原子；实际提交后的未知不得盲重试/补偿。逐项实现新成员默认补缺、约定自动归属/负责人分配及原计划通用自动化，配置/停用/撤权/失败/积压恢复均真实验证；不能只提供手动执行按钮冒称自动化。

## 4. 燃尽与完整高级规划 → 真实历史和状态变化

消费实际成员/状态/估算变动事件，明确UTC时间、范围、覆盖起点/缺口、加入/移出/重开/PR完成语义，不能从当前closed数倒推完整历史；无事件/覆盖不足必须明确不可计算。验证真实关闭/重开/迁移/估算修改、重复事件/重启及权限变更，保存配置不缓存结果冒充实时授权。

对照原F09/后续契约中的其它未完成高级规划要求逐项补齐并在最终矩阵说明，不把资源日历/约定约束、自动排程或跨Project管理等缺口悄悄删除，也不凭当前有限CPM代签。

## 5. 原目标联验与冻结 → 才签R02.4

原生相关完整包/迁移/顺序补丁重放/独立clean构建、门户专项与全服务/类型构建，原四scope真实事件/自动化/燃尽/跨Project变化、失败/中断/撤权与旧Project/贡献回归；逐hash保全旧375及所有前序冻结、源码/32patch/binary。仅完整原要求矩阵与新freeze通过后本项VERIFIED / NOT_DEPLOYED；其余32目标、A/C和生产不代签，全B目标保持active。

## 2026-11-22 任务1内核检查点（非产品签收）

- 新完整递归内核已实现：全部前置/后续闭包、跨仓Issue/PR稳定身份、双端边印证、scope预检、循环/自环保全、确定顺序与200节点/1000边整拒。reader必须先完成当前授权和可靠原始字节decoder；内核本身不冒称完成HTTP授权。
- 一层可编译实现的11项行为测试全部真实失败，原源码/输出保留；最终14内核/72相关/3574全服务、类型/Vite构建通过，0失败/跳过。
- 未改任何既有872源/32patch/native源码/binary，未新增HTTP/开关/UI/写/事件/worker；此步未运行真实原生/OAuth或Go，不复用旧结果冒称重跑。前序R02.3的375制品及freeze逐hash不变。
- 检查点原件位于`.runtime/r02-advanced-projects-20261122/`，见[小批冻结索引](../evidence/r02-advanced-projects-core-20261122-artifacts.csv)，冻结后不再修改；后续另建新目录。

**下一步直接任务2**：先真实四scope OAuth证明可靠read允许源自身candidate（含PR和隐藏端点/单元），再独立默认关闭递归HTTP/完整当前授权、多轮闭包观察/Project成员/字段终检及跨项目日程分析；尚未接线，不得把内核签成递归规划产品。任务3自动化/可靠事件、任务4燃尽与其它原高级范围、任务5最终原目标审计继续。45目标 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，历史102/main74不变，全B仍active。

## 2026-11-23 任务2递归HTTP消费检查点（不是R02.4全量签收）

- 独立默认关闭的递归入口已接线，旧direct-only/portfolio/保存路线图契约不变；[消费契约](../backend-project-recursive-planning.md)。所有明确仓库预授权、完整未筛成员、多轮可靠自candidate闭包、全部Project可靠成员上下文和原字段同步终检贯通。末段加入无边成员同样整拒；不靠仅重读已发现节点冒称完整。
- 40专项/3614全服务、类型及构建通过；真实原四scope原生只读5组，25/25成功上下文解码；门户8组通过。旧规划8组、portfolio6组、保存路线图8组在独立新实例通过。未重跑Go，不改变4项留存Windows失败。
- 所有RED/初次断言、夹具超时、旧默认列删除拒绝、误关闭仍有前置的Issue、重登录改变嵌入creator.last_login、启动CLI失败及用户暂停导致的未完成记录保留。只修独立夹具，不放宽产品门禁。最后保全比较仅排除真实登录必然变化的creator.last_login，其余Project成员/身份/正文/state/ref仍精确核对。
- 此步骤不新增原生patch/binary/事件/worker或A UI，不部署/推送/合main。完整原生与SQL仍非原子，ABA、最后观察窗口、请求放大和未签生产容量不变。

**直接继续任务3**：先完整枚举原生旧/新成员、Issue/PR状态/负责人、Project生命周期及删除级联写入口，在独立新候选验证共同事务事件的回滚/去重/重启，再接自动初始化/分配及恢复。任务4实际燃尽和其余原高级规划、任务5原要求联验继续，不能用本步骤代签。45目标仍 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，全B目标active。

## 2026-11-23 任务3首段：原生事件底座与成员/Project写点

- 已在独立原生 `c1664eb` / 0033 补丁中实现事务内事实 journal、可回滚连续序号、有界固定上界读取，以及实际成员加入/移出/位置/排序、Project创建/定义/状态/删除事件。[范围与实际写点清单](../backend-project-events.md)保留所有尚未接线旁路。旧列删除、显式未分配、owner-transfer、单Issue和仓库Issue清理均共用写点；Issue删除前取真实身份，不在消失后猜测。
- 初始12顶层行为RED全部失败，最终22新增顶层通过；两类实际并发各20轮通过，两个独立进程验证提交/回滚后的重启续号。最终13相关原生包456顶层/1072通过事件、4项既有Windows失败、0跳过；不称原生全绿。fmt/固定版本Linux配置lint、33补丁精确重放和clean独立构建通过；真实三份spec字节未变。门户3614、类型、构建通过。
- 此段没有新增HTTP feed/权限scope、门户开关或worker；没有原四scope真实实例重跑。成员附带Issue元数据不是完整状态序列；无覆盖起点证书或安装前历史。事件底座的进程重启测试不代签HTTP/自动化恢复。候选不替换旧实例，不部署。
- [本批独立制品索引](../evidence/r02-project-events-foundation-20261123-artifacts.csv)及R02摘要记录失败和保全；旧882源（本批775登记项加前批107项补充）、32patch、125/21/375前序制品及更旧索引/binary不变。初版基线漏列前端/配置已用冻结前批指纹补足，没有重写旧基线。

**直接继续任务3剩余**：Issue/PR close/reopen/merge、负责人普通/批删/用户删除及原生估算全部实际事务事件；导入/初始状态和历史覆盖起点/缺口、当前授权feed、自动默认补缺/迭代归属/负责人规则、执行身份/权限、类型字段CAS/显式清空及禁用/撤权/失败/积压恢复。任务4–5和其余32目标不变；本段不是R02.4签收。45目标仍 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，历史102/main74、全B active。

## 2026-11-23 任务3第二段：Issue/PR事实与清理/导入旁路

- 独立0034 / `2dcc31c`接入实际close/reopen/最终merge、通用状态/估算更新（含混合文本CAS）、实际负责人增删、协作者失权及用户删除批清理、原生创建/导入和Issue/仓库删除tombstone。与成员事件共用事务锁；同Issue嵌套只记录最终事实，事件失败整事务回滚，不由旧assignee缓存决定实际变更。
- 导入为当下初始观察，原closed/merged时间不冒充历史事件；旧分段PR导入明确`pull_known:false`，不破坏原兼容路径。尚无覆盖起点、基线或缺口证书，列配置等剩余范围和门户SQL估算仍需单独完成；本段不代签所有写点覆盖。
- 5顶层RED → 16新增顶层通过，两类并发各20轮通过；16相关包527顶层/1195通过事件，保留6个Windows旧失败及1原有外网测试跳过。其中2个migration路径失败在全新0033基线独立复现。门户3614/类型/构建、固定版本fmt/范围Linux lint、34补丁精确重放/clean独立构建通过。所有前序冻结保全，本批另见[索引](../evidence/r02-project-issue-events-20261123-artifacts.csv)。

**直接继续任务3后半**：先覆盖epoch/安装基线与缺口、列解释变化写点、当前授权有界feed及删除授权，再配置和实际运行默认补缺/迭代归属/负责人规则；原生与门户非分布式原子，未知提交不得盲重试。实际撤权/停用/失败/积压恢复、任务4燃尽/其它完整高级规划、任务5逐原要求审计继续。未运行原四scopeHTTP，不push/合main/部署/替换旧实例/改A UI。45目标仍 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，历史102/main74，全B active。

## 2026-11-23 任务3第三段：列事件及显式内部覆盖基线

- 独立0035 / `70ef630`接入所有已列举的列配置/默认列变化、模板和fallback创建、旧删除及Project/仓库级联事实，事件失败整事务回滚。嵌套列写不重复；创建Project先于其列，删除成员/列先于Project。
- 迁移367只建表；内部安装原语在原公共事务锁内捕获全原生Project/Column/Membership/Issue基线并锚定head，已有有效基线保持epoch/内容。头与完整行绑定SHA256，异常不重置，超10000行/16MiB整体拒绝。基线前历史不认证；基线后页内缺行拒绝。没有startup/HTTP接线，不冒称自动启用或当前授权feed；门户SQL历史仍不在原生基线内。
- 21新增顶层及两类并发各20轮通过，三个独立进程验证同epoch续读/缺口拒绝。17相关Go包549顶层/1240通过事件，保留6既有Windows失败/1外网skip；门户3614/类型/构建、fmt/范围Linux lint、35补丁精确重放/clean独立构建通过。旧882源/34patch、前批126制品及更旧冻结保全；[独立索引](../evidence/r02-project-event-coverage-20261123-artifacts.csv)留存全部失败。

**直接继续任务3**：显式安装/启动接线和原四scope当前授权有界feed（包含删除授权），不得把全实例基线/journal直接暴露；再实际接入默认补缺、迭代归属和负责人规则、字段CAS/显式清空、执行身份和撤权/停用/失败/积压恢复。任务4燃尽/其它原高级要求、任务5最终联验及其余32目标继续。未运行真实OAuth/worker，不push/合main/部署/替换旧实例/改A UI。45目标 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，历史102/main74，全B active。

## 2026-11-23 任务3第四段：显式CLI与当前授权原生feed

独立0036 / `8a103ab` 完成显式安装和原四scope授权feed；不自动安装，不公开全局位置，删除必须证明历史归属。13新顶层、18包592顶层/1359通过事件、6旧失败/1外网skip；门户3614/最终类型/构建与原生fmt/lint/spec/36patch重放/clean构建通过。真实只读OAuth6组、10/10成功页含实际状态/删除、撤权恢复及native重启续读通过；不是门户worker/自动规则验收。见[完整契约和限制](../backend-project-events.md)及[独立索引](../evidence/r02-project-event-feed-20261123-artifacts.csv)。

**直接继续任务3**门户typed decoder/当前授权消费、持久cursor和执行身份，默认补缺/迭代归属/负责人规则、SQL CAS/显式清空及停用撤权失败积压恢复。key轮换/未知提交不得盲重播；任务4实际燃尽/其它原高级规划、任务5原要求联验及其余32目标不变。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；本地独立候选，不push/合main/部署/替换旧实例/A UI。

## 2026-11-23 任务3第五段：内部当前授权持久消费

新增严格typed byte decoder、当前身份/凭据/仓库授权前后及终检的单页GET消费、SQLite不可变baseline/inbox/cursor原子CAS。完整int64 rank/estimate保留原token字符串，空页按caught_up续读；坏cursor/epoch/撤权/错误不推进、不重新基线或盲重播。18专项/3632服务及最终类型/构建通过；真实原native6组的10/10成功页走产品decoder，追加内部消费4检查含实际状态变化、三单元/成员撤权恢复、真实native重启及独立Node消费进程续读。只读内部消费不是已接HTTP/后台worker或自动规则；原生与36patch/binary不变，未重跑Go。[完整边界与历史](../backend-project-events.md)、[独立索引](../evidence/r02-project-event-consumer-20261123-artifacts.csv)。

**直接继续任务3实际规则**：配置/停用/执行身份/当前写权限、默认补缺/迭代归属/负责人自动分配、字段CAS/显式清空、写后UNKNOWN与失败/积压恢复；再任务4SQL实际历史/燃尽及其它原高级范围和任务5联验。不得把本次只读cursor恢复当自动写恢复。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active，学校SSO排除，仅本地独立候选，不push/合main/部署/替换旧实例/改A UI。


## 2026-11-23 任务3第六段：实际默认补缺与迭代规则

- 已实现独立默认关闭的配置/串行轮询worker及操作员CLI，不用GET副作用或手动按钮冒称自动执行。首次启用先追平；只处理之后真实新成员，核对原成员行及Issue/PR稳定身份。默认补缺保留已有值、显式清空和来源未知旧卡；按事件观察UTC日选择手动/循环迭代，暂停恢复不改成恢复当天。详见[自动规则契约](../backend-project-automation.md)。
- 字段效果、策略位置及收据在同一SQLite事务内，字段/配置CAS、完整投影预算及既有typed/required校验不绕过。写后真实撤权或确认前崩溃留UNKNOWN/applied并阻止再派发；显式当前只读CLI确认保留旧状态，不重放、不认证原提交授权。原生/门户仍非分布式或授权原子。
- 7行为RED保留，最终36专项（原18事件+新18规则）及3650全服务、类型/构建通过，0失败/skip。真实原四scope原native6组及内部消费4组重跑，新增6自动规则检查通过：真实循环、默认/两种迭代、清空/移回、关闭/归档停用、暂停积压、撤权恢复/旧成员stale、native重启后独立worker恢复、真实SQL提交后降为read造成UNKNOWN、CLI只读确认不重放。最终实例3次native重启，全部退出，5080/4880空闲。
- 首实例在前置Git建branch时adapter超时UNKNOWN，未进入规则验收且不重放；首类型检查未收窄CLI输入失败和一次正常写前并发观察变化均保留。未重跑Go、不新增patch/binary、不改6项既有Windows失败/1原外网skip。旧891源中884不变，7个预期修改及6新源；36patch、上一批70/前批117/98/126/67/125/21/375及更旧索引/制品保全。本批另补强逐hash检查0033–0036实际exe及clean原生HEAD，不修改旧证据或追认旧脚本曾做此检查。
- [本批冻结索引](../evidence/r02-project-automation-fields-20261123-artifacts.csv)仅收无凭据证据和源码快照；DB/WAL/SHM/app.ini/token不进Git或索引。未push/合main/部署/替换旧实例/A UI。

**直接继续负责人原生条件写**：现有普通assignee POST不是未分配条件原子写，不能复用先读后写冒充。通用规则、公共配置HTTP/A消费、执行actor迁移治理、SQL完整事实历史/真实燃尽、其余高级规划和原目标联验仍缺。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，历史102/main74，全B active，学校SSO排除。


## 2026-11-23 任务3第七段：原生负责人空集合条件写

- 独立0037 / clean `a8bf87ad67498fe2950969b0a0cbb335796582c1`实现新的原生条件POST。完整actor-bound membership revision、真实member行/Issue稳定ID、目标用户稳定ID+精确login，在共同原生事务中核对当前Projects写及所选Issue/PR写、当前目标可分配条件；只在实际负责人集合为空时添加一人，不替换已有人工分配。赋值/comment/真实journal同事务，后验完整保全；服务拥有commit，拒绝外层事务以免通知逃逸回滚，旧通知链在commit后运行但不承诺durable exactly-once交付。[原生契约](../backend-project-assignee-conditional.md)。
- 初始核心4顶层行为RED/1通过，router2顶层RED；最终11新增顶层通过，两类实际并发各20轮通过，journal和comment失败均整回滚。18相关包首全量602顶层通过；最后6个受影响包完整重跑替换早先同包结果后为603顶层/1383通过事件，保留完全相同6项Windows旧失败/1原外网skip，不称原生全绿。fmt/固定版本Linux范围lint、Swagger生成/check/validate、全部旧363路径和旧schema精确保全通过，仅增1 route/2 schema；37patch精确重放tree `c548c6231491d9f4b80ac64a81e814b9ff0636b3`、clean独立构建通过。
- 全新实例真实原四scope非admin OAuth追加6组条件写验收通过：实际Issue及merged PR、保留已有、双条件请求单赢家、普通原生负责人API实际竞争且人工分配保留、旧成员移出重加及内容变化冲突、真实writer撤权/两单元关闭/目标协作者撤权/login变化拒绝、native重启后GET核对及明确新条件操作只保留而不再添加。原nativefeed6组/10成功页严格decoder重跑通过。generic回调仍标“内部consumer”，本批实际只是native扩展检查，不冒称重跑门户内部consumer/自动负责人worker。
- 首runner仅改目录未改exe名而在创建实例前失败；第二实例3组后因验证器错误假定旧API空assignees一定为[]（实际null）失败。保留源码/日志/报告，只按原生旧null语义归一，不放宽空集合断言；最终第三实例6组通过。另保留新clone首次长路径checkout失败、测试cleanup引用不存在db.DefaultContext和Swagger初次漏注册input模型失败；均修验证/工具或实际模型注册，不改旧冻结。两实例均退出、5090/4890空闲，无停止他人进程。
- 本批3650全服务、最终类型/构建通过，0失败/skip。897旧门户源/36patch及上一批100/消费70/feed117/覆盖98/Issue126/底座67/递归125/内核21/成员375、更旧45索引/3516路径/36binary+3build及0033–0036实际exe/clean源码逐hash保全。仅增加1原生验收脚本（现898门户源），未改A前端/旧产品源。新binary不替换旧路径，未push/合main/部署。证据见[独立冻结索引](../evidence/r02-project-assignee-conditional-20261123-artifacts.csv)。

**继续负责人自动worker**：派发前持久intent、配置版本/身份、条件端点严格decoder、写后UNKNOWN和崩溃阻断、只读核对不盲重试/补偿及真实独立进程恢复尚待接线；不是因为原生条件端点通过就签自动分配。通用规则/公共配置HTTP/A消费、执行actor治理、SQL完整实际历史/燃尽、其余高级规划与原目标联验及32 TODO继续。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，历史102/main74，全B active，学校SSO排除。

## 2026-11-23 任务3第八段：负责人自动worker及只读恢复

- 可选明确单负责人ID/login已接入原有配置及真实新成员事件；当前可分配列表、执行actor和全部原权限检查保留。仅负责人且没有字段变化仍在同一SQLite事务提交精确条件intent/规则位置，不凭字段unchanged跳过。只有刚提交者可派发一次；第二worker和重启看见applied/unknown均阻断。派发前配置/字段终检失败不POST，仍保留UNKNOWN，不自动重放。
- 新strict byte decoder复用纯membership结构decoder，不伪造HTTP headers，精确保全成员/Project/内容/状态及其它Project关系；原生条件结果和实际Issue/Pull GET集合核对后再终检。UNKNOWN保留已解码proof；显式CLI只读确认记录当前集合/原成员是否存在、旧intent/proof/priorStatus及originalAuthorizationCertified:false，不重派、不补偿。
- 初始8行为测试5个RED/3个通过；另有Issue/Pull及login核对2个真实RED，最终43专项/3665全服务及类型/构建通过，0失败/skip。全新原四scopeOAuth最终10组负责人自动规则验收通过，包含实际轮询/Issue与merged PR/人工分配保留、暂停积压、仅负责人和双worker、目标撤权、独立进程重启与两种目标实际中断、提交后writer撤权、实际commit后丢响应及intent后CLI暂停。原nativefeed6组/10成功页、内部consumer4组、原字段规则6组同实例重跑通过；不冒称Go重跑或原生幂等/通知exactly-once。
- 首轮真实实例因产品误用Issue-only读取导致PR已赋值后UNKNOWN，保留失败且不回写收据；专门补行为RED并修Issue/Pull核对，第二实例8组通过，第三最终实例10组通过。早期类型错误和保全脚本LF/CRLF假设失败均留存；只修实际产品/验证器，不改旧冻结或原生候选。
- 仅6个必要旧源码修改，其余892旧源/37patch、前批115制品及所有前序冻结/native源码/binary逐hash保全；[独立冻结索引](../evidence/r02-project-assignee-worker-20261123-artifacts.csv)。三个隔离实例均停止，5100/4900空闲；不push/合main/部署/替换旧实例/改A UI。

**直接继续任务3剩余及任务4**：通用自动规则、公共配置HTTP/A消费和执行actor治理、SQL字段完整事实历史/覆盖与实际燃尽、其它原高级规划及最终原要求联验尚未完成。此步不是全R02.4签收，不按10个检查组增加业务目标数。45目标仍 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，历史102/main74，全B active，学校SSO排除。

## 2026-11-23 任务3第九段：配置/状态/只读确认HTTP与A共享契约

- 新独立默认关闭配置开关及3个注册HTTP入口，复用原自动规则、当前身份/全部权限证明和持久字段/事件库；严格4KiB字节JSON、明确confirm/actorId/规则和字段revision，CSRF/全局写开关及双CAS。只允许当前登录者绑定策略，仓库owner也不能接管另一个actor或提前消费其feed。共享类型可供A接线，未改A界面。
- HTTP仅配置/当前观察/确认，不接受凭据或启动worker；状态GET/HEAD不推进feed、不改字段/规则或派发。原独立worker真实消费HTTP配置的同一持久库。暂停保留位置，关闭/归档仍能停用；配置提交后撤权/注销明确返回可能保存，不补偿或自动重试。当前只读确认保留原intent/proof/priorStatus及originalAuthorizationCertified:false。
- 先5个可编译HTTP行为RED，初版全部通过后，追加“最后await撤权”复现测试确实暴露新代码在权限终检后又单读user而返回旧policy；失败保留。删除该多余异步读取，最终权限检查本身包含当前会话和仓库，专项真实拒绝且无后续user-only await。补真实最终repo请求时协作者降级验收，不以仅user身份复核代替仓库权限。无效Windows盘根也明确拒绝，不在路径解析中无限循环。
- 最终57专项/3679全服务、类型及构建通过，0失败/skip；14项新HTTP测试包含私有路径/实际junction别名、输入/CSRF、CAS/并发、撤权/注销、只读确认与默认关闭。全新实例真实原四scope OAuth配置7组通过，旧负责人10组/字段6组/consumer4组/nativefeed6组10成功页全部重跑。首实例6组通过后安全专项新发现使其仅为中间结果；最终第二实例7组。未重跑Go，未改变0037、37patch或binary。
- 6个必要旧源码修改（含.env示例和app注册），其余896旧源及前80制品/所有前序冻结/native源码/binary保全；[独立冻结索引](../evidence/r02-project-automation-http-20261123-artifacts.csv)。两实例和嵌套HTTP app均退出，5110/4910/4911空闲。仅本地，不push/合main/部署/替换旧实例/A UI。

**直接继续任务3剩余/任务4**：通用自动规则、执行actor迁移/治理、SQL完整事实历史/覆盖与实际燃尽、资源日历/其它原高级规划及最终原目标联验；公共配置HTTP本步已接线，不再重复当缺能力，A真实界面及独立验收仍未完成。45目标仍 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，历史102/main74，全B active，学校SSO排除。


## 2026-11-23 任务4首段：字段真实事务历史（内部前置）

- 原字段共同写点已接同SQLite事务差量journal；schema 2安装当下基线，旧revision和值/clear保留，不伪造安装前历史。schema版本拒绝旧新开连接，SQLite门禁还拒绝升级前已打开/预编译旧SQL的无journal写者。原生与SQL不宣称原子总序；手动actor未知，自动source仅沿已有规则/事件绑定。[内部契约](../backend-project-field-history.md)。
- 完整有界内部history在单读快照重放/核对before-after、连续revision/链hash与当前文档；缺口/损坏拒绝不重基线。10000事件/16MiB完整门禁，实际10001事务和16MiB验证不截断；clock倒退保留、本scope revision才是顺序。不公开HTTP或计算燃尽，不签管理员不可篡改或生产容量。
- 23新测试、125专项/3702全服务/最终类型构建通过，0失败/skip。初始6能力RED、真正预打开旧写者RED及首全量旧schema夹具失败保留；修夹具至不支持的3，没有放宽产品。双独立进程CAS、journal+document执行后未commit实际exit整回滚及独立恢复通过。真实原四scope最终第三实例history3/旧HTTP7/负责人10/字段6/consumer4/nativefeed6组10成功页通过，4次native重启；第二实例首仓库创建502未到验收，保留UNKNOWN不重试该实例。未重跑Go，原生与37patch/binary不变。
- 905旧源不变、3必要修改/3新增源，前90及全部更旧冻结/native源码/binary保全；[本批索引](../evidence/r02-project-field-history-20261123-artifacts.csv)。三个实例全部停止，5120/4920/4921无监听；仅本地，不push/合main/部署/替换旧实例/A UI。

**直接继续任务4真实消费/燃尽与任务3剩余**：SQL内部history已完成，不重复当缺能力；当前授权历史消费及跨库覆盖/不确定性、关闭/重开/PR完成/成员迁移/估算变化的实际燃尽仍待。通用自动规则、actor治理、资源日历/其它原高级规划、任务5原要求联验和其余32目标不变。45目标 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，历史102/main74，全B active，学校SSO排除。

## 2026-11-23 任务4第二段：完整原生历史与真实燃尽计算（内部）

- 原生基线/事件/cursor同事务增加完整manifest与hash链，单SQLite快照完整读取仅接受已追平指定version；完整原始基线、关联、连续ordinal/全部payload/checkpoint核对。旧无manifest stream继续旧消费但不追认完整历史；缺口/残留head拒绝，不从当前值重基线。实际10001已提交事件及16MiB载荷整拒，不截断。
- 内核按独立源真实顺序推进UTC日末：成员加入/移出/重加、Issue/PR闭合/重开、原生秒估算及SQL实际number/formula变化真实重放。原生int64/自定义十进制求和精确，公式使用每一天当时定义/值；不以今日默认值补缺。完成明确closed不冒称merged；覆盖最大起点、partial首日/今日、倒退/未来/缺估算拒绝，不冒称跨库原子或单事件总序。[契约](../backend-project-burndown-core.md)。
- 42新测试、最终3744全服务、类型及构建通过，175扩展专项详见冻结收据，0失败/skip。最终第三全新原四scope OAuth真实燃尽5组通过：实际关闭/重开/跨Project迁移/merged PR、实际浏览器web表单1h/2h→3600/7200秒、撤权checkpoint保留、5次native重启/无凭据独立进程重放。旧history3/HTTP7/负责人10/字段6/consumer4/nativefeed6组10成功页同实例重跑通过。
- 初始history7/engine5可编译RED及残留head/未合并PR时间戳RED保留。首真实原生before不匹配发现未合并PR的merged_unix自动更新，不是合并时间；补RED后仅此非合并时间比较例外，原始载荷及其它事实不放宽。第二实例前三组通过后因验证器寻找旧_csrf超时，按当前原生Go同源保护/实际FormData/fetch协议修夹具，未禁用保护、改timeout或写库造估算。早期类型/工具编排错误均保留。
- 907旧源不变、4必要修改/5新增源，前102及全部旧冻结/37patch/clean原生源码/binary逐hash保全；未重跑Go。[本批索引](../evidence/r02-project-burndown-core-20261123-artifacts.csv)。三实例停止，5130/4930/4931无监听；仅本地，不push/合main/部署/替换旧实例/A UI。

**直接继续任务4公共消费及任务3/其它原剩余要求**：计算内核本批已完成，仍缺默认关闭的公共当前授权燃尽HTTP、当前原生成员/状态/估算可靠终检、字段feature gates及真实撤权/竞争。普通REST不暴露原生estimate，不能只凭closed/member当前核对冒称估算实时；需沿既有可靠上下文做正确证明。通用自动规则/actor迁移治理、资源日历/其它高级规划与原目标联验及其余32目标继续。45目标 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，历史102/main74、全B active，学校SSO排除；不以内部组数签R02.4。

## 2026-11-23 任务4第三段：公共当前授权燃尽预览

- 独立默认关闭POST预览/共享返回类型接线，原同源CSRF、4KiB严格字节JSON、明确UTC范围及metric；WEB_WRITE关闭仍读，不提供GET/HEAD消费。独立明确私有持久库与所有DB/static真实路径分离，不派发规则/原生写或更改字段；公共只给chart及明确非原子观察证明，不暴露原始历史/current事实/cursor。[契约](../backend-project-burndown-http.md)。
- 原生既有可靠feed在caught-up游标再读时打开当前head新上界，故先追平旧+新、计算后再新上界追平并核对完整head，不用普通REST猜原生estimate，无须新原生补丁。guarded membership核对全部当前成员/Project/Issue身份状态，最后完整权限await之后同步field revision/指定version的完整history核对，无后续user-only await。真实估算变化/关闭重开ABA/本地消费CAS等整拒，不静默用旧图。仍非分布式/授权原子，最后观察后的窗口不被消除。
- 字段history基线及各真实定义状态复用全部既有feature gates，不因今天归档绕过；count/native不读SQL历史。25新测试、200专项通过；3769全服务、最终类型及构建通过，0失败/skip。初始10可编译RED、实际primitive metric500追加RED与修复、夹具feed计数/缺options/Windows清理失败全部保留，不改旧证据或放宽产品。
- 最终第二全新原四scope公共燃尽6组通过：真实count/native/SQL及原门户字段5→8/真实formula36，native close/reopen/跨Project双方迁移/merged PR、真实web估算最终上界竞争拒旧值、实际feed前/最后repo await撤权、native+portal app重启后重新OAuth恢复。旧core5/history3/HTTP7/负责人10/字段6/consumer4/nativefeed6组10成功页同实例重跑，6次native重启；第一5组只作中间结果。
- 982其余登记旧源/37patch、前120及全部更旧冻结/原生clean源码/binary保全，未重跑Go。[本批索引](../evidence/r02-project-burndown-http-20261123-artifacts.csv)。两实例及嵌套app停止，5140/4940/4941/4942无监听；不push/合main/部署/替换旧实例/A UI。

**直接继续任务3通用自动规则/actor治理及任务4其它原规划**：燃尽公共消费不再列为未接线；通用触发/动作规则、actor迁移/治理、资源日历/其它约定约束与高级规划、任务5原目标联验及其余32目标继续。45目标 **12 VERIFIED / 1 IN_PROGRESS / 32 TODO**，历史102/main74、全B active，学校SSO排除；不得以本公共预览/检查组签全R02.4或全B。
