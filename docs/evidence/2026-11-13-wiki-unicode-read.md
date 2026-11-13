# B 增量回执：受限Unicode Wiki名称只读

## 范围

基线`29bb3b7`，分支`codex/b-wiki-unicode-read-20261113`，冻结源码`640001b`。
[契约](../backend-wiki-unicode-read.md)独立默认关闭依赖Wiki read，history另需旧开关，
原四scope/read成员/归档可读，不启用写。沿旧GET/HEAD形状，返回逻辑Unicode名称，
原生canonical percent-encoded sub_url严格解码一次并精确编码回环，客户端路径编码一次。
有效NFC首字母/数字、后续字母/数字/组合标记及ASCII点下划线短横线，200 UTF8字节；
新模式目录/页面/历史JSON bytes严格UTF8，正文仍32768字节/CRLF保真，完整有界双轮及
末次授权；不支持目录名整单422，history仅所选页。无新UI/DB/依赖，学校SSO排除，
不碰A/C页面、真实.env、业务库或既有服务。

全部POST仍旧ASCII策略，Unicode write开启400/关闭503；混合目录也可能让旧ASCII写422，
不绕过旧全目录检查。`historyRetainedOnDelete:true`兼容字段不是Unicode删除权限。

## 最终复验

| 检查 | 结果 |
|---|---|
| 新Unicode读取专项 | 18/18，失败/取消/跳过0 |
| 全Wiki/历史专项 | 51/51（新18＋旧Wiki22/历史11） |
| 冻结后全服务 | 1203/1203（原1185＋新18），失败/取消/跳过0 |
| 冻结后TypeScript / Vite | PASS |
| 冻结后全新原生门禁 | 4组，`phase2-isolated-1794569118550` |
| 冻结后四scope双context真实OAuth | 6组，`phase2-isolated-1794569156226` |
| 冻结后旧Wiki生命周期真实OAuth | 8组，`1794569250762`，10成功写审计及既有移动阅读器截图 |
| 冻结后旧历史真实OAuth | 4组，`1794569412824`，产品Wiki零写及既有移动阅读器截图 |
| 既有工作台浏览器 | 4/4，demo兼容，不是新Unicode Wiki UI验收 |
| 全浏览器 / 课程Pages | 本批未重跑，不借用历史全量结果 |
| 新UI / 非作者 / 生产 | 未实施 / PENDING / 未启用 |

## 原生发现及失败先行

首次隔离实例`1794568273128`将原生已escaped的sub_url再次编码，Home200但中文页404，
探测失败，日志和实际未完成原生JSON保留。修正探测为显式decode一次、canonical回环和
encode一次，不改变原生返回或假造Unicode页。第二实例`1794568363250`4组通过；
Home、中文、日文含空格、NFC Café及希腊名共5页，原生标题空格变短横线后再百分号编码，
每页历史1。显式fixture编辑中文页→历史2且旧SHA保留；归档读200、单元关闭404、
实际成员撤权404，Home完整对象及普通Git refs保持。冻结后另全新实例再次4组通过。

首次17组2通过/15失败；其中“不支持原生名”和旧availability两组在没有新能力时也能
通过，不能当作充分失败先行。强化先证明Unicode成功，再断言拒绝/availability；
另补旧ASCII创建前后精确supported grant切换组，第二次18组**全部行为红**，再实施。
选中页正文变化夹具同步修改SHA并预期409；初版只有body变/预期200从未到达成功路径，
不据其宣称新能力正确。两次原始红日志均保留。

首专项51/51与类型通过。审查把坏UTF8注入从key改到title/message**值内部**，防止
缺字段校验冒充严格字节校验；第二专项及冻结复验均51/51。两次类型日志为空表示无诊断，
冻结构建包含tsc。覆盖NFC/200字节/Unicode类别、NFD/emoji/控制/保留前缀/穿越/双编码/
canonical别名拒绝、完整分页/真实EOF/100与101/计数/SHA顺序/末次变更、原生坏字节/
base64/HTTP、归档/单元/外部/撤权/退出/身份/token/grant、query/GET正文/HEAD及不启写。

## 精确grant守卫修复与兼容

审查发现原Wiki actor摘要绑定actor/token但遗漏**精确受支持scope集合**；两组独立
旧ASCII红测试证明支持的四scope切换到另一个支持的五scope原来仍可读/继续写。
最小修复初始及刷新digest，纳入排序后scope（集合顺序不重要）。适用于全部Wiki，
不以Unicode开关为条件；所有旧revision更新后须重新读取。新Unicode各路径也验证
末次actor/token/grant一致。

旧ASCII创建：派发前变化401且零原生写，派发后变化未知503且仅一个已应用合成前缀保留，
无重试/回滚。不是原子撤权/事务/ABA保护，不另加完成计数。旧Wiki生命周期另真实OAuth
8组及历史4组复验原HTTP/正文/历史/独立读写开关/10审计/撤权/退出和已有移动阅读器，
不是只靠类型编译宣称兼容。

## 真实OAuth

首次`1794568789990`6组通过，冻结后另全新四scope双context6组复验。真实read成员
write=false，混合逻辑名目录/每页正文/历史、最小投影、跨actor revision不同；显式产品外
Unicode fixture编辑使正文revision/历史2变化，Home及普通refs保持。query/双编码拒绝、
HEAD空且private、POST仍写关闭503，归档可读/实际单元关闭和外部Wiki422。

真实时序阶段由产品fetch wrapper观察真实native页面200后，经产品外fixture API实际撤权；
门户末次授权404，丢弃私有正文而非继续返回。恢复read只为后续只读核验。另实际撤权/
退出让相应接口404/401，另一actor继续授权读取。产品`nativeApiWritesByProduct:[]`、
pageerror为空，未mock原生响应或直接种业务行；fixture创建/编辑/配置不混作产品写。

原生/真OAuth仅5页、历史到2；坏UTF8、100/101、token/精确grant时序及其它末次变化由
服务夹具验证，不声称全在真实OAuth注入，也不是生产并发/容量或全站浏览器验收。

## 证据保全、风险及剩余

598份选定源码冻结未变；1392份历史证据在浏览器前备份，新输出另存后逐SHA恢复。
全部初始失败/强化红/专项/类型/全服务/构建/浏览器日志，原生初始失败/成功发现/冻结JSON、
首轮/冻结OAuth、两个旧兼容JSON/harness及实际移动截图、源码/历史清单、cleanup、
凭据模式扫描与SHA256SUMS归档于`wiki-unicode-read-20261113/`。PNG不误当文本扫描，
原始字节均纳入SHA；不复制真实.env/app.ini/DB/凭据，模式扫描不是一般保密性保证。

目录/正文/历史最多12/25/14固定Wiki资源GET，另有多次身份/仓库检查，HEAD同成本；
无整体deadline/取消/全站并发速率/容量承诺。非原子观察、ABA及末次核验后变化仍在；
JS toLowerCase并非完整Unicode casefold，无NFKC/同形字保护或NFD自动归一化。非作者/
独立预算/生产PENDING，默认关闭。

新增1个限定能力，累计51＋1＝52后端能力/修复子项，不是52完整包；grant修复不叠加。
Unicode写/完整名称、附件、更名及历史正文/恢复NO_GO、Discussions/问答/分类/治理、
新UI/非作者/容量/生产、F13/全B仍缺，无冻结剩余总数/百分比。仅本地提交，不push/
合main/部署；PR #14是此前44项发布，不是本批发布证明。
