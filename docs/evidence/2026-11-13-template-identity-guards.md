# B 修复回执：模板固定/刷新身份一致性

源修改及冻结验证于2026-11-13完成，暂停后于2026-11-14恢复核验、工作台回归及归档。
基线`c831663`，源码`239585b`，分支`codex/b-template-identity-guards-20261113`。

## 问题与最小修复

MetadataContext持有固定原生请求identity，refresh接口允许返回独立新identity对象。
旧issueTemplates初始仅full proof模式核对固定identity，此后仅核对刷新identity；当固定
请求身份的actor/token/精确supported grant变化而刷新对象未变时，可能继续原生读取或
返回私有摘要/proof。当前HTTP会话通常使用同一identity引用，**此处是服务helper边界
夹具复现，不是已实证生产漏洞利用或真实OAuth中的对象分离攻击**。

两处最小守卫补齐初始及每次access同时校验两者，复用原排序scope actor摘要。401仍为
有效身份/凭据/精确grant变化，unsupported grant仍403；同集合排序、稳定独立新对象
正常通过。旧HTTP/投影/字段/规则/创建/审计/开关与预算不变，未改全局MetadataContext。
表单/Markdown共享读取调用者一并覆盖，提交派发后未知503的旧边界仍在。

## 失败先行及复验

- 新12测试：初始11行为红、1稳定对照通过，原始red.log保留。覆盖legacy初始token/grant
  不一致零派发、两轮中固定token变化、最后actor/grant/unsupported变化不调用proof、
  forms/Markdown拒绝私有结构及同grant排序稳定revision。
- 第一次专项73通过；类型检查暴露测试对readonly scope数组reverse的2条TS2339，保留
  types-1.log，改为复制数组后reverse，未改生产逻辑。types-2为空表示无诊断。
- 冻结专项73/73＝新12＋旧模板/表单/Markdown61；全服务1215/1215，失败/取消/跳过0。
  冻结TypeScript/Vite构建通过，599份选定源文件SHA仍一致。
- 新隔离原生Markdown应用4组，`phase2-isolated-1794570148258`；包含原生元数据/CRLF
  frontmatter现有限制，不因守卫修复声称已补完整CRLF支持。
- 四条全新真实四scope双context OAuth：旧模板read4组`1794570179440`、forms5组
  `1794570218301`、表单submit5组`1794570249063`、Markdown应用6组`1794570282356`。
  实际文件变更/单元/归档/成员撤权/退出/另一actor继续读取，模板/表单只读零产品写；
  表单submit3创建2成功审计、Markdown4创建3成功审计，真实201后fixture撤权仍503且
  已应用Issue保留、无重试/认领/删除补偿，审计不是完整已应用账本。
- 既有工作台4/4，模板旧移动工作台截图随OAuth归档；非新UI/全浏览器/课程/生产验收。
  身份对象分离/凭据精确切换由服务夹具证明，不声称在所有真实OAuth阶段注入。

## 保全与状态

1435份历史证据在前一日浏览器前已备份。恢复时旧process handle已不存在且测试端口无
监听，核对实际完成日志/JSON后继续剩余步骤，没有因失去观察而重复创建原生实例。
新浏览器输出另存、历史逐SHA恢复。完整日志（含11红及类型失败）、五次原生/OAuth
JSON/harness、实际移动截图、source/history清单、cleanup、凭据模式扫描/SHA256SUMS
归档于`template-identity-guards-20261113/`，工作区及Git index原始字节核验。
不复制真实.env/app.ini/DB/凭据，PNG不文本解码；模式扫描不是一般保密性保证。

既有守卫修复不新增业务能力或scope、不重复加数，累计仍52个限定能力/修复子项，
非完整包或全B完成。原子撤权/ABA/整体deadline/并发容量、持久幂等、完整规则/模板
元数据/管理、CRLF frontmatter及高级Issue、其余F域、新UI/非作者/生产均仍有缺口。
学校SSO排除；仅本地提交，不push/合main/部署或代签A/C。
