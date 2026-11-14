# 受限 Unicode Wiki 生命周期写入

F13增量，沿[基础生命周期](backend-wiki.md)、[Unicode只读](backend-wiki-unicode-read.md)及[当前页历史](backend-wiki-history.md)。提供受限Unicode页名的创建、正文编辑及历史保留式删除，**不是更名、机密擦除、历史正文恢复或完整Unicode支持**。不增加UI/DB/依赖/OAuth scope，学校SSO排除。

## 配置与兼容

严格`WEB_WIKI_UNICODE_WRITE_ENABLED=false`，启用必须同时满足`WEB_WIKI_WRITE_ENABLED=true`及`WEB_WIKI_UNICODE_READ_ENABLED=true`，两者继续依赖`WEB_WIKI_ENABLED=true`。不隐式启用history或任何旧开关。原四scope、当前同actor/token/精确受支持grant及会话，内部Wiki明确开启、当前write/非归档；不要求admin。外部Wiki422且不访问外链，关闭单元422/未知502，read403、归档409、私库撤权404、退出401；全局CSRF/维护/no-store private保持。

没有新HTTP或返回字段，沿`/api/portal/v1/repos/:id/wiki/pages`：

| 方法及路径 | 输入及结果 |
|---|---|
| POST 前缀 | 清单revision作expectedRevision，name/body/confirm:true/nonAtomic:true，201现有WikiPageSnapshot |
| POST `/:name` | 当前页面revision作expectedRevision，仅body/confirm:true/nonAtomic:true，200现有WikiPageSnapshot；禁止title/name/rename |
| POST `/:name/delete` | 当前页面revision、confirm:true/nonAtomic:true/confirmHistoryRetained:true，200 `{name,deleted:true,historyRetained:true,nonAtomic:true}` |

canonical正整数仓库id、无query/额外字段、bodyLimit64KiB；body有效UTF8、非空≤32768字节及原控制字符约束，保留空白/CRLF。新开关关闭时POST仍旧ASCII策略；Unicode read单独开启不授予写。新开关开启后ASCII写也采用Unicode严格读取策略，因此能在支持的混合目录中执行，不再因目录存在可支持Unicode名而必然422；不支持名仍整单拒绝。读取响应及revision算法不变，不以新开关伪造事务或一次性票据。

## 名称和安全映射

- **创建**：逻辑NFC、有效UTF8、首字符Unicode字母，后续仅Unicode字母/组合标记/数字，最多**200 UTF8字节**。不接受空格、点/下划线/短横线、百分号、斜杠、控制符/双向控制/emoji、NFD或数字开头，不自动归一化/猜slug。新模式也允许符合该策略且≤200字节的较长ASCII名，不沿旧64字符上限。目录unavailable仍须`confirmUnavailable:true`且只能显式`Home`初始化；不是证明空库。
- **编辑**：选择只读目录返回的逻辑name；再次读取的**原标题**必须为Unicode首字母词组，后续字母/标记/数字、单ASCII空格分词（后续词首字母或数字），将空格换为`-`后精确等于该name。原标题原样传给原生，不允许客户端title更名。`日本語 ガイド → 日本語-ガイド`支持；复杂标点、多空格、名称/标题不一致422 `UNSUPPORTED_WIKI_EDIT_NAME`且零派发，即使仍可读取/删除。
- **删除**：沿Unicode只读名称策略，NFC字母/数字开头，后续字母/标记/数字及`._-`，≤200 UTF8字节；必须当前页快照及历史保留确认。不是创建/编辑名称的无限放宽，也不开放原生保留页。
- A只保存逻辑name、路径`encodeURIComponent(name)`一次，原生escaped sub_url严格解码一次并精确回环；拒绝双编码/非canonical编码，不把原生URL交给用户绕过门户。JS toLowerCase碰撞检查不是完整Unicode casefold/NFKC/同形字保护。

