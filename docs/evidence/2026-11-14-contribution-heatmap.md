# 2026-11-14 贡献热力图原生核验回执

基线`a4b760f`，分支`codex/b-contribution-heatmap-gate-20261114`，冻结源码`b72dcdc8fd289d61c371a11be5a231bf3e2cbdf4`。新增隔离native-only探测与反例断言，**无产品代码修改、无新增能力，累计仍60**；不是60完整包、F11或全B结项。[结论契约](../backend-contribution-heatmap.md)、[计划](../plans/2026-11-14-contribution-heatmap.md)、[汇总](contribution-heatmap-20261114/summary.json)。仅本地提交，不push/合main/部署/生产启用。

## 结果与证据

| 验证 | 原始结果 |
|---|---|
| 原生初探 | [native-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/contribution-heatmap-20261114/native-first.json)，实例1794649026065，4组；仅分阶段观察，尚未添加Issue单元/最终计数矩阵断言，不事后改写成冻结版本 |
| 原生断言版 | [native-asserted.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/contribution-heatmap-20261114/native-asserted.json)，实例1794649148540，5组通过 |
| 冻结原生 | [native-frozen.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/contribution-heatmap-20261114/native-frozen.json)，实例1794649249462，5组通过，含真实关闭单元/撤权/隐私/隐藏设置和具体计数反例 |
| 原完整服务 | [services-frozen.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/contribution-heatmap-20261114/services-frozen.log)，1349通过，无新增服务测试；不是声称新贡献产品先红后绿 |
| 类型/构建 | [types-first.log](contribution-heatmap-20261114/types-first.log)、[types-2.log](contribution-heatmap-20261114/types-2.log)、[冻结类型](contribution-heatmap-20261114/types-frozen.log)为空且命令成功；[构建日志](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/contribution-heatmap-20261114/build-frozen.log)成功，无依赖更新 |
| 旧公开活动兼容 | [legacy-activity.json](contribution-heatmap-20261114/legacy-activity.json)，实例1794649308034，真实四scope OAuth6组通过；无mock响应/直写业务行、产品原生写0。只是旧功能回归，不是新贡献入口验收 |
| 旧工作台 | [browser-frozen.log](contribution-heatmap-20261114/browser-frozen.log)，4通过；无新贡献UI |

native模式准确标记 `CONTRIBUTION_HEATMAP_NATIVE_ONLY`；没有访问生产账号或真实业务库，三身份使用原四scope `write:user write:repository write:issue read:organization` 的隔离CLI令牌。初探和断言版的原始日志/报告均保留，未覆写首轮事实。构建/完整CPU服务测试完成后才运行native和浏览器。

## 实际发现

- 两条公开Issue/评论令三viewer计数都为2；新增两条私有动作后本人/owner为4，无关系reader仍2，reader访问私有仓库实际404。聚合包含**viewer有权访问的私有贡献**，不是viewer无关的公开总数，不把这种授权差异称为原生越权漏洞。
- 关闭公开仓库Issue单元，聚合仍4/4/2；原生没有逐仓库/动作维度供门户依据当前unit独立过滤。
- 实际hide_activity=true并读回后他人热力图为空，本人仍4；隐藏期间公开新增一条后本人5、他人0；恢复设置后本人/owner5、无关系reader3。公开User资料不含hide_activity，不能假装从profile已独立核验完整设置。
- 公开仓库转私有使reader聚合为空；再转公开恢复3，而同一reader performed feed仍为空，本人的三条旧公开动作均保留is_private=true且嵌入仓库已非private。直接使用热力图会与现有公开活动历史隐私排除口径冲突。
- 撤销来源的另一私有仓库成员后，本人5→3而owner仍5；source limited仍允许已登录他人读计数，private时他人404、本人仍可读。匿名403只说明此隔离实例要求登录，不外推其它配置。
- 不把timestamp样本解释成精确日历/年度/全部GitHub贡献定义；仅确认所造Issue/评论变化。未新增产品开关、路由、缓存、权限、前端或资源。refs前后相同；造事件、设置隐私/权限是独立fixture写，不冒称整个验证过程无写入。

结论为**当前原生聚合直接包装成公开贡献图的路线NO_GO**。不是所有贡献路线已穷尽，也不将受限动态窗口累加或更名原生计数算完整贡献交付。完整个人主页/贡献定义、权威来源/覆盖、授权与隐私证明、更多贡献类型/时间/分支/容量、A/C新UI、非作者/生产签收及其它F域/全B继续保留；学校SSO排除。

## 字节保全与清理

[source-manifest.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/contribution-heatmap-20261114/source-manifest.json)记录636源码文件，冻结后SHA全部相同；与基线相比server/shared/src/ops/tests/.env.example/package未改，本次产品开关及行为不变。[history-before.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/contribution-heatmap-20261114/history-before.json)备份1984历史证据，浏览器覆盖输出另存后[1984文件字节恢复相同](contribution-heatmap-20261114/history-restored.json)。

本轮29个归档文件（含全部原始日志、三轮native、旧OAuth、harness和browser报告、脚本及manifest）加本回执，不覆写旧证据。[SHA256SUMS](contribution-heatmap-20261114/SHA256SUMS)逐项核验、Git属性-text及Git index原始字节比对；[凭据模式扫描](contribution-heatmap-20261114/credential-scan.json)无命中，不是通用无秘密保证。[清理](contribution-heatmap-20261114/cleanup.json)确认4580/4480/4288监听及四个本批Gitea进程全部关闭，没有停止现有服务或启用生产。
