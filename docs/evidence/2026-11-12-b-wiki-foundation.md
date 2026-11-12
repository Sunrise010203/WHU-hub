# B 连续批次回执：原生 Wiki 基础生命周期

## 交付与累计口径

- 基线53898a5，分支 `codex/b-wiki-foundation-20261112`；06f6118计划，ca3d095实现、测试、原生/OAuth验证器及契约。实现提交后产品、测试和验证器源码冻结，最终回归使用该源码。
- 一个限定后端能力：原生 Wiki 完整有界清单/正文、创建/编辑/删除；五条API，无新Wiki UI、无第二套内容库、OAuth原四scope不变。读写分别默认关闭。
- **从整体规划起，累计27＋1＝28个已实现并验证的后端能力/修复子项**，不是28个完整工作包；不把五条接口拆成五项。全量台账23个归并工作包覆盖F01–F27，不能与28相加或算完成百分比。820→842服务测试也不是完成比例。
- [实施计划](../plans/2026-11-12-b-wiki-foundation.md)、[契约](../backend-wiki.md)。F13为IN_PROGRESS，不能称完整Wiki/独立Discussions或全B完成。学校统一登录排除；本批只有本地提交，没有推送合main、部署或打开真实开关。

## Batch 1：原生门禁与实际行为

最终全新Gitea28.2.0实例 `.runtime/phase2-isolated-1794463540593`，NATIVE_ONLY四组通过。仅虚构用户/私库，原生夹具token门禁不是产品OAuth验收：

1. 尚不可用的Wiki清单与Home读取均404；read成员写403，read:user/read:repository低scope写403。创建201、正文含UTF8；limit=1却返回两条，不能按请求limit/短页判断完整。
2. 原生编辑200、删除204/再次404、重复创建400；错误If-Match仍编辑成功，没有CAS。Home等其它页逐字段保持，主仓库refs前后相同。删除Guide后 `git show <old-sha>:Guide.md` 仍取得正文。
3. `Space Title`返回canonical `Space-Title`；`Guide-2_Test`实际返回 `Guide-2_Test.-`，原输入GET404、canonical GET200。转发原标题原生可编辑该示例，但门户不据单例猜通用codec。归档读200，三类写423；关闭Wiki单元读写404。
4. 全删后清单200、[]、x-total-count=0；外部Wiki配置200/has_wiki=true/external_wiki存在，但原生Wiki清单404；撤销私库成员后404。门户外部Wiki须独立拒绝，不能把其404伪装空/未初始化。

### Swagger与真实编辑不一致：保留失败

Swagger写“title省略则不变”，但真实PATCH省略title返回422 `[Title]: Required`。早期mock允许省略，21项专项及841服务通过，却没有覆盖这一原生约束；首轮真OAuth在第三组首次编辑返回门户503，未算验收成功。

- 首轮OAuth `.runtime/phase2-isolated-1794462979284` 的两组成功、第三组失败报告保留；只读Wiki Git历史追踪只有三个 `Portal Wiki create` 提交，未发生编辑提交。**这只描述该次失败，不代表所有503都没写入。**
- 将mock先改为缺title原生422，`wiki-title-red-2.log` 实际19/21通过、两项编辑失败，再修产品仅转发再次读回的原生原标题，且不能接受客户端rename。
- 新增复杂codec派发前拒绝、仍可读/删回归：原标题必须为ASCII字母开头的字母数字/单空格词组，替换空格后精确等于canonical name。其它名称422，而不是冒险重命名。最终22/22通过。
- `wiki-title-red.log`虽然文件名有red，但第一次本地补丁因默认Python解码失败未修改mock，实际21项全绿，**不当作红测证据**；说明另存verification-notes.json。先前名称探测/断言失败及全部日志均保留。

## Batch 2：最小后端与失败先行测试

读取需当前read，写入需非归档write、原生Wiki单元启用；普通非admin writer可用。禁用/外部/未知单元拒绝，无任意URL/上游路径/用户切换。每次验证当前身份及精确受支持grant；actor/凭据、仓库不可变ID/owner/可见性/单元及内容绑定revision，最终实时授权；撤权/途中退出丢弃结果。

