# 独立 Discussions schema3标签/分配/组合筛选验收（2026-11-16）

作者本地证据，不替代A/C非作者、UI/运维/生产签收。[契约](../backend-discussions-tags.md) / [计划](../plans/2026-11-16-discussions-tags.md) / [原始归档](discussions-tags-20261116/README.md)。基线73f571f，计划1e7a8e2，冻结源码`c6d7caaa074f5d9fe4742f405b47a8ab127eb9af`。88→89 **一个限定业务闭环**，非89完整包/完整F13/全B；学校SSO排除，长期目标active。

## 已实现的实际范围

- 独立默认false tags flag依赖基础＋governance，不依赖organization/search/restore；同讨论库schema3新增`discussion_tags`及`discussion_topic_tags`两表和复合FK，不借用Issue标签。没有新scope/依赖/UI/产品原生写。
- admin创建/改名改色/归档恢复，标签name trim后≤50 UTF16/200UTF8、toLowerCase唯一含归档、精确小写hex6；100标签含归档。作者/admin帖子整集合0..10唯一UUID替换，归档标签可留旧绑定或移除，不能新绑。所有ID/权限/容量先完整验证，未知跨scope整拒，不返回部分集合。
- 同SQL事务＋共享revision CAS；标签操作不改正文/title/contentVersion/history、作者/创建时间/category、回复树/采纳/治理。相同元数据/状态/绑定集合422不增长；隐藏topic404，锁闭或分类/repo归档拒分类，包括admin。公告作者当前read不足，非作者write不能代作者分类。
- 目录完整tags，topic目录/详情/search摘要完整tags（含归档），无使用量/隐藏主题计数；标签名是仓库read元数据，不冒充私有历史。多标签AND和其它筛选先缩小完整文本预算，命中/total/20分页/排序/32MiB门禁同可见集，不把标签名纳入正文q，也不搜history。
- 只有新二进制关tag flag后仍理解schema3、保留已有标签及旧读写，四POST和任何tags query503。关闭governance仍全部fail closed；关flag不是降schema/清数据/启旧二进制。

## 冻结后验证（同一源码）

| 验证 | 通过 |
| --- | --- |
| 新HTTP/store/auth专项 | 100/100 |
| 相关服务 | 826/826 |
| 全服务 | 2836/2836 |
| TypeScript / build | PASS / PASS |
| 工作台旧UI | 4/4 |
| 原生讨论授权探测 | 4组 |
| 新真实标签OAuth | 9组 |
| 旧恢复/搜索/组织/治理/基础 | 8 / 8 / 9 / 10 / 8组 |
| 旧batch-plan / Projects fields / Unicode Wiki | 9 / 9 / 7组 |
| 源码 / 旧证据原字节保全 | 793 / 3790份 |

十条native/OAuth链串行，过程中不重建dist，每链后fingerprint通过。根browser报告原字节恢复。SHA256SUMS、文本秘密模式扫描（不是普遍秘密证明）、Git索引原字节和文档链接核验随归档完成。没有以浏览器API验证替代新UI验收。

## 真实迁移和OAuth，不混用专项夹具

最终实例`.runtime/phase2-isolated-1794806356614`，completed=true。原四scope真实owner/member双会话，在原生Issue/PR单元关闭时，先真实HTTP创建schema2分类/topic/根和二层回复/采纳/编辑history/pin；停止全部本批门户app，关闭讨论连接，复制一致离线v2备份，实际拒绝缺少显式许可升级，再单进程真实启动显式schema3升级。v2六张业务表的全部旧行逐项相同，before/after SHA为`ccd0da3a3a60ee7a5e699cd05d9225ddbdea6184d9bdde9e4b31ce4833a7a982`；没有将迁移带来的变化伪造为正文新版本或space revision。origin仍同一原生来源、版本核对3；只有隔离测试库迁移，无真实库操作。

真实admin标签创建/更名/改色/归档/恢复，read作者绑定，归档留旧/拒新，同集合乱序422；标签操作前后旧正文/history/采纳树精确保留，历史恢复后标签仍在。20个额外topic与主topic合计21个标签A命中，真实HTTP分页20/1/页外空、完整去重total；A+B与文本/问答筛选AND仅主topic，正常admin隐藏后0而明确moderation1。当前锁闭/隐藏/分类或repo归档拒绝分配，真实成员write仍不能替别人分类；公告作者真实write→read后拒绝，admin可明确分类。

