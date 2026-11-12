# B 增量回执：Projects 列创建及标题/颜色编辑

## 交付与范围

基线`ea28470`，冻结受测源`6f01871c092cd78502c188eadc8844d07ddc7f4b`，分支`codex/b-project-columns-20261112`。按用户直接继续开发指令补[仓库Project列创建与标题/颜色编辑](../backend-project-columns.md)，无删除、排序、默认列切换、卡片/绑定写入、新UI/数据库/额外scope。学校SSO排除，仅本地提交，不推送/合main/部署，不改真实配置/业务库/旧服务/共享安装。

独立`WEB_PROJECT_COLUMNS_ENABLED=false`依赖Projects read，不依赖或开启Project元数据write。原精确四scope，当前非归档write（无需admin）、open仓库Project、明确Projects单元及actor/token/grant/本地会话必需。管理GET/HEAD、创建POST和编辑PATCH均无query，显式revision/confirm/nonAtomic；title至多1024字节，color仅原样六位hex或显式空串。最多20列、原生20/页只以空页结束；创建精确同名409/容量413不派发。

双完整有序管理观察绑定Project原生配置/元数据及列投影，单次原生写、严格完整列表回读、最终授权及ID-only审计；编辑保持ID/default/sorting与其它列投影/顺序，创建确认新ID/default:false及其它列保留。任何派发后失败均未知503，不重试/删除/反向补偿或按同名认领。不读取卡片或返回creator/邮箱/URL；不是卡片成员账本快照。

**新增1个限定列元数据管理能力，累计34＋1＝35个后端能力/修复子项，不是35个完整工作包。** Project/列删除、列排序/默认切换、卡片/绑定管理、字段/筛选/迭代/路线图/自动化及新UI/A/C非作者/生产签收仍缺，F09/全B未完成。Blame真实隔离资源阻塞未变，不重复探测或计完成。

另新增[当前F01–F27范围核对表](../backend-b-current-status.md)，对照既有契约纠正旧表将账户/二进制/组织管理/通知已读/Release管理/Pages等已交付子集写成全未开发的问题；旧阶段队列标为历史，主实施表同步最新Projects/模板/关系列表/Issue搜索。此文档核对不计业务完成项，不是所有历史模块在本批重新验收，也不编造同粒度剩余总数/百分比。

## 最终验证

| 检查 | 结果 |
|---|---|
| 新列管理专项 | 14/14，先失败后实现；开关依赖、严格输入/HTTP、真实空列表/分页/容量、列归属与字段、权限/归档/closed/单元、revision/无变化/同名、晚期变化、单次派发与未知结果、身份/grant/退出/审计及全局守卫 |
| 全服务 | 936/936（基线922＋新增14） |
| TypeScript / Vite构建 | PASS |
| 全新原生门禁 | 4组 |
| 真四scope双context OAuth | 4组，无mock/业务库种行 |
| 完整主浏览器 | 206/206，失败/跳过/flaky均0；既有demo/mock页面回归，不当新列管理UI验收 |
| 随后课程 / Pages | 7/7，严格串行 |
| 新列UI / 非作者 / 生产 | 未实施 / PENDING / 未签收 |

最终原生实例`.runtime/phase2-isolated-1794483080801`：读取实际Swagger列字段；read创建/编辑403，非admin writer创建201、改标题/颜色200，显式清色200且原生省略color。空none模板确实零列，创建首列201/default:false，不伪造默认列。创建保留原有列投影/顺序；错误If-Match仍200，精确同名创建201。跨Project列GET/PATCH404，另一个当前有write权限的仓库引用原Project/列404。closed创建/编辑403，归档423，Projects禁用403。降权403；恢复write明确读取200后真正撤销成员，读写404。已有卡片ID/number/title/state及Git refs保留。

最终门户实例`.runtime/phase2-isolated-1794483100370`：两个独立真实登录context，精确`write:user write:repository write:issue read:organization`。owner/member管理revision不同，read403，升write后无需admin可在已有4列及真正零列看板分别创建；旧revision不复用。编辑默认列标题/颜色并显式清空后，原生default/sorting、其它列、Project title/description/state/template/card配置、已有Issue卡片绑定及refs保留。

无变化/精确同名/旧revision409，外来列ID404；closed/归档409、禁用422、降权403、实际撤权404，owner仍可读。HEAD空、非法query/GET/HEAD正文拒绝、缺CSRF403、default额外字段400、退出401；页面运行错误0。实际SQLite审计恰2条created＋2条updated，detail仅Project/column ID和non-atomic。375px已有工作台卡片正常加载、无横向溢出，最终截图已实际查看；不证明新列控件实现或验收。

## 失败与修正（保留历史）

- 初始14项因缺新路由/模块全部失败。首次实现13通过/1失败：测试中的同一Identity对象在扫描时token/profile改变，内层Project revision比较先409，而外层应先识别身份变化401。将既有外层授权检查移到revision比较之前；未发起写入，缺grant仍403，回归全绿。
- 首轮原生门禁在卡片保留检查失败：验证器要求整个Issue嵌套Project对象逐字段一致，但它自己明确关闭/重开Project，原生Project.updated_at合法变化。修正为核对真实卡片id/number/title/state及绑定，避免把未承诺的嵌套时间当绑定身份；原失败输出和部分观察报告保留，不放宽产品校验或改写为成功。
- 第二轮原生四组及首轮真OAuth四组通过；冻结后的新原生额外验证可写外仓下的外来Project/列404。最终新实例和全套回归才是本批最终结果，不借前批Projects管理通过代替。

## 保全、运行边界与交接

原始目录`project-columns-20261112/`保存34份内容文件及SHA256SUMS：全部失败/成功日志、早期原生/OAuth发现、最终报告/手机截图、完整浏览器JSON、709份历史清单、462份含ops冻结源码指纹和环境核对。完整主浏览器后才运行课程/Pages，每轮新输出独立保存后恢复709份旧证据，逐份SHA256一致。磁盘/index/HEAD逐份核验，受测源码与冻结提交一致。

原两份他人文档SHA/mtime、node_modules junction、原共享static10.1.7/当前10.1.10不变；测试端口4180/4480/4482/4580/4606/4498/8092全部关闭，不停止旧服务或下载/启动Blame资源。

原生无CAS；管理revision不绑定卡片/creator/时间等全部状态，最后预检后仍可能覆盖，创建同名/容量也有竞态。写后不一致只能报未知，不能防止或撤回覆盖；无持久幂等或跨重启操作回执。管理快照最多12固定JSON GET，创建/编辑最多36加1原生写，另有身份/仓库检查；整体deadline/取消/并发/限流/生产容量需C独立预算。A/C待办见[集中清单](../backend-ac-handoff.md)，作者验证不代签上线，也不把B未开发业务转移成仅等A/C。
