# R04.2：最后 owner 事务保护修复

承接[有效零 owner RED](2026-11-26-r04-governance-discovery.md)及[本批计划](../plans/2026-11-26-r04-last-owner-guard.md)。仅新增隔离原生候选，不替换原ec26962源码、binary、static或既有部署。门户产品源码未变；不是完整自退出产品交付或全部R04.2验收。

## 实现与精确身份

- 新clean原生commit `03f14c217378bb96b72a8d5189941a6729ff89c9`，父`ec26962358c0472fc31d22f5d5e5bbb82974d6e4`。
- 仅`services/org/team.go`及新增`services/org/team_member_guard_test.go`：在原成员移除事务内，对实际team行执行不改变值的UPDATE串行化，然后当前读取实际team、本人team_user、最多两条真实owner行。少于两位时返回原有last-owner错误；不再用调用方旧NumMembers判断最后owner，普通team计数也取当前行再递减。
- MySQL/PostgreSQL读取沿用仓库已有ForUpdate/current-read方式；**实际运行验证仅SQLite，不签其它driver**。未加schema、依赖、接口、scope、全局锁或自动重试。不扩大为与所有加入/删除/权限修改全局原子；保留原权限重算、订阅/指派/组织成员清理与审计流程。
- `0048-native-last-owner-guard.patch`；从base `6b5abfce8e722329ceb1411e39f06158e8a95efd`顺序对全48补丁用全新Git index执行cached apply，精确tree `78932f454c5f60aaf26e97d177f4d81b2d36fd73`。
- 新独立Windows binary `gitea-r04-org-owner.exe`，114625536 bytes，SHA256 `99802ffc4f609cde3e8493857c2aaab437a57fdc6b4f012a7586c2fabd1541d5`；`go version -m`独立核对revision及`vcs.modified=false`。go1.27.4、CGO_ENABLED=0、sqlite/sqlite_unlock_notify、trimpath；`--version`为28.2.0+dev-r04-org-owner。不借用47补丁旧binary的R04.1完整签收。

## 测试：保留RED，不以绿灯抹失败

| 门禁 | 实际结果 |
| --- | --- |
| 新测试、修复前完整services/org | exit1；陈旧双owner预读真实删除至0、夸大持久counter导致最后owner被删、普通团队陈旧预读counter错误，三条有效业务失败 |
| 修复后完整5个组织相关包 | exit0，81顶层/149通过事件，0 fail/skip |
| 新受保护TEMP下完整18个原生相关包 | exit0，272顶层/612通过事件，0 fail/skip；未跳过asymkey，未更改全局ACL或产品 |
| 最后make fmt / scoped Linux services/org lint / clean build | 全部exit0；lint 0 issues |
| 标准npm test | 4474通过，0 fail/cancel/skip/todo |
| 显式本地tsc / 标准npm build | exit0；正常构建时间警告保留 |
| 完整portal/security/management-writes三个相关浏览器文件 | 26通过；不冒称全浏览器通过 |

18包涵盖models/db、asymkey、auth、organization、perm/access，services/auth、auth/source/oauth2、user、org，API user/org，Web user/setting及security、auth、org，modules/session，modelmigration/v29及modelmigration。Windows临时SQLite占用清理告警仍保留，不当断言失败，也不签默认TEMP环境或生产ACL。

## 实际新binary：原生Web/Git与并发

ignored `.runtime/r04-last-owner-guard-20261126`，独立DB370/db-provider、端口4980、三个非管理员账号，复用只读核验过的1718冻结static文件。`verify-web-receipt.json` exit0，12检查点：

1. 普通本人密码/remember登录及本人Web显式scope夹具PAT；普通团队/组织REST自退出仍403，成员全状态不改，没有提升成员或owner后台代办。
2. 实际Git HTTP先push；退出write团队后push拒绝/refs保持，重叠read团队读取与另一成员保留；组织退出后本人所有团队/组织资格消失，原私仓API404、Git读取拒绝，另一账号个人仓库独立授权保持。
3. 跨Origin403、隐藏团队非成员404不改；组织leave即使传其它uid仍绑定实际本人；最后普通团队退出也移除组织资格；单owner顺序退出保留完整状态，额外owner可以退出。
4. 两个全新双owner组织，分别同时派发实际Web团队退出与组织退出，**无handler/driver钩子**；各保留且仅保留1位owner、1条组织资格、team counter=1，独立sole-owner控制不变。
5. 实际native停止并重新启动；所有最终成员/仓库/相关审计行完全一致，拒绝和独立权限保持。

