# B 增量回执：仓库 Projects 可逆元数据管理

## 交付与范围

基线`610e065`，冻结受测源`cb55754`（`cb557547832b64a19a9bb033efcd2d213d690042`），分支`codex/b-projects-management-20261112`。按用户直接继续开发指令，在既有原生目录/看板上补[创建、标题/描述编辑、关闭/重开后端](../backend-projects-management.md)。学校SSO排除，仅本地提交，不推送/合main/部署，不改变真实配置/业务库/旧服务/共享安装。

独立`WEB_PROJECTS_WRITE_ENABLED=false`，开启依赖Projects read；原精确四scope，不要求repo admin。当前非归档write/Projects单元/相同actor/token/grant/本地会话必需。新增目录和单项管理快照GET/HEAD、创建POST和编辑状态PATCH，无query，写入要求expectedRevision/confirm/nonAtomic；只允许none/basic_kanban及text_only创建。标题/描述严格Unicode和1024/16384字节上限，当前目录精确同名创建409、100项容量413，不发起原生写。

双管理快照及最后原始状态/config和授权复核，单次原生写后校验ID/字段/config、严格回读及最终revision；创建还确认完整目录其它成员/投影不变。成功审计只ID/状态，不含标题/描述。派发后任何失败统一503 PROJECT_WRITE_UNCERTAIN，不重试、删除或反向操作。原生错误If-Match仍200且允许同名，故无CAS/全局唯一/持久幂等保证；未知创建由仍获授权人员只读人工核对，不按同名自动认领或重发。

**新增1个限定可逆元数据管理能力，累计33＋1＝34个后端能力/修复子项，不是34个完整工作包。** 无删除、列/卡片/绑定写入、新UI/数据库/队列/额外scope。F09及全B未完成，自定义字段/筛选/迭代/路线图/自动化、A/C非作者与生产签收仍缺。Blame真实隔离资源阻塞未变，不重复探测或计完成。

## 最终验证

| 检查 | 结果 |
|---|---|
| 新增管理专项 | 12/12：开关/依赖、管理快照、非admin写入、严格HTTP/输入、权限/归档/单元、旧revision/无变化/同名/容量、晚期变化、单次派发未知503、回读/撤权/退出/config/审计失败、Origin/CSRF/维护守卫 |
| 全服务 | 922/922（基线910＋新增12） |
| TypeScript / Vite构建 | PASS |
| 全新原生门禁 | 4组 |
| 真四scope双context OAuth | 4组，无mock/业务库种行 |
| 完整主浏览器 | 206/206，失败/跳过/flaky均0；既有demo/mock回归，不当新管理UI验收 |
| 随后课程 / Pages | 7/7，严格串行 |
| 新管理UI / 非作者 / 生产 | 未实施 / PENDING / 未签收 |

最终原生实例`.runtime/phase2-isolated-1794481620219`：read创建/编辑403，非admin write创建两模板均201、text_only，标题/描述/关闭/重开成功，原生配置保留。错误If-Match仍200，原生精确同名仍201；归档创建/编辑423，禁用Projects创建/编辑403。恢复权限后明确读取成功，再实际撤销成员使读取/写入404，refs不变。门禁仅本次原生行为，不独自充当产品验收。

最终门户实例`.runtime/phase2-isolated-1794481635188`：两独立真实登录context，精确`write:user write:repository write:issue read:organization`。read拒绝管理，改write后仍非admin，可以创建两模板；owner与member revision不同，旧目录revision不复用。编辑标题/描述、关闭/重开后native template/card配置、原生Issue卡片绑定、另一control Project及Git refs保留。

无变化/精确同名/旧revision拒绝，归档409、单元关闭422、降权403、实际撤权404；恢复write后旧工作台正常，HEAD空、非法query/GET/HEAD正文拒绝、缺CSRF403、退出401。实际SQLite审计恰为2条created和2条updated，detail仅ID/状态/non-atomic；不是零写入批次。页面运行错误0。375px截图已实际查看：已有项目卡片正常加载，无横向溢出；没有新Project管理/看板控件。

完整主浏览器后才运行课程/Pages，新输出分别保存，再分别恢复666份历史证据；不是将前批通过结论借用于本批。

## 失败与修正（保留历史）

- 初始12项因缺新路由全部失败。首次实现11通过/1失败：匿名写被既有全局CSRF守卫先403拒绝，而测试预期401。修正为403及零派发，匿名管理GET仍401；未调整安全守卫顺序。
- 第一次类型检查失败：spread Record后的推断丢失expectedRevision/template/state属性。改为明确返回已验证输入字段，后续类型/专项通过，不以宽泛类型断言跳过。
- 新增晚期config变化红测，写入后的第二次详情观察card_type改变时，初版仍200。修正创建/编辑最终management revision必须同时匹配预期原生config，不仅比较公开Project字段；回归503未知结果，不做回滚。
- 首轮原生和真OAuth四组均通过；之后验证器新增真实卡片绑定保留和ID-only SQLite审计断言，第二轮及冻结后的全新最终OAuth均通过。冻结原生验证器还显式断言已观察到的423/403/同名201、非admin及card_type。早期日志和发现报告保留，不冒充最终验收。

- 首次暂存区空白检查报告原始build日志末尾空行。保留日志字节和失败输出；仅对本批原始.log关闭blank-at-eof/blank-at-eol风格告警，不修剪日志或改写测试结果。

## 保全、运行边界与交接

原始目录`projects-management-20261112/`包含41份内容文件及SHA256SUMS：全部失败/成功日志、早期原生/OAuth发现、最终报告/手机截图、完整浏览器JSON、666份历史清单、457份含ops冻结源码指纹与环境核对。磁盘/index/HEAD逐份核验；受测源与冻结提交一致，666份旧证据SHA256全部一致。

原两份他人文档SHA/mtime、node_modules junction、共享static10.1.7/当前10.1.10不变；测试监听4180/4480/4482/4580/4606/4498/8092全部关闭。不改真实.env/库/旧服务，不启动或下载Blame依赖。

revision/双观察不是CAS，最终预检后仍可能并发覆盖，创建同名/容量检查也有竞态；写后核对不能阻止或撤回覆盖，不承诺持久幂等或跨重启回执。管理目录最多24固定JSON GET，单项2，创建63加1写、编辑8加1写，另有身份/仓库复核；整体deadline/取消/并发/限流与生产容量需C独立预算签收。A/C待办见[集中清单](../backend-ac-handoff.md)，作者验证不代签上线，也不把其它B差距写成仅等A/C。
