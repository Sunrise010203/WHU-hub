# B 增量回执：跨仓 PR 关键词只读搜索

## 本批范围与源码

本批于2026-11-12启动，2026-11-13完成中断恢复及最终回归核对；文件名保留启动批次日期。

基线main `214d8aa89426ed8afbb67164838f527a9dd06097`（含A最新UI/help更新），分支`codex/b-pull-search-20261112`，冻结受测源`deb478a4e7a59fe50a2319695b1c6a6be828b7b3`。按用户继续开发指令交付[跨仓PR关键词只读后端](../backend-pull-search.md)，未回退A源码。独立`WEB_PULL_SEARCH_ENABLED=false`，原精确四scope，不开启Issue搜索/产品写，无新UI/索引资源/DB。学校SSO排除，本批本地提交，未再次push/合main/部署；前次PR #9的main发布不等于本批已发布。

固定type=pulls、20条原生窗口及最小仓库/PR alias摘要。全局Issue alias ID与仓库number不同于PR数据库ID；merged区分未合并关闭。三窗口夹双当前alias/仓库读取和最终所有仓库/PR单元/actor/token/grant/会话复核，拒绝变化或部分私有成功。归档允许读，不误依赖Issue单元；没有源仓分支、正文/作者/邮箱/URL/total泄漏，也不提供Diff/审核授权。

**新增1个限定PR搜索能力，累计36＋1＝37个后端能力/修复子项，不是37个完整工作包。** F12代码/评论搜索、定义引用/Blame真实隔离、新UI/非作者/生产仍缺，F12/全B未完成。Wiki历史正文门禁仅NO_GO、加零项，见下节。

## 验证

| 检查 | 本次结果 |
|---|---|
| 新PR专项及旧Issue兼容 | 12＋10＝22/22；新12先红，缺路由/函数时0通过，首次实现后全绿 |
| 全服务 | 964/964，失败/取消/跳过0；基线952＋新增12 |
| TypeScript / Vite | PASS；验证器隐式any失败修复后通过，未放宽产品断言 |
| 新实例原生门禁 | 4组，冻结后实例`phase2-isolated-1794490267219` |
| 真实四scope双context OAuth | 4组，冻结后实例`phase2-isolated-1794490486308`，无mock/业务库种行 |
| 主浏览器 / 随后课程Pages | 252通过/12失败、随后6通过/1失败，均无跳过；不是全绿，干净main对照结果见下文 |
| A trial辅助 | 4项中2通过、2跳过、0失败；未提供可选prepared function stage及trial portal source，不冒称全4验收 |
| 新搜索UI / 非作者 / 生产 | 未实施 / PENDING / 未签收 |

原生及门户真实两可读私库21 open PR的20/1/0分页，隐藏库和同词普通Issue排除；owner另有隐藏命中。closed两条分别merged true/false，all23。真实PR DB ID与Issue alias ID不同。门户两个独立OAuth context精确`write:user write:repository write:issue read:organization`；普通Issue API仍只返回普通Issue且无pulls/merged字段。

归档、关闭Issue单元允许PR；关闭PR单元后原生搜索仍含残留命中，当前alias404，门户拒绝422。恢复后实际撤销alpha成员，member只剩beta10条且alpha仓库404，owner仍可读取；退出401、HEAD空、query/GET/HEAD正文严格拒绝、私有no-store。Git refs一致，页面运行错误0，实际产品security_audit表0行。原生夹具的创建/关闭/合并是隔离准备，不是门户产品写入或新写能力验收。

浏览器回归覆盖既有demo/mock页面，不是PR搜索UI验收，未重跑所有历史能力的原生/OAuth门禁，不用本批8组代替全产品真实联调。

上轮主浏览器被中断，日志至第187项、已有7项失败，没有完整报告，不计通过。保留中断日志/现场后重跑全部264项，得到252通过/12失败（0跳过/flaky）。随后独立课程/Pages7项为6通过/1失败：移动端login helper期待可见“退出登录”但未找到；真实课程/挑战/Pages发布更新回退撤下等其它6项通过。没有把7项整体写成通过。

干净main导出未含本批后端，UI源码/测试/浏览器harness/依赖定义与候选一致，构建入口JS/CSS亦逐字节相同。先单独复查12个失败，11失败/1通过：项目卡片首项定位单独通过，不能据此宣称12项全已复现；为排查顺序/共享状态影响，再按同顺序执行main完整264项。最终干净main全套同样252通过/12失败（0跳过/flaky），12个失败的文件/行号/标题完全一致；项目卡片失败也在完整顺序下复现，表明该检查受顺序/共享状态影响，不能只依据单独复查报绿。详见baseline-full-comparison.json；这不证明既有UI问题已修复或完成生产验收。干净main课程全7项也为6通过/1失败，同一移动端login helper失败。全程不改A源码或删除/放宽断言。

## Wiki 历史正文门禁及失败记录

[Wiki固定历史正文原生REST路线NO_GO](../backend-wiki-revision.md)。独立实例`phase2-isolated-1794487854513`两版Home内容不同，old ref和全零不存在ref均200返回当前SHA/正文；schema无ref。撤权404、仓库Git refs保留。没有产品历史正文/恢复路由或开关、不计完成；该结论不否定所有替代Git/UI方案。

首轮PR原生运行`phase2-isolated-1794488095614`被工具/上下文中断，`native-1.log`仅有启动，无完成报告，不计成功也不当产品失败。第二轮发现门禁`phase2-isolated-1794489652858`4组成功；冻结后在新实例重跑才作最终原生验收。新12测试先红，首次实现22绿；随后类型检查发现门禁脚本9处隐式any，仅加lambda类型，后续类型通过。真实OAuth首次4组即通过，不捏造未发生的产品修复。

## 证据与交接

原始目录[pull-search-20261112](pull-search-20261112/)保留红/绿、失败类型、原生早期/最终、真实OAuth、构建/服务/辅助/浏览器/课程日志及JSON、SHA256SUMS和522份含ops受测源码指纹。仅归档虚构夹具报告，不发布app.ini、SQLite数据库、token或真实.env。

原始目录有44份内容文件及SHA256SUMS。789份历史证据在每次候选浏览器/课程后恢复并逐份SHA一致；两份E盘他人文档SHA/mtime未变，522份受测源码字节保持。4180/4191/4192/4480/4482/4580/4606/4498/8092测试端口均无监听，不停止其它服务。原始文件通过目录专用-text属性保留换行，磁盘/index/HEAD逐份核对。

首次环境核对发现E盘外部共享安装的static由上一批10.1.7变为10.1.10，包文件mtime为2026-11-13 08:21:55，保留cleanup-1.json失败结果，不回滚或冒称全部依赖未变。本任务没有执行安装或修改该外部安装；本工作区始终使用独立junction/current static10.1.10。最终cleanup.json分别记录当前junction/版本一致和外部版本变化，未将外部变化隐藏为true。

顺序观察仍非原子，hasMore仅本页20条推断，不保证下一页非空、跨页稳定或完整索引/精确计数。最多3次搜索/40次alias及多次当前身份仓库复核，无整体deadline、取消、全局并发/速率或生产容量保证。C独立预算，A接新UI/清私有缓存；详见[集中待签收](../backend-ac-handoff.md)。默认关闭，不代签，不自动向其它聊天派任务，不把其余B工作转成只等A/C。