- 清单最多100条目、六原生窗口，必须到空窗口并核对一致total/去重/排序，两次完整观察；不支持项整单失败，不截断。原生首窗口实际404只能unavailable，不称空/确定未初始化；403从不当作空或删除证明。
- 新建只接受ASCII字母开头字母数字名最多64字符；现有canonical名称读/删限定200字符，编辑额外安全映射限制。正文严格base64/UTF8、最多32KiB；只返回name/title/commitSha/body，不透传作者/邮箱/侧栏/URL。不解释或加载Markdown/外链，文本仍可含用户自填个人信息。
- POST显式confirm/nonAtomic/expectedRevision；unavailable创建Home另行确认，删除另行确认Git历史保留。双预检、单次固定派发、回读内容/版本和其它页summary、最后授权及摘要审计。旧revision/no-op409；派发后任何失败统一503 `WIKI_WRITE_UNCERTAIN`，可能已执行，不自动重试/补偿。
- **不是CAS**：预检到写入间有并发覆盖/撤权窗口；不承诺原子权限快照、恰好一次、无活动/通知副作用或可靠擦除历史。只有单次上游10秒超时及有界数据预算，无整请求deadline/全站并发预算。需要更强保证的环境不得启用。

新增22项服务测试（循环多情形不重复计数）；最初14项缺模块/路由全红，首版创建状态码及测试同步异常断言修正等日志保留。最终专项22/22、全服务842/842、TypeScript/Vite构建及最终类型检查通过。覆盖flags/strict字段/GET-HEAD/query/容量/CSRF/维护、read/write/归档/单元、完整清单与实际404/403、base64/UTF8/sha、跨请求身份/可见性、途中授权/logout/凭据、单派发未知、其它页不变量、精确grant及审计失败。

## Batch 3：真实 OAuth、旧页面与完整回归

最终新实例 `.runtime/phase2-isolated-1794463593981`，真实精确原四scope、两个独立context、真实静态门户，无page.route、上游mock或业务表种行，八组通过：

1. unavailable不是空清单；read不能初始化，owner缺明确确认拒绝，再显式创建Home。
2. reader最小字段读取；授予write后非admin writer创建Guide，owner创建独立Anchor。
3. writer编辑UTF8正文与 `Legacy Title → Legacy-Title` 不改名，其它页完整原生数据保持；复杂codec编辑422，原生内容/版本完全未变，夹具原生清理。
4. 旧内容/他人actor的revision、no-op、缺删除确认、CSRF及read编辑/删除拒绝。
5. 归档仍能读取、三种写均拒绝；禁用及外部Wiki的读取/三种写独立拒绝，不访问外站。
6. writer只删除Guide，Home/Anchor及主refs保持；Wiki Git旧提交仍可取回已删正文。
7. owner/writer删其余页到已证明可用的空清单，再创建Home，主refs保持。
8. 375px已有仓库阅读器真正显示README/私有正文，无横向溢出；撤权Wiki API404、刷新清私有内容；退出401，无pageerror。截图已查看，**不是Wiki新UI验收**。

最终持久审计只读检查10条：4创建、2编辑、4删除；repo/actor数字ID、页名摘要/commitSha/non-atomic，无明文页名/正文/邮箱/token。原生准备的legacy/复杂页及外部Wiki夹具不算门户成功写入。

### 最终回归与证据保全

- 842服务/构建及最终原生、真实OAuth通过后，冻结ca3d095源码完整运行206主浏览器（3.5分钟），再7课程/Pages（15.6秒），严格串行通过。主浏览器是既有demo/mock回归，不替代真实OAuth；本批未新增浏览器测试或Wiki页面。

- 348份历史证据先备份，本轮报告分别另存，然后原字节恢复。原两份他人文档SHA256及mtime、node_modules junction与原共享安装保持；当前隔离static10.1.10，原共享static10.1.7。测试监听4180/4480/4482/4605/4496均关闭，只做只读检查、不停止旧服务。
- `b-wiki-foundation-20261112/` 保存44份原始文件及SHA256SUMS、403份最终源码/测试/示例配置指纹；包含所有失败/成功日志、原生/OAuth发现报告、最终八组/审计/移动截图、浏览器完整报告、348历史清单/恢复及cleanup。原始证据字节由.gitattributes保护，磁盘/index/HEAD摘要逐份核对；源码指纹另核对受测工作区字节。没有真实.env/token/密码/DB/app.ini/安装目录。

## 仍然未完成

完整Wiki历史/附件/重命名/Unicode及特殊名称/新UI、真正独立Discussions/问答/分类/置顶/治理继续保留。安全审核隔离、实际Fork同步、Issue可靠依赖写/模板/子任务/批量、Projects、完整社交/搜索、可靠通知、CI/部署/Packages及全量台账其它B职责仍未完成；A/C非作者签收不由作者代替。仅本地增量，不能称已在main可用或已部署。
