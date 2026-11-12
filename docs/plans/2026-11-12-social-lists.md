# 本人关注/粉丝窗口实施记录

用户要求直接继续全量B开发、不等待方案评审。沿用默认关闭/原四scope/不改真实环境/仅本地提交；学校SSO排除，串行实施，不委派。

**Goal:** 新增当前actor自己的following/followers有界分页清单，仅输出当前公开普通用户最小投影，明确原生窗口覆盖而非完整社交图。

1. 全新虚构实例建立21个双向关系，验证20/1/0分页、public/limited/private资料/关系窗口行为、未授权及身份隔离；不依赖列表原始总数证明当前隐私。
2. 先写失败测试；独立WEB_SOCIAL_LISTS_ENABLED依赖WEB_SOCIAL_ENABLED，GET/HEAD无正文，唯一page参数1..10000/每页20。三个原生窗口观察夹两轮当前资料核验，变化/异常整页失败。实际资料404/已知非公开/非普通/本人可省略，windowComplete=false；原生403/未知损坏/暂态故障不得当省略。无遗漏原因/数量、无补扫、hasMore按原生窗口长度。
3. 最小实现shared/social.ts、server/social.ts/social-routes.ts、Gitea固定资料GET404例外和.env.example；不增加UI/写入/DB/scope。专项→全服务→构建/tsc。
4. 新实例精确四scope双context OAuth验证21个双向关系的分页/受限私密省略/旧接口兼容/资料变化/退出、零产品社交写；既有206主浏览器后7课程串行。488旧证据备份/恢复核对，记录所有失败日志。
5. 源冻结本地提交，契约/台账/原始证据/含ops源码指纹与磁盘-index-HEAD校验。按一个限定双向关系读取能力计数，未验收不增加累计29；全F11/B不结项。
