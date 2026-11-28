# R02.4 负责人空集合条件写执行清单

承接用户已批准的新计划任务3与自动规则清单第4项，不另开设计审批、不派子代理。仅本地独立0037候选，学校SSO排除，不push/合main/部署/改A UI。

**目标**：自动负责人只能在当前真实成员、当前actor及目标可分配权限均成立且原生负责人集合为空时添加一个明确用户；不得先GET后普通POST，不替换已有人工负责人。

**方案取舍**：普通assignee POST缺原子空条件，拒绝；门户锁无法约束原生UI/API，拒绝；复用原生共同Project/Issue事实锁，在同一事务检查并写，保持原权限窗口/ABA及非分布式原子限制。失败未知由后续durable派发意图阻断重试，不把新端点当幂等API。

1. 在独立`.runtime/native-gitea-source/r02-project-assignee-conditional`实现`services/projects/assignee.go`与行为测试；复用完整membership actor-bound revision，输入明确member行/Issue稳定ID、assignee稳定ID及精确login。测试实际Issue/PR、已有负责人不写、旧行移出重加拒绝、配置读后内容变化拒绝、当前actor/目标用户/Issue或PR单元写权限、事务回滚/事件失败和两个并发候选。先保留可编译RED，再GREEN。
2. 新增`modules/structs/project_assignee.go`和独立POST `/projects/{id}/assignee/reliable`；严格小body/未知重复键/尾随JSON/额外query拒绝，原四scope、no-store和能力header。旧membership API和普通负责人API不变。先router拒绝测试，再实现/生成校验Swagger、旧schema保全。
3. 原生相关全包、旧失败集合对照、fmt/lint、37patch精确重放、clean独立构建；真实原四scope下并发人工分配/撤权/旧成员等直接API验证。保全旧897源/36patch/全部冻结/binary，不以Go或测试数量增加业务数。
4. 后续门户规则另接durable派发意图、配置版本/执行actor、写后UNKNOWN只读核对不盲重试/补偿、真实重启恢复；不能用原生条件端点独自签负责人自动规则。通用规则/SQL完整历史/燃尽/其它高级规划及32 TODO继续，全B active。

**本批起点**：`7c16ec9`；旧字段规则100制品已冻结。clone后首次checkout因Windows长路径部分失败，未修改旧树；仅在新clone本地开启core.longpaths并恢复精确0036，保留此工具历史。不停止他人进程、不修改旧finalizer。
