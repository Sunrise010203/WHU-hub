# B 回执：受限Unicode Wiki生命周期写

日期2026-11-14，基线`4fb7619`，冻结源码`cf44638`，分支`codex/b-wiki-unicode-write-20261114`。范围见[契约](../backend-wiki-unicode-write.md)：受限Unicode新建、原标题保持正文编辑及历史保留式删除，非完整Wiki/F13；无新UI/DB/依赖/scope，不改真实配置/业务库/旧服务，仅本地提交不push/合main/部署。

## 原生发现与失败记录

- 首实例`1794635211095`成功完成普通writer多语NFC/combining mark/200UTF8字节创建、原日文空格标题保持编辑两组，Unicode当前页DELETE204后，直接Git历史核验使用字面`中文新页.md`失败；保留原fatal日志及completed:false的两组原始JSON，不当作全部通过。
- 同一已停止实例只读`git ls-tree`确认原生存储路径为percent-encoded逻辑name＋`.md`；将探测改为encodeURIComponent(name)后再新实例`1794635451614`4组通过。不是更改业务数据或产品Git读取旁路，不把旧失败删除。
- 冻结后全新原生4组另行通过，增加错误If-Match仍实际PATCH200并应用的证据。只读写403、普通write无需admin、重复title400、归档423、单元关闭拒绝及撤权404。其它原始页及普通Git refs不变；删除当前页后的历史字节直接Git证明保留。
- CLI初次集成的PowerShell内联Python引号触发ParserError、未执行/未改文件，改用apply_patch及here-string后继续；记录为工具编排错误，不声称产品失败。

## 先红、最小实现与专项

新14组初始12红、2既有控制通过（Home初始化/既有严格输入），`red.log`保留。最小实现独立新flag依赖旧write和Unicode read，旧POST/输出/事件复用、关闭旧ASCII保持，严格NFC名称/原标题映射及JSON bytes；不扩scope、任意路径或更名/历史正文能力。

第一次全部Wiki专项67＝新14＋旧53，62通过5失败。其中四组暴露既有raw404 adapter helper仍硬编码ASCII，Unicode create派发前500/删除派发后503；新增显式opt-in安全Unicode/bytes参数并从Wiki调用，不改默认行为/403隐藏规则。另一direct detached测试误改了固定/refresh都不引用的第三个对象，没有理由拒绝；修正为实际固定请求identity变化，不放松产品守卫。后续67全过；再补adapter固定路径及Unicode隐藏403不当absence两组，新16＋旧53＝69专项全过。所有首次失败保留，不把夹具错误当生产漏洞。

覆盖混合目录三种生命周期/UTF8 CRLF保真/其它页summary、单空格原标题保持、200字节/NFC/NFD/数字开头/标点/路径/控制字符/双编码、unsupported标题仍可删除、Home unavailable与最后一页、旧revision/碰撞/no-op、当前write/归档/单元/外部Wiki/撤权、CSRF/维护、坏UTF8/总数/100页限额、late变化及派发后权限/单元/退出/其它页/回读，服务helper固定/refresh token/grant/审计失败。detached身份只由服务边界夹具证明，不宣称真实OAuth对象分离攻击。

## 冻结回归及真实OAuth

607选定源文件SHA冻结后不变。69专项、全服务1248/1248（失败/取消/跳过0）、TypeScript/Vite构建、既有工作台4/4通过；两次类型日志空表示无诊断，未重跑全浏览器/课程或所有F域。

新首次真实四scope双context OAuth7组通过；源码冻结后又新建独立实例7组通过。普通非admin writer实际创建中文/combining mark页、编辑原日文空格title不更名及删除后Git历史保留，混合目录ASCII三步生命周期也通过；跨actor/旧revision与真实其它页内容变更、归档/单元关闭/降权/私库撤权/退出、另一actor可继续访问。所有原生写经真实API，无mock回复/业务行seed，fixture写与产品写隔离。

在产品实际native201/200/204成功后，分别由产品外fixture撤权：create/edit/delete三种各503且只一次写，真实新页/编辑正文/当前页删除分别保留，无重试/反向恢复/补偿。产品共11次原生写（4 POST/4 PATCH/3 DELETE），仅8条成功digest-only审计；3个未知实际写无成功审计，审计不是完整已应用账本。

旧ASCII Wiki生命周期真实OAuth8组（含已有移动阅读器）、Unicode只读6组（零产品写）、当前页历史4组（零Wiki写）另复验兼容；不是新Wiki UI/非作者/生产签收。各实际实例、JSON/harness及原移动截图均在归档清单，不把服务极限/坏字节/grant切换说成全部真实OAuth注入。

## 保全与范围

1519历史证据浏览器前备份，新浏览器输出另存，历史逐SHA恢复；源码、历史及Git index原始证据字节核验，归档`wiki-unicode-write-20261114/`含首次失败/发现/最终原生和新旧OAuth、全部日志、source/history manifests、cleanup、凭据模式扫描、SHA256SUMS。仅保存合成证据，不复制真实.env/app.ini/DB/凭据；PNG不文本解码，模式扫描不等于一般保密性保证。

创建50/编辑75/删除63固定资源GET＋一次写，另身份仓库核验；无整体deadline/全站并发速率/生产容量保证。无CAS/事务/持久幂等/ABA/原子撤权及副作用隔离，最终核验后的竞态仍在，删除不擦历史；需更强保证的环境不得开启。新开关保持false，A/C独立容量/非作者/生产签收PENDING，不代签。

**新增1个限定能力，累计53＋1＝54个后端能力/修复子项，非54完整包。** 完整Unicode/复杂标题、附件、更名NO_GO、历史正文/恢复NO_GO、Discussions/问答/分类/治理、其它F域、新UI/非作者/生产及全B仍缺，无冻结剩余总数/可信百分比。学校SSO排除。
