# 2026-11-14 当前Project看板筛选/列内展示排序回执

仅作者隔离验证、本地提交。基线`5038d72`，分支`codex/b-project-board-filters-20261114`，冻结源码`3ca2e1d2ea015fdeb400a293a9e03165e3d0ce42`；[契约](../backend-project-board-filters.md)、[实施计划](../plans/2026-11-14-project-board-filters.md)、[原始归档](project-board-filters-20261114/summary.json)。新增**1限定能力，58→59**，不是59完整工作包或F09/全B完成。

## 本批交付及边界

- 独立默认关闭`WEB_PROJECTS_FILTER_ENABLED`依赖read；原四scope、普通仓库read、无新UI/权限/数据库/依赖/资源。旧目录和看板HTTP形状/query拒绝/原生顺序保持。
- 新GET/HEAD filter路径先读完整有界看板，再按kind/state/标题字面子串/列AND筛选；保留所有列与空列，返回规范filters和明确`placed-cards`覆盖数，不是全站或Project成员总账。
- 展示排序只在列内，title大小写敏感UTF16序、updated原生时间；同key始终id升序。没有原生重排/卡片移动产品写，默认native保持旧顺序。
- 当前全部原卡片先通过完整性/单元/当前授权核验，零命中不绕过。新路径局部绑定实际派发及独立刷新actor/token/精确grant，最后复核原看板全部卡片类型单元；旧共享helper不变。
- 非原子/ABA/最后复核后窗口仍在。20列/100总卡片、最多448固定资源GET另多次授权/仓库复核；零命中/HEAD也昂贵，无整体deadline/取消/全站并发速率或生产容量签收。

## 红绿、类型与源码冻结

| 检查 | 实际结果/原始证据 |
|---|---|
| 初始失败 | [red.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-board-filters-20261114/red.log)：14测试全部失败，路由/flag未实现及直接模块缺失；不是16项都先红 |
| 初绿 | [first-green.log](project-board-filters-20261114/first-green.log)：14通过 |
| 首轮类型失败 | [types-first.log](project-board-filters-20261114/types-first.log)：测试helper方法union不含DELETE，改测试直接inject，无产品改动 |
| 首轮组合 | [specialized-first.log](project-board-filters-20261114/specialized-first.log)：107=14新+93旧，通过 |
| 后补末次单元与坏query | [specialized-2.log](project-board-filters-20261114/specialized-2.log)：16通过；此两项不伪称包含在初始14红测试中 |
| Demo夹具错误 | [specialized-3.log](project-board-filters-20261114/specialized-3.log)：16中15通过，误用非Demo用户alice导致400；改用既有lin，不改生产逻辑 |
| 修正后专项 | [specialized-4.log](project-board-filters-20261114/specialized-4.log)：109通过 |
| 冻结后专项 | [specialized-frozen.log](project-board-filters-20261114/specialized-frozen.log)：109=16新+93旧，通过 |
| 完整服务 | 冻结前[1334](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-board-filters-20261114/services-first.log)，补两项后冻结[1336](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-board-filters-20261114/services-frozen.log)，均全过 |
| 类型/构建 | [types-frozen.log](project-board-filters-20261114/types-frozen.log)空且命令退出0；[build-frozen.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-board-filters-20261114/build-frozen.log)完成，未更新依赖 |
| 旧工作台 | [browser-frozen.log](project-board-filters-20261114/browser-frozen.log)4通过；是旧UI回归，不是新筛选UI验收 |

固定/刷新对象分离、token/精确grant/actor变化和最后独立刷新单元检查是服务夹具回归，不冒称真实OAuth已利用身份对象分离。真实OAuth的撤权/单元更改用原生API修改新虚构夹具，不mock上游成功/错误、不直写业务表。

## 原生与真实OAuth

