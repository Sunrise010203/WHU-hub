# Mixed PR Reviewer Management Implementation Plan

**Goal:** 推进F06团队审核人请求，支持与个人请求共存、完整读取/候选/单项添加撤销；不提交review或解决审核草稿隔离。

**Assumptions:** 用户已要求自主执行，不委派、不再反复求方案确认。原四scope/Gitea唯一数据源，不改UI/真实.env/旧服务/业务库，不push/合main/部署。组织写权限仅用于已批准的独立虚构fixture provisioner，与两个产品actor分离，不进入产品OAuth。新read/write开关独立默认关闭，write依赖read。

**Design:** 原个人路由遇team会拒绝，直接过滤team或静默扩旧items均不合适。新增`/reviewer-management` GET/HEAD、`/candidates`完整有界候选及POST kind=user|team的单项变更，同时返回个人/团队集合，旧个人路由和响应保持原样。复用旧双仓PR/分支/commit核验，新增显式strict模式只作用新入口：固定/独立刷新actor/token/精确scope、严格UTF8 bytes、PR原生ID、组织目标owner类型和身份。普通write（无需org owner）可管理，read可读；直接个人Fork沿原双仓授权范围，不扩大到所有Fork。

原生首门禁`1794642155240`证明：原四scope非owner writer可用`team_reviewers:[name]` POST201/DELETE204，个人请求保留；`/repos/:owner/:repo/teams`能看到绑定团队（organization=null），而org清单/搜索和team detail会隐藏非成员团队，不能拿个人team清单冒充仓库候选，也不能强加org-owner权限。新候选来自固定目标仓库完整teams，按已核对owner绑定null组织上下文，PR requested teams须显式相同organization ID/name；证明code/pulls读资格，绑定team ID/原生name/units map，非请求人的任意org/team路径不接受。

1. 补原生门禁：repo teams分页参数是否被忽略/超过20完整集合、team名称/权限/绑定变化、重复请求与If-Match、归档/关闭PR单元/关闭PR、直接Fork双端当前可见性及refs，保留真实失败。
2. 先红测试：独立开关/依赖、HTTP/输入、mixed快照/候选/单写、旧个人路径仍拒team、ID/name/org/units/数组容量/坏字节、scope/token独立变化、双仓/版本/资格变化、个人共存管理、撤权及审计未知；最小实现，不创建第二套数据/成员授权。
3. 新真实双context四scope OAuth：非owner writer个人与team增删且其它请求保留，team非成员但repo授权足够、实际改名/解绑/归档/unit/closed/撤权；单次原生201后独立撤权导致503且结果保留、无重试/回滚/补偿。支持当前请求人已非候选的清理，但native姓名绑定仍必须明确有效，不猜slug。
4. 冻结源码，专项/全服务/类型构建/新native与OAuth、旧个人reviewer与工作台兼容；保留失败及全部历史证据SHA、归档/原始字节/index核验、准确contract/ledger/AC。revision不是CAS/持久幂等/原子撤权；无新UI/非作者/容量/生产，安全审核NO_GO/其它F06及全B继续保留。
