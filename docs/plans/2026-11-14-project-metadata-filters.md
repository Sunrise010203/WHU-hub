# Project standard metadata filters implementation plan

**Goal:** 继续F09实际缺口，补当前有界看板的标签/负责人/里程碑ID及未设置条件，且不增加逐卡上游请求；不是自定义字段或完整高级Projects。

**Architecture:** 新独立默认false开关依赖既有filter/read，扩展新filter路径的可选条件；旧路径和旧query输出不变。复用双轮列卡片＋当前alias原始响应，在相同观察中解析并比较标准元数据ID集合；内部额外字段不返回前端。原生唯一来源，无新表/索引/权限/UI。

**Assumptions:** 用户已授权自主连续开发、不再逐方案确认且不委派。学校SSO排除；不改真实.env/旧服务/业务库，新增fixture仅隔离实例；本地提交，不push/合main/部署/启用。前轮3ca2e1d/42867e2是已验证进展，不重复计数。

## 1. 原生门禁先于交付判断

- scripts/verify-project-metadata-filter-gate.ts复用既有全新Projects fixture，独立设置标签、负责人、里程碑；记录真实空labels/assignees/milestone形状与多负责人、Issue/PR混合、closed里程碑和两种列表/当前alias一致性。
- 验证原生筛选参数是否被忽略、关闭单元/归档/撤权边界、refs保持；产品不向原生传递未核实的筛选参数。不把native列清单完整性冒称全部Project成员账本。

## 2. 红测试与最小实现

- 新query仅开启WEB_PROJECTS_METADATA_FILTERS_ENABLED时接受labelId/assigneeId/milestoneId，每字段为规范正整数或精确none，组间AND并可与旧条件组合；未知ID自然无命中，不另查目录推断存在性。响应filters仅追加本次请求的字段，不请求时输出/读取行为与旧filter一致。
- 内部labels最多200、assignees最多50，严格正整数/无重复、集合按ID规范；labels必须显式数组，assignees原生null为空或显式数组，milestone必须显式null或对象id。缺失/畸形/矛盾legacy assignee不当空。无需姓名/颜色/用户资料，内部metadata不返回。
- shared/projects.ts让ProjectColumn/ProjectBoard可泛型承载内部卡片投影（默认原类型）；projects-read.ts提取原有双轮扫描到单一私有泛型实现，旧projectBoard仍原parser，新projectBoardWithMetadata强制先旧card解析再追加metadata。所有原上限/权限/单位/顺序/严格bytes保留；新投影同时纳入list-vs-alias及两轮完整digest，避免额外HTTP读取与稳定性漏洞。
- project-board-filter.ts新可选query规则与匹配，仍用原局部凭据/最终全部卡片类型单元守卫，输出删内部metadata；routes及.env.example新默认false/dependency。关开关后新query400、旧filter仍可用。
- 新专项先红：三轴ID/none/组合/空结果/旧条件、仅必要字段回显、集合顺序变化不冲突但真实元数据变化409、未命中卡片畸形/超限/晚变拒绝、旧无条件路径保持不解析/不回显、默认关闭/依赖/严格HTTP、额外原生GET为0、撤权/身份/单元沿原守卫。

## 3. 真实验证与冻结

- 新native/真实OAuth模式在verify-collaboration注册准确scope。真实原四scope owner/read actor，metadata AND/none及旧条件、原生元数据修改、撤权/单元/HEAD/logout/旧375px工作台，零新产品写；不mock回包/直写业务行。
- 冻结源码前先类型和专项；冻结后全服务（基线1336）/类型/构建、native和新OAuth、旧filter OAuth/旧Projects read/placement OAuth、工作台4。构建完成再浏览器；所有失败保留、只重建新fixture不重试不确定写。
- 源/历史证据SHA（基线1936）保全，浏览器覆盖前备份、保存本轮再恢复旧字节；raw归档/manifest/SHA256SUMS/Git index字节比对/凭据模式扫描/监听与子进程清理。

## 4. 交接与口径

- 契约解释数字ID/none/AND、返回无metadata、只列内已放置卡片、原生空形状、无新增固定GET（仍保守448另授权/仓库核验）和非原子/ABA/容量边界。
- 仅新增1限定能力，不把各字段/接口/测试分别计数；多值/逻辑查询、自定义字段/保存视图/迭代/路线图/自动化/跨仓/删除、A/C新UI/非作者/容量/生产与全部F域未完成范围继续，不缩减全B目标。
