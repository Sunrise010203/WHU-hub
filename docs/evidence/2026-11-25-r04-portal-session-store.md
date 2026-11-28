# R04 门户共享会话目录内核检查点

2026-11-25。仅门户计划Task1；**尚未接入OAuth、鉴权或会话路由，不是A7/A8、R04.1或生产验收**。

## 实现与核对范围

- 基线门户`e26c51e`，当前分支`codex/b-discussions-notifications-20261116`。独立SQLite仅存五字段证明、撤销时间、绑定元数据及最小同事务审计；认证材料仍不落盘。双连接登记/撤销、分页外22条目标、不同boot/账号、重启终态、禁止upsert复活已有测试。
- origin/clientId、格式版本、随机store身份与单调enabled绑定；关闭配置不能打开已绑定文件。严格flag默认false、启用要求Gitea及显式绝对路径。产品目前尚未调用这些配置入口，因此不声称启动门禁已经接线。
- 只参数化既有P0私有DB路径算法的env变量及sidecar集合；原排程入口和默认规则未放宽。新会话入口另拒绝journal重叠和最终链接；运行时文件dev/ino/nlink及元数据前后检查。Windows mode参数不是ACL证明；真实活跃DB的rename/replace与全部故障拓扑尚未联验。
- 撤销在`BEGIN IMMEDIATE`内核对actor与本人集合、更新终态和审计。实际SQLite审计ABORT证明共同回滚；实际COMMIT前注入可证回滚，底层COMMIT成功后才抛确认错误则UNKNOWN，不重放。后者是测试连接包装，不冒称真实HTTP丢COMMIT确认。
- 修复两处有效RED：读取中途实际元数据改变后缺proof，以及真实ROLLBACK后另一连接改变元数据。错误处理重新检查目录；目录损坏优先报503而非误报401。提交不可证明分支仍优先UNKNOWN，不伪造回滚。

## 保存的验证记录

所有命令、原始日志、退出码与失败源码在ignored `.runtime/r04-portal-session-store-20261125`，Node v26.10.0，使用已有tsx/TypeScript，无新增依赖。

| receipt前缀 | 结果及准确含义 |
| --- | --- |
| baseline | 旧账户会话/P0路径17通过，exit0 |
| existing-app-red | 两个独立旧app不能共享列表、开flag缺路径未拒绝，2个行为失败，exit1；**Task1没有接线，仍未解决** |
| kernel-first | 27项中26通过/1失败，exit1：目录故障误报401，未删断言 |
| rollback-classification-red | 1个有效失败，exit1：回滚后目录故障误报401 |
| typecheck-first | exit1：两处测试回调隐式any；仅补string类型，不放宽编译配置 |
| kernel-fixed | 新内核/路径及原P0路径28通过、0失败/skip，exit0 |
| task1-affected | 原账户模型/HTTP/会话及排程配置store/routes、资源排程/预览195通过、0失败/skip，exit0 |
| typecheck-fixed | `tsc --noEmit` exit0 |

本批原件与最终源码快照见[制品索引](r04-portal-session-store-20261125-artifacts.csv)。前11份原生会话索引共894条逐hash保全。已关闭的独立诊断临时目录经canonical父路径/prefix核对后清理；不改旧runtime。

## 下一步和未完成项

- Task2先建立真实SQLite、两个独立app的受控OAuth行为RED，再接OAuth登记/每请求前后证明/logout终态；fixture不替代真实OAuth。
- Task3共享本人列表/撤销/只读状态及错误契约；Task4两个独立真实门户进程和A1–A12完整联验。原生普通轮换产品消费者完整仪式等缺口仍保留。
- 该检查点未跑最终全服务/build，不替代候选最后全量门禁；功能默认未启用，没有生产修改、main push或A/C代签。
- 45目标保持12 VERIFIED / 2 IN_PROGRESS / 31 TODO，全B active。完整阶段验收后才按用户授权正常同步GitHub main，不推中间内核。
