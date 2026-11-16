# 2026-11-15 Projects保存视图交付回执

**范围：** F09个人及仓库共享查询定义后端，不是完整保存视图UI/F09/全B。累计67→68限定能力；不按7个操作、测试或配置字段拆计。学校统一登录排除，A/C非作者、容量与生产签收待完成；未push、合main、部署或启用。

- 基线`1ed44f4`，计划`703e343`；**冻结测试源码`086ab81ff1ea296e31554733aaa31f4cb0e36517`**，分支`codex/b-project-saved-views-20261115`。
- [契约](../backend-project-saved-views.md)、[计划](../plans/2026-11-15-project-saved-views.md)、[原始汇总](project-saved-views-20261115/summary.json)、[SHA256SUMS](project-saved-views-20261115/SHA256SUMS)、[源码指纹](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-saved-views-20261115/source-manifest.json)。683源码文件冻结后逐字未变，2453历史证据快照/恢复SHA一致；新证据设`-text`并核对原始Git index。

## 已实现

默认关闭独立开关，依赖logic/view/read，原四scope；只把规范查询存专用SQLite，不缓存卡片/正文/凭据。个人按创建者id/login隔离，共享当前仓库read可读/current write管理；归档仓库可读不允许任何配置修改。分页、UUID、revision SQL CAS、归档/恢复、重启持久化；配置写审计，写后失败明确409未知。

apply每次按当前定义实时复用完整Project view；原生Project存在性/单元/仓库上下文/固定实际dispatch和独立刷新actor-token-grant都复核，不让空匹配掩盖元数据错误或撤权。读取途中定义改版本409，禁止旧结果配新版本；全部产品原生请求为GET，没有新scope/UI或原生写。

## 验证

| 验证 | 结果 |
| --- | --- |
| 新专项 | 56/56（包含完整服务和下方专项内，不叠加计数） |
| 冻结全服务 | 1732/1732 |
| 冻结Projects/列专项 | 328/328，采用比上批更宽的projects/project/column-permutation glob，不把差额全部冒充新增测试 |
| 类型/生产构建 | 通过 |
| 新保存视图真实OAuth | 冻结后7组通过，冻结前修复后另7组通过 |
| 原生能力基线 | 冻结后沿用现有logic native gate 3组通过（不是新保存视图产品验收） |
| 旧真实OAuth | logic 7组、view 7组通过 |
| 既有工作台浏览器 | 4项通过；没有新增保存视图UI |

新真实OAuth覆盖owner/private与普通read个人隔离、共享读写权限、独立原生卡片期望值、真实标签变化无缓存、并发CAS、非创建者当前writer、降回read拒绝共享修改、archive/restore、归档仓库、未命中Issue/PR末段关闭422、实际成员撤权写后409未知及恢复身份读取已成功revision、注销/CSRF/HEAD/门户重启持久化。专用测试配置库4定义、9条审计，无卡片/凭据；原生refs/列卡片顺序未变化。

## 原始失败与修复（不掩盖）

[失败分析](project-saved-views-20261115/regression-findings.json)及原始日志一并保留：

1. 初始27红/0绿；首次实现14绿/13红：默认q被序列化为空字符串，二次规范解析拒绝；COMMIT后投影报错再ROLLBACK掩盖错误。修复为空q省略、提交前构造返回值。类型检查未失败。
2. 二次26绿/1红为Windows测试清理钩子先于SQLite关闭；调整测试清理顺序，后续36/48/55专项通过。不能用这些通过替代真实权限验收。
3. **两次真实OAuth仅前2组通过，第3组暴露真实权限缺陷：** 更新输入含visibility:undefined，对象spread覆盖JSON中shared属性，而SQL列仍shared；后续guard按JSON判断导致降权用户仍可归档200（应403）。第二轮独立原生查询已证实write=false，故不归咎于Gitea降权语义。改为显式只投影name/query、不覆盖任何不可变属性，并新增连续多次更新后降权的回归；56专项和后续两轮完整真实OAuth均通过。缺陷仅存在本轮未推送开发代码，未修改真实业务库。
4. 冻结验证调度时PowerShell只读HOME变量名称冲突，使8份验证日志写到用户主目录，个体测试均完成但后续证据命令路径报错。终端退出后仅移动这些新日志并逐字SHA比对，正确路径重新执行证据快照/恢复及源码指纹；未因此重跑已完成测试或伪报整个调度exit0。[位置修正记录](project-saved-views-20261115/verification-location-fix.json)。

## 保留边界

- SQL CAS仅覆盖配置定义，不是原生Project/card CAS或原生权限＋配置/审计的分布式事务；写后失败可能已经生效，只读核对不盲目重试。创建无持久幂等键，标题不唯一。
- 无永久删除、共享切换、所有权转移、自动迁移、站点默认/置顶视图；每Project每个人100/共享100含归档。repo/user更名与转移不自动继承；origin绑定不能识别同源重装ID复用，旧配置库必须隔离。
- 专用库生产路径必须明确持久化/私有权限，C需把它加入与Gitea同恢复点的停机备份恢复方案；未修改现有备份脚本、真实.env/业务库或执行生产恢复。
- apply保留完整有界view及非原子、高请求放大；保存定义包装额外占响应空间，不把内层view256KiB冒充整个包装大小。没有整体deadline/限流或生产容量签收。
- 自定义字段/未分配成员、表格完整UI、Project/列删除、卡片排序NO_GO/批量/跨仓/迭代/路线图/自动化、模板CRLF及其它F域/全B仍缺。

[清理结果](project-saved-views-20261115/cleanup.json)：仅本轮7个隔离Gitea实例已退出，4580/4480/4288监听关闭；没有停止旧服务。工作区与真实数据权限边界不变。