| 运行 | 隔离实例 | 结果 |
|---|---|---|
| 首次native | `1794646490688` | 夹具建仓即`UPSTREAM_UNAVAILABLE`，0组完成，非通过；[原日志](project-board-filters-20261114/native-first.log)、[失败报告](project-board-filters-20261114/native-first.json)、[原生日志](project-board-filters-20261114/native-first-gitea.log)均保留 |
| 全新native | `1794646569983` | [3组通过](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-board-filters-20261114/native-2.json) |
| 首次OAuth | `1794646608149` | [5组通过](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-board-filters-20261114/oauth-first.json) |
| 冻结native | `1794646847554` | [3组通过](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-board-filters-20261114/native-frozen.json) |
| 冻结OAuth | `1794646872078` | [5组通过](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-board-filters-20261114/oauth-frozen.json) |
| 旧看板读取OAuth | `1794646923022` | [4组通过](project-board-filters-20261114/legacy-read.json) |
| 旧卡片放置OAuth | `1794646962004` | [4组通过](project-board-filters-20261114/legacy-placement.json)，包含既有放置写，不归入新filter零写统计 |

首轮native失败时同时有完整服务测试运行，但没有证据确认失败根因，不擅自写成纯环境/容量结论。未重试/认领该次可能已创建的仓库，随后重新创建全新隔离实例验证；产品逻辑未增加重试。原Gitea警告/失败日志逐字保留。

实际发现/验证：

1. 原生列卡片20/1/0分页、已关闭Issue和单独列PR真实存在。附带kind/state/q/sort原生仍返回同一完整集合，不能把参数派发当支持筛选；门户不向原生透传这些条件。
2. 原生关闭PR单元后卡片列表仍200。门户对全部原卡片核验，即使q无命中也422；Projects/Issue单元亦实际关闭验证。
3. owner和普通read成员用精确`write:user write:repository write:issue read:organization`登录，各读22张卡片；旧board去掉新增filters/coverage后逐字段相同。组合筛选、空命中/空列、未知列404、标题字面Unicode均验证。
4. 产品外真实标题编辑、卡片跨列移动可见；四种展示sort保留各列成员，恢复native观察仍原顺序。排序不是原生写入或卡片排序写能力。
5. 最后一轮第4次Project详情真实200后，独立fixture API撤销member；该次整个filter404，即使零匹配也不泄漏旧数据。owner仍读，重新赋read后可读；不是原子撤权保证。
6. 新filter真实OAuth产品原生写**0**、Project写审计**0**、refs保留；原生夹具准备/权限/标题/移动写及旧放置兼容写另列，不称整批一切原生请求均只读。GET/HEAD严格、无新写路由、旧工作台375px/logout与会话独立均通过。

## 字节保全、关闭与剩余

- [源码清单](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-board-filters-20261114/source-manifest.json)631文件在冻结后全服务、构建、原生/OAuth和旧兼容、浏览器结束均SHA256不变；不是只测未提交工作区后换源码。
- [历史清单](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-board-filters-20261114/history-before.json)1882文件在浏览器前备份，覆盖后的本轮报告另存，旧文件恢复后[1882项SHA全部相同](project-board-filters-20261114/history-restored.json)，没有重写历史失败。
- 归档53文件含所有红绿/类型失败/门禁失败日志、报告、截图、provenance工具、清单/cleanup/credential scan/[SHA256SUMS](project-board-filters-20261114/SHA256SUMS)；原始日志不换行归一/脱敏改写。本批文字凭据模式扫描无命中，PNG不在自动扫描范围，不是通用无秘密保证。
- [清理](project-board-filters-20261114/cleanup.json)：4580/4581/4480/4481/4288均无监听，本批7个Gitea子进程均已退出，只关闭自己创建的实例；未停止旧服务、改实际.env/业务库、push/合main/部署/生产启用。关闭新开关停新入口，旧读取不变。
- labels/assignees/milestone等元数据筛选、字段/保存视图、迭代/路线图/自动化、原生卡片排序写/批量/跨仓/Project与列删除、其它F域、完整F09及全B仍未完成。A/C新UI/非作者/容量/生产待签，不自签；学校SSO排除。