新模式的完整目录、页面和创建/PATCH结果JSON均bytes严格UTF8，不把坏字节替换后接受；固定authenticated absent GET新增opt-in Unicode安全名称/bytes，默认旧ASCII不变，只有实际404才证明候选不存在/当前页已删除，隐藏403不能作为absence。没有扩大为任意URL/raw404例外。删除204仍须空正文，且后续完整观察与授权成功才能返回成功。

## 多轮核验、写入与未知

复用旧完整有界两轮目录（≤100页、实际空窗口及总数一致）、当前页/目录一致性及最终身份/仓库/单元/精确grant核验。创建做两轮index及固定absence/末次授权；编辑/删除各两次当前页快照校验，拒旧revision/跨actor/同名碰撞/no-op；只有一次原生POST/PATCH/DELETE。写后固定读取及其它页**summary**不变量、最终授权和现有digest-only审计；不声称读取全部其它正文/历史。新建/PATCH精确`title,content_base64,message`，不更名或双写补偿。事件仍`wiki.created/wiki.edited/wiki.deleted`，detail为`SHA256(logicalName):commitSha:non-atomic`，不含明文名称/正文/邮箱/凭据。

派发前保留原错误；派发后任何失败统一503 `WIKI_WRITE_UNCERTAIN`，含原生非预期状态/坏UTF8/改名/内容不符/回读/其它页变化/当前权限/凭据/审计失败。创建/编辑/删除可能已经应用，不返回部分私有结果，**不自动重试/认领/反向恢复/补偿**。仍获授权时只读人工核对；成功审计不是完整已应用操作账本，未知实际写可能无成功审计。

不是CAS/事务/原子撤权/持久幂等，没有ABA或最后核验后的并发隔离。原生错误If-Match不阻止写，预检后仍可能覆盖并发内容/发生撤权；原生通知/活动/Hook等副作用不能撤回。新建同名原生400不构成跨通道无覆盖或exactly-once证明。需这些更强保证的环境不得开启。

删除只移除当前页；原生Wiki Git仍能取回旧内容。原生实际Git路径是**percent-encoded逻辑name＋`.md`**，不是字面Unicode文件名；隔离测试直接Git读取仅用于保留证明，**不是新增门户历史正文/恢复能力或生产Git旁路**。关开关也不撤销已写内容。

## 验证、预算与剩余

[回执](evidence/2026-11-14-wiki-unicode-write.md)保留首次历史Git路径误判的原生失败、初始14组12红/2既有控制通过、首次67专项62通过5失败及后续修正，不把测试缺陷宣称成产品漏洞。最终新16＋既有53＝69 Wiki专项、全服务1248及类型构建；冻结后原生4/真实四scope双context OAuth7、旧Wiki生命周期8/Unicode只读6/历史4兼容及既有工作台4通过。

原生多语名称/200字节/combining mark、spaced title不更名、Git历史保留、错误If-Match；真实OAuth普通write而非admin，Unicode和混合目录ASCII生命周期、真实内容变更/归档/关闭/降权/撤权/退出；实际native201/200/204后三种fixture撤权都503、单写且已应用状态保留，未重试/补偿。产品11写仅8成功digest-only审计。无新Wiki UI/全浏览器/课程/非作者/生产验收。

最大固定资源GET：创建50＋1 POST，编辑75＋1 PATCH，删除63＋1 DELETE；另多次当前身份/仓库核验，未增加原流程轮数。无整体deadline/取消/全站并发速率/生产容量保证，A安全Markdown禁原始HTML/自动远端加载，名称/标题按文本显示；退出/换身份/失败清私有状态，C独立预算/非作者/生产签收前关闭。

新增1个限定能力，累计54个后端能力/修复子项，不是54完整包。完整Unicode名称/复杂标题、附件、更名NO_GO、历史正文/恢复NO_GO、Discussions/问答/分类/治理、新UI/非作者/生产与F13/全B仍缺。仅本地提交，不push/合main/部署，不代签A/C。