确定性服务交错与实际未插桩并发互补；不以少数HTTP碰撞证明任意并发调度、所有DB或故障/未知提交。原生Web某些拒绝返回200，因此始终以真实成员/授权/refs而非HTTP200判定成功。验证器`summary.json`沿用旧字段`noProductChanges:true`，**仅门户产品未变的语境成立，不能解读为本批原生实现未改**；本页、build identity及公开0048补丁是候选身份权威。

## 保留的工具/验证器失败

- 新native worktree初次Windows长路径checkout失败exit128；新目录由Git回滚移除。随后只用该命令的`-c core.longpaths=true`重建成功，未改全局/仓库配置，原canonical untouched。
- 初次lint因测试已知int误用EqualValues失败；保留原测试与日志，仅更正断言类型后fmt/lint通过，未禁用规则或放宽断言。
- 初次全服务包装器错用不存在的Node路径，模块找不到exit1；不是业务测试RED。保留回执，正确标准npm test最后4474通过。
- 相邻OAuth初次误将owner/name放入门户numeric repo ID，原产品正确400；保留已建app/org/team/repo，只读定位后继续，不重放成功配置。
- 后续生成器把worker phase加了两次，token observer文件查找ENOENT；还未派发退出。另一次误发GET leave获405、权限仍200；保留响应，未改产品路由/权限，后续首次正确POST，不把405称业务退出失败或已提交未知。

## 新候选相邻真实OAuth与只读收口

同一新48候选、同一新DB，普通账号本人Web创建OAuth app，两个未修改产品逻辑的独立门户4981/4982、原四scope `write:user write:repository write:issue read:organization`、真实PKCE/consent/code exchange/currentUser。工具失败后的新登录是包装器已停止后创建的新身份，不拿失效节点cookie恢复登录；未重建app或重放成功业务配置。

`adjacent-post-summary.json`的5个实际业务断言组均先执行完成：

- 双门户普通owner/member完整登录、账户profile和session清单正常；无新scope、模拟OAuth或管理员身份。
- 在已存在的新readers团队授权下，原OAuth token/门户cookie真实读取组织私仓，Git HTTP读取成功，另一账号个人仓库独立授予可读。
- 普通本人首次正确POST原生退出后，**同一OAuth token/门户cookie**对原组织仓库404、Git读取拒绝，独立仓库/当前账户/两个owner会话仍有效；不是门户自退出功能交付。
- 其它账号试撤销owner会话为私有404；同owner从A撤销B后，仅B401，actor/member保持，成功审计仅1条。
- 实际原生重启后，退出/组织私仓拒绝、独立授权、原owner读取和门户会话撤销均保持。

最终脚本在finally重复写已停止的初始wrapper回执发生EEXIST，因此`verify-adjacent-post-receipt.json` **仍为exit1，不宣传整个脚本exit0**。所有5业务断言及summary已在此前完成。未覆盖或删去失败；独立`verify-adjacent-closure-receipt.json` **exit0**只读核对：3个wrapper都exit0、2个native子生命周期实际SIGTERM、两个portal子进程exit0、4980–4982均无监听；DB中本人组织/团队资格0、readers counter0、仍有一位owner，门户目标revoked且恰好1成功审计、actor/独立账号未撤销。该只读收口没有成功业务重放，不把清理错误混同业务失败或原生优雅exit0。

公开[SHA索引](r04-last-owner-guard-20261126-artifacts.csv)新增207制品，合计**38索引4153制品**，保全37旧索引3946制品/1097门户产品源、旧canonical及1718 static。最终直接冻结进程exit0，未使用会在索引后追加日志的包装器；151个实际捕获私有值公开材料/暂存文档零命中，4份含敏感原始日志移至ignored private并对公开副本去敏。7个自建native生命周期实际SIGTERM、8个portal生命周期exit0，4980–4982/5497无监听；不影响其它实例。DB/INI/密码/PAT/OAuth材料、未去敏日志和binary不入Git。R04.1的ec26962/47完整本地B结论作为历史保留，本批18包/4474/类型/build/26相关浏览器和相邻链是48候选的新证据，不能借旧结论代签每条账户仪式或A12。

完整普通成员门户接入、命名角色/继承、全部团队冲突、仓库外转和A/C签收仍待；全B保持**13 VERIFIED / 2 IN_PROGRESS / 30 TODO**、goal active，未push/main合并/替换既有实例或启生产。
