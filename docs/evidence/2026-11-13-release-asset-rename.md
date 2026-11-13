# B增量回执：Release附件可逆重命名；卡片排序NO_GO

## 范围与受测源

基线`d8037a0`，分支`codex/b-project-card-order-20261113`（先做卡片门禁，随后转做附件更名），冻结受测源`8d230a4e5829a7184dbb692c2ce42840784a2da0`。[更名契约](../backend-release-asset-rename.md)补F18单个附件name修改，published/draft均支持。独立默认false，依赖Releases及附件read、精确原四scope；当前非归档write/明确Release单元、同actor/token/grant/会话。双预检及最后权限检查，单次固定PATCH仅name、严格原生201确认，写后完整快照仅目标name变化与ID-only审计。

无新UI/DB/依赖/额外scope，不上传/删除/替换文件，不启Release manage/publish；学校SSO排除。仅本地提交，未push/合main/部署，不将前次PR #9当本批发布。**新增1个限定附件更名能力，累计40＋1＝41个后端能力/修复子项，不是41个完整工作包。** F18/全B及新UI/非作者/生产未结项，其它B缺口不转移为“只等A/C”。

## 最终验证

| 检查 | 结果 |
|---|---|
| 新专项＋原Release | 新12＋原75＝87/87，失败/取消/跳过均0 |
| 全服务 | 1014/1014（基线1002＋12），失败/取消/跳过均0 |
| TypeScript / Vite构建 | PASS |
| 冻结后全新原生附件更名门禁 | 4组，`phase2-isolated-1794539495919` |
| 冻结后全新真四scope双context OAuth | 4组，`phase2-isolated-1794539514012`，无mock/业务库种行 |
| 冻结后全新原生卡片排序门禁 | 4组，`phase2-isolated-1794539474839`，明确NO_GO，无产品实现、不计数 |
| 既有Release/组织/归档浏览器专项 | 10/10，0 skipped/flaky；demo/mock兼容，不当新更名UI验收 |
| 主浏览器全套 / 课程Pages | 本批未重跑；此前干净main同顺序252通过/12失败、课程6通过/1失败仍保留，不冒称全站全绿 |
| 新更名UI / 非作者 / 生产 | 未实施 / PENDING / 未启用或签收 |

原生实测read403、nonadmin writer201，可改Unicode/恢复旧名、published/draft均支持；UUID/size/createdAt及21附件目录其它metadata保留，真实非UTF8字节SHA256=`b3648feed3ef8b60aa1e7068ac5e2e3d5d1e04d0ab6fd2543e572bc1722326b5`。跨Release/仓库404、关闭Release单元403、真实降级403/恢复后再撤权404，Release字段及refs保留。错误If-Match、重复相同name及其它附件精确同名均201，且**原生归档仓库附件PATCH仍201**，不能依赖原生归档守卫或声称CAS。

真实门户两独立OAuth context精确`write:user write:repository write:issue read:organization`。read管理403、实际提升nonadmin write；owner/member revision不同、跨actor reuse409。published/draft各更名及恢复，共4次实际产品写；no-op/旧revision/当前Release精确同名409。完整21目录、目标UUID/其它附件/Release字段/refs保留；更名过程原生下载计数不变。另行通过既有门户下载双读真实非UTF8字节，增加原生计数2，不当作rename自身读取或零副作用下载。

门户独立归档管理/写入409、关闭单元422；外来Release/仓库管理404，借其它Release revision的POST先409，符合快照先验顺序。实际降级管理/写403、恢复后再撤权管理/写404，owner仍可管理；退出GET401/POST先CSRF403。严格query/GET和HEAD正文/安全名/额外字段/空HEAD/CSRF均验；375px既有工作台无横溢，页面错误0。持久审计正好4条`release_assets.renamed`，仅ID detail。

## 卡片排序NO_GO，不计完成

[限定原生REST结论](../backend-project-card-order.md)：`MoveProjectIssueOption.sorting`是int64，但列内卡片列表无sorting，不能观察/核验当前rank。三卡相继写0后为[3,2,1]，再次写卡片1为0仍[3,2,1]；-128或精确int64最小字面值也不能使重复写的卡片1置顶。最终脚本显式断言缺rank、重复同值及极值不能保证首位，报告`verdict:"NO_GO",productImplemented:false`。

read/write、PR全局Issue alias、closed/归档/单元和真实撤权、控制Project成员/正文/refs保留均留原始响应。没有卡片排序产品路由、开关、UI、第二套DB或删后重绑/补偿绕过；门禁通过不是业务验收，不缩减F09剩余，也不宣称所有替代路线均不可能。最初发现实例`phase2-isolated-1794538613880`与最终NO_GO均保留。

## 失败与修正

初始12个新测试因缺路由/实现全红，`red.log`保留。首次实现87项中86通过/1失败：成功测试给第二附件设置了与目标相同的原名，恢复旧名正确触发精确同名409。仅将该成功夹具的另一个附件名改为独立值；专门同名拒绝断言不变，随后87/87。后补缺失附件POST断言已经通过，文件虽命名`foreign-red.log`，实际12/12，不冒称其曾红。晚期归档预检/派发后未知结果也已加入原有多情形测试。

首次原生附件门禁`phase2-isolated-1794538790571`前两组通过，错误期待归档423却收到201而失败；没有删掉归档检查，而是按真实行为保留201并验证门户独立拒绝。原生无CAS，最后检查后并发归档仍有窗口，不能用事后503宣称从未在归档状态执行。修正后发现实例`phase2-isolated-1794538914408`4组通过；真实OAuth发现实例`phase2-isolated-1794539304149`4组通过。之后冻结源码，并用上表全新实例复验才作为最终结果。完整失败日志/JSON保留，没有修改A页面/既有浏览器断言凑绿。

## 不确定性、预算与保全

更名是非原子顺序观察，无CAS/持久幂等/ABA保护；最后预检后仍可归档、撤权、同名创建或并发覆盖。写后任何非201/畸形确认、不一致、读失败、晚期归档/撤权/退出/审计失败均未知503，不重试/反向更名/补偿。仍获授权时只读人工核对，退出/撤权后停止读取。恢复旧名是新明确确认操作，管理不读取/冻结字节；夹具内容校验不冒充每次运行时均验字节。

最坏管理220固定资源GET、写330加1PATCH，另有身份/仓库检查；整体deadline/取消/全站并发/速率/生产容量需C独立预算，默认关闭。上传/删除/替换、大文件/续传、发布隔离/签名、完整新UI及其余F域仍缺，见[当前范围核对](../backend-b-current-status.md)和[A/C交接](../backend-ac-handoff.md)。

`release-asset-rename-20261113/`归档初始红测、所有中间/最终日志、首轮原生/测试失败、卡片发现及明确NO_GO、最终原生/OAuth JSON、浏览器报告/截图、537份含ops受测源码指纹、936份历史证据SHA清单及恢复结果、环境清理和SHA256SUMS。原始文件按专用-text属性存储，磁盘/index/HEAD逐份字节核验；不复制真实.env、app.ini、数据库或凭据。

浏览器新输出另存后936份历史证据逐份SHA恢复；E盘两份他人文档SHA/mtime不变。本地独立junction/static10.1.10与外部共享static10.1.10均与上批一致，本批不安装/恢复依赖，不抹去此前外部版本变化。4180/4191/4192/4480/4482/4580/4606/4498/8092测试端口无监听，仅关闭自己新建子进程。本批不改src、tests/browser、浏览器harness、依赖定义或生产配置。