最后原生repo授权检查前由另一真实owner会话HTTP更名，已加载的搜索标签/total最终409/error-only丢弃。四次真实原生撤成员分别为作者分配提交前404无变化、提交后503未知且owner确认绑定已提交且history不变、标签search终读404不泄漏、实际晋升admin后标签改名提交后撤权503未知且owner独立确认精确已提交元数据；不重试/补偿。

原生产品API **1327次，全GET**；fixture提供者的原生成员/设置写、OAuth交换和网页HTTP不在此计数。原3Issue/1PR及全部refs逐项相同。最终SQL行数：{"spaces": 1, "categories": 3, "topics": 22, "replies": 2, "answers": 1, "history": 5, "tags": 3, "topic_tags": 23}。**82条**ID-only审计，其中标签/分类35条，只ID/revision/action及显式tagIds/archived等，无name/color/title/body/token/email。

schema3停止app→一致备份→新路径恢复，关tags后标签元数据与旧详情/history完整相同。无tags全文search明确验证真实total=1和精确tags，**没有optional fallback假通过**；四POST及tags query503。旧作者内容编辑→恢复恢复前版本，旧分类移动→移回均保持标签。重启恢复tags后完整新标签筛选/分配仍成功。手工备份不是managed-backup自动整合签收。

## 专项夹具、失败保留与安全边界

100专项另证：100标签含归档和10绑定含边界、name/hex/ID/query、跨space/不存在tag隔离；历史/采纳/治理完整不变；实际双SQLite WAL读快照更名与下一读一致、共享revision冲突；删除旧绑定/插入新绑定/revision语句失败整回滚、实际COMMIT ACK丢失不冒称未写；v1旧列原值保全（新增治理默认列）、v2旧行原值保全、拒绝隐式升级、旧连接遇3fail closed；迁移部分DDL失败回滚、已COMMIT ACK丢失保留3并须离线核对、v3关governance拒所有旧业务。

完整标签条件先于32MiB文本门禁由显式SQL容量fixture证明：11大topic加原主topic、每大topic100reply、单正文≤32KiB，未筛全文超限而标签缩小后成功。不是OAuth创建这些极限，也不证明生产容量/整体deadline。身份/token/grant/替换identity/原生admin或repo绑定，前后及native await后变化/审计失败均error-only，无已加载name/绑定/正文泄漏；目录/详情/search终读真实适配器撤权404，三种读取终检期间实际HTTP更名409。

原始2条缺路由404 RED保留。首次store运行两个功能检查已结束但Windows清理hook先于后注册SQLite关闭，出现2个EPERM；改为所有连接close后再移除新测试目录，原日志保留，两个旧失败fixture目录仍忽略保存在.runtime，不打包/不当业务数据。新旧讨论初次342中旧unknown-schema99断言失败：>=2误将未知版本先按history表shape报错，仍拒绝但错误分类不兼容；改仅识别已知2/3，不放宽旧断言，最终342/342。首次OAuth9仅pre-freeze探索，最终脚本强化无tags search精确断言后冻结。首冻结源码4c081d4的新标签OAuth前8组业务通过，但最后页面错误断言捕获CSS preload失败（构建内该CSS实际存在）；保留原日志/JSON/source manifest，未判成功。对测试门户重启生命周期修正：先关闭全部浏览器context并确认清空，每次login等networkidle，再停止app；错误断言不忽略/不削弱。以c6d7caa重新冻结，100/826/2836、类型构建/工作台及全部十条链从头重跑，不复用探索或首轮绿灯。最终4次停止均先收束浏览器context，报告errors为空。

本批13个隔离Gitea实例及4480/4580/4180监听均关闭，未强停任何实例/旧服务。仅本地提交，没有push/main/部署/启用、真实env/库迁移。

本地SQL事务不与原生授权/审计跨库原子；原生ABA/终检后窗口/同源重装同ID和创建时间限制保留。不支持旧二进制滚动混跑/在线降级。UI/managed-backup自动覆盖/ACL/负载/多进程/非作者/运维生产仍PENDING；订阅/可靠通知/举报/跨仓索引/高级组织、Wiki历史/安全更名和其它F域仍缺，不能宣称全B完成。
