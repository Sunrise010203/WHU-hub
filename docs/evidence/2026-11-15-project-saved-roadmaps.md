# 保存统一路线图配置验证回执（2026-11-15）

- 基线 e7a2708；计划 d848c1f；冻结源码 **4132d1bb3758bd9a363d0c79f22f7103c6f0960a**；分支 codex/b-saved-roadmaps-20261115。
- [契约](../backend-project-saved-roadmaps.md) / [计划](../plans/2026-11-15-project-saved-roadmaps.md) / [机器摘要](project-saved-roadmaps-20261115/summary.json) / [SHA256](project-saved-roadmaps-20261115/SHA256SUMS)。
- 新50专项，相关157专项；服务2292/2292，Projects与列888/888；tsc/build、既有工作台4/4。739份冻结源码/3109份历史证据逐字保全；根browser-tests原字节恢复。
- 新真实四scope OAuth8组；另10条独立旧链：portfolio6、roadmap7、recurring6、membership7、fields9、mixed7、saved7、formulas6、defaults7、required7。所有重测试串行，OAuth期间不重建dist；仅本批实例/测试监听关闭，不停止旧服务。

## 真实能力证据

两个私仓/三个Project、同Issue跨Project独立值、日期/手动/循环迭代及真实PR Issue alias；普通read个人创建、个人隔离、共享read与当前非创建者writer管理。定义通过门户API保存，业务SQL仅只读观察，未种值或mock响应。真实字段/成员变更立即反映，读取前后配置行不变，无cards/groups/bars结果持久化。SQL CAS竞争一200一409、归档最小回执及恢复；撤第二仓read后get/list/apply不回放条件，无卡片扫描，仍可最小归档或完整新目标显式修复。

末段anchor Project GET时通过真实门户API修改先前字段，最后目标GET时实际更新保存定义，分别409拒绝；末轮真实撤首仓read拒绝。只读观测实际SQL提交后降共享writer为read，返回SAVED_ROADMAP_WRITE_UNCERTAIN，恢复只读核对发现revision已递增，不伪回滚。portfolio关闭仍可修复定义、apply503；新开关关闭不影响旧portfolio和saved-view，重启保留精确查询、定义及值。旧saved-view完整行和origin版本前后相同。全部18936次产品原生请求GET（含登录/授权，非单接口预算），refs不变；无新UI/库/scope。

单元另验证100域内容量/共享跨创建者合计、21候选整页授权和SQL页变化、32KiB HTTP与24KiB规范定义、UTF8名称边界、各字段/组合查询flag关闭不丢语法、origin/schema/持久路径，以及直接portfolio仍合法而最终保存配置包装超256KiB整拒。真实小样本不等于生产容量或非作者签收。

## 保留失败

初始23/23红（路由尚未存在），首版23绿、扩展36绿；初次tsc三处类型问题精准修正。扩至50项时49绿1红：过大定义测试把合法/api/v1/user身份核验误当业务读取；只改断言为允许身份GET、仍禁止Project/卡片读取，不放宽产品认证。一次PowerShell内联Python引号失败没有修改文件，使用精准补丁修正并保留失败日志；最终50/50与157/157通过。所有初始失败日志归档，不倒填全绿。文档归档初次diff检查发现Windows换行转换把旧CRLF再次翻译；改从HEAD原始文档只插入新段落，保留失败检查日志，复核旧段落不变及diff检查通过，未改产品源码。

## 未交付与计数

79→80只计一个配置生命周期+live apply限定能力，不按CRUD/API/目标/测试拆计；不是完整跨项目规划/F09/全B。默认关闭，仅本地提交，不push/合main/部署/启用。原生ABA/最终观察后窗口和原子撤权未解决，无整体deadline/生产并发容量承诺；A/C非作者和生产PENDING。依赖关键路径、全站发现/索引、燃尽/自动分配/可靠事件/自动初始化/批量/通用自动化、真实无列验收/管理写及其它F域仍缺；学校SSO排除，长期全B目标active。
