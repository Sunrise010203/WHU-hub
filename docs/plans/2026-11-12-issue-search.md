# 跨仓普通 Issue 关键词只读搜索实施记录

用户要求直接继续B开发，不等待方案确认。沿用学校SSO排除、默认关闭、不扩scope/外部资源、不改真实环境、仅本地提交的边界；串行实施，不委派。Star筛选已有实现，不新造重复接口或增加完成计数。

1. 全新虚构Gitea实例观察`/repos/issues/search`的Swagger、跨两私库21条普通Issue分页、query/state/type、read成员隔离、归档/单元关闭/真实撤权，记录原生行为而非按schema猜测。若不满足可用性或授权，不做产品接入。
2. 失败先行测试；`WEB_ISSUE_SEARCH_ENABLED=false`，GET/HEAD `/api/portal/v1/search/issues`，仅q/state/page：非空UTF8 q最多200字节，state默认open/可closed/all，page1..10000，固定20。返回最小仓库身份/Issue摘要/页/hasMore/nonAtomic，无正文/作者/URL/原生total。严格禁止正文/未知query。
3. 三次同一原生窗口观察，夹两轮每命中当前仓库/普通Issue读取和投影核对；所有仓库/Issue/单元、身份/凭据/grant/会话最后复核。未知/畸形/超限/重复/PR、撤权、状态或投影变化整页失败，不把403/404当遗漏，不凑满/缓存。顺序观察不是原子搜索快照，无全文索引/导航/精确计数/UI或生产容量保证。
4. 新增专项→全服务→build/tsc→全新原生和真四scope双context OAuth；完整206浏览器后7课程严格串行。524份历史证据先保全、新输出后恢复；源冻结及disk/index/HEAD指纹核对（含ops）。只有最终验收后累计30→31，按一个限定搜索能力计，不称F12/全B完成。
