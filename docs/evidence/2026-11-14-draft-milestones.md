# 里程碑守卫修复与独立草稿 PR 原生核验

2026-11-14；基线`afac7c5`，分支`codex/b-draft-milestones-20261114`，受测源码`0d28ac5`。[里程碑契约](../backend-issue-milestone-lifecycle.md)、[草稿路线](../backend-pr-draft-state.md)、[SHA](draft-milestones-20261114/SHA256SUMS)、[机器摘要](draft-milestones-20261114/summary.json)。**无新增能力计数，累计仍58**；不是独立草稿/F06/F08或全B完成。仅本地提交，不push/合main/部署/启用。学校SSO排除。

## 源码与原生事实

核对发现里程碑标题/描述/日历期限/删除早已交付，本次不重复开发。现有MetadataContext只绑actor ID/login，不持续绑定固定及独立刷新token/精确grant；lifecycle也未要求Issue单元当前开启，原生JSON坏UTF8会先被替换为合法字符，原快照再次检查字符串不能发现已损坏的字节。

原生28.2.0全新fixture实测：普通write成员可以编辑/关闭/重开、null清空期限；空字符串422，零时刻也清空。具体时刻在PATCH规范成服务器日历日末尾，继续沿既有dueDate日历语义，不引入“精确UTC期限”新契约。错误If-Match仍能200，归档/关闭Issue单元里程碑PATCH也实际200，因此门户必须独立核验。外仓ID404、read写403、实际撤权404，完整最终Git refs保持。

独立草稿实测create draft:true却false；PATCH draft:true仍false；WIP title变true，PATCH draft:false仍true，去WIP title才false。显式字段REST路线NO_GO，不靠HTTP成功、改标题、只读标志或本地布尔冒充独立生命周期，不增加产品路由/scope/UI。当前证据并未穷尽所有替代方案；整体计划保留草稿/ready及相关端到端要求，safe-review草稿隔离是另一个NO_GO。

## 先红与失败保全

- 首红13项中旧10通过、新3失败；新增写后关闭单元后14项中4失败（此前3＋晚变单元）。分别覆盖关闭/缺失/畸形unit、坏UTF8快照、固定/刷新token及grant和原生已应用后错误成功。
- 首版scoped修复专项69通过；随后追加“access每次返回新独立对象，但实际派发identity被改”的回归，15中14通过1失败。首版绑定了首次identity却向另一个捕获对象派发；改为实际派发使用同一受绑定identity，独立刷新也继续检查。不是把服务夹具宣称为真实生产漏洞利用；原始失败日志保留。
- 原生首实例`1794644724090`前2组通过后错误调用不存在的fixture helper removeMember；改用已有setMember(...,null)。第二实例`1794644835888`前2组后refs断言失败：在创建PR之前就冻结refs，漏算自己的内部pull ref，并非产品修改Git。改为先等待自己的PR head ref就绪，再冻结完整refs；不把产品写重试或忽略内部ref当修复。
- 第三原生`1794645037592`3组与最终`1794645329036`3组通过；新OAuth初次`1794645138645`6组、最终`1794645317209`6组通过。初次OAuth早于独立派发对象回归的修复，不当最终同字节证明。
- 全部本批失败/通过日志及raw JSON逐原字节复制，无改写历史证据；本批未出现认证头泄露需脱敏的日志。模式扫描不是普遍保密证明。

## 修复与兼容边界

仅lifecycle路径使用openMilestoneContext包装既有MetadataContext：实际固定identity及独立刷新actor/token/精确支持grant绑定，Issue单元当前true，原生快照和PATCH确认严格UTF8 bytes；DELETE204空字节。共享helper、基础metadata/state-only、既有输出/日期/删除确认/成功审计均不改。不加开关/依赖/表/scope/UI，沿用旧lifecycle与base milestones默认关闭。

写后失权、关闭单元、坏回包/回读/审计等仍503 MILESTONE_WRITE_UNCERTAIN，可能已编辑/删除；不重试、重建、回滚或恢复绑定。新真实OAuth只实际编辑，不执行删除；既有兼容脚本中的删除仅针对其新虚构fixture，回归原有已批准的绑定解除契约。不能把局部guard修复写成全metadata、全通道撤权或草稿完成。

## 最终验证

- **新5＋旧81＝86/86专项**：milestone lifecycle/旧metadata/普通内容/Fork内容；**1320/1320服务**，零失败/跳过/取消；三次类型检查与Vite构建通过。627源码文件逐SHA保持`0d28ac5`；后续仅文档/证据。
- 新真实原四scope、双独立browser context OAuth6组：非owner writer编辑/清空日期且绑定计数保持，closed编辑/旧state-only契约；真实关闭Issue单元导致读/edit/delete派发前422；native200后真实单元关闭和writer降级分别未知503且编辑保留，无重试/回滚；实际撤权404、HEAD/body/query/CSRF/logout及另一actor可用。无mock upstream bytes、无业务行种入、无新UI验收。
- 新OAuth产品6次PATCH200（5次仅title/description/due_on、1次旧state）：lifecycle3完成/2未知，另旧state成功1次。既有4条成功审计（edited3/state1），未知未补记成功；未改审计协议或假称存在started/uncertain审计事件。全部Git refs/源Issue正文与里程碑绑定保持，独立fixture准备与权限/单元变更不计产品写。
- 旧内容/里程碑真实OAuth`1794645405937`7组通过（含既有日期/删除和原有desktop/mobile阅读截图），旧直接Fork内容OAuth`1794645415723`6组通过；工作台4/4通过。未重跑完整browser/campus，不把旧阅读截图作为新UI签收。
- 浏览器前构建已结束，保存本轮JSON后恢复**1834份历史证据**逐SHA相同；归档包含失败/成功原始材料、源码/历史manifest、cleanup及SHA256SUMS，Git -text和index原字节核验。本批隔离进程及4580/4581/4480/4481/4288端口关闭，未停止旧服务。

## 尚未完成

所有当前校验仍有观察间隙，无CAS/事务/持久幂等、整体deadline/全局并发速率或生产容量签收；lifecycle只修当前guard，不保证其它API或原生通道同时撤权。独立草稿/ready、safe-review隔离、完整线程/多行suggestion/冲突与其它F域/B全量继续；A/C非作者、新UI、生产待签，不能用NO_GO或默认关闭后端替代最终目标。
