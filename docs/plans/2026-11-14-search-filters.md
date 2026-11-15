# Cross-repository Discussion Search Filters Implementation Plan

**Goal:** 推进F12跨仓筛选，为既有Issue/PR搜索补owner、created_by、created、assigned、labels、milestones、since、before；不是评论/代码搜索或完整F12结项。

**Assumptions:** 自主执行且不委派；Gitea唯一数据源、原四scope、旧搜索不变。不改UI/真实.env/旧服务，不push/合main/部署。只读业务，不执行用户仓库代码。新筛选严格默认关闭，至少依赖一种旧搜索已启用；各旧搜索仍分别受自己的开关控制。

**Architecture:** 新`WEB_DISCUSSION_SEARCH_FILTERS_ENABLED=false`只允许既有两路径增加命名query。q仍必填，page/state不改；owner/created_by为安全login，created/assigned仅显式true/false；标签/里程碑为各最多5个唯一精确名称（逗号分隔、单项100UTF8字节、不trim或猜测大小写），时间为严格有效UTC秒时间且since<before。新query逐字段固定映射原生参数；不接受URL/type/limit/actor/team/review/mention控制。采用三窗口/两轮固定详情及最终所有命中仓库当前授权，作者/分派/标签/里程碑/时间/owner条件必须在每次原生观察和详情独立验证；坏字节、缺字段、原生忽略条件或不匹配整单拒绝，绝不静默移除/补位/声称空成功。只投影旧最小结果，不泄露筛选证明中的用户资料/正文/元数据。非原子/无缓存/无新audit。

1. 原生门禁：全新三仓（两可读一隐藏），两作者、分派/标签/里程碑、Issue及PR、时间边界/组合/空过滤；记录无效名称被忽略的真实行为、撤权/关闭unit/归档和refs。失败报告保留，先证实组合语义再实现。
2. 先红测试：旧关闭/依赖、两kind精确转发和投影、组合真假/歧义/重复/格式/容量、原生坏数据/UTF8/忽略过滤、窗口/详情/最终身份与grant独立变化、空结果/HEAD。最小policy复用旧搜索路径，不引入第二套引擎。
3. 真实双context四scope OAuth验证两种搜索、组合/无结果/旧接口兼容、原生变更、撤权/归档/unit/退出，零产品write且refs保留。无mock/业务行种入。
4. 专项/全服务/类型构建/冻结后门禁与OAuth和旧搜索兼容；原始红绿及失败保留，源码指纹/历史证据SHA核验。契约/台账/F12/交接同步，明确未完成及容量/非作者/生产待办；不靠本切片宣称B完成。

**原生发现与修正：** 不存在的labels/milestones会被全部忽略并返回宽泛结果，故独立谓词核验失败整单409，而非假空成功。created=true覆盖created_by，冲突的他人作者条件在派发前400；同本人可组合。原生updated_at为+08:00，输入仍规范UTC秒，原生有效RFC3339秒偏移按实际时刻比较（两边界包含等号）。撤权后重新授权，native assigned=true可包含assignees为空的Issue；首次两次OAuth在HEAD期待200失败，诊断保存了实际raw读投影。产品返回409正确，后续验收先明确断言该拒绝，再只恢复一次性fixture分派以继续HEAD，不改产品、不吞错误、不重试产品请求。
