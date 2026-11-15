# Wiki Unicode Read Implementation Plan

**Goal:** 补原生Wiki目录、正文及已有有界历史的Unicode页名只读适配；验证后新增1限定能力51→52，不是完整Unicode/Wiki/F13/全B完成。

**Architecture:** 独立默认false WEB_WIKI_UNICODE_READ_ENABLED依赖WEB_WIKI_ENABLED，history仍需原WEB_WIKI_HISTORY_ENABLED，不启写/新scope。沿已有GET/HEAD HTTP与返回形状，flag只影响read路径：name为有效NFC、首字符Unicode字母/数字、后续字母/数字/组合标记/ASCII点下划线短横线，最多200 UTF8字节。原生sub_url实际是canonical percent-encoded文本，严格解码一次并要求encodeURIComponent精确回环，投影逻辑Unicode名；客户端仅逻辑名，固定路径再次编码一次，不接受原生escaped别名/双编码/斜杠/百分号/控制字符。未知清单名整单422，不返回部分结果；新read模式以bytes严格核验UTF8 JSON（目录保留真实404/403区分）。旧POST/create/edit/delete始终ASCII策略；混合Wiki的旧ASCII写也可能因完整旧目录含不支持名而422，不绕过。不新增Unicode写/更名/删除或历史正文。

**Tech Stack:** TypeScript/Fastify/node:test/Gitea28.2.0/Playwright。

用户要求直接开发无需重复方案审批。不委派；学校SSO排除，不改真实.env/业务库/A/C页面/共享依赖/既有服务，不加scope/外部资源/真实项目执行，只新虚构实例，本地提交不push/合main/部署。新只读扩展同时修复既有Wiki actor摘要未绑定精确supported grant的问题（先独立红测证明），新能力计1，守卫修复不另叠加计数。非原子、ABA/末次读后变化、Unicode同形字混淆和完整名称/保留页支持不保证。

1. 新原生门禁：中文/日文空格/NFC重音/希腊名、正文CRLF、单页提交历史、真实编辑/归档/单元/撤权、Home与普通refs保持。首次错误将原生已编码sub_url再编码导致404，保留失败JSON/日志；改为明确逻辑名的一次解码/编码并验证回环，不改原生返回假装通过。
2. 失败先行：新flag依赖/关闭/旧HTTP兼容，Unicodecodec/容量/边界、整单拒绝/碰撞/投影一致、分页/EOF/双轮变化/最后授权、原生返回及原字段安全，history独立开关，POST仍ASCII；旧Wiki精确grant中途变更先红。最小参数化read parser与两处actor key，不改已有写许可。
3. 真四scope双context OAuth：read成员真实混合目录/正文/历史、安全投影和跨actor revision；产品外真实Unicode编辑后版本/历史变化；归档/单元/外部/实际撤权/退出及产品原生API零写。flag开/写开仍拒绝UnicodePOST的服务回归；旧Wiki生命周期与history真实OAuth兼容另复验，不以mock代替。
4. 冻结源码，顺序全服务/类型构建/新原生/OAuth及旧Wiki兼容、既有工作台4项。浏览器前历史证据备份实际计数，新输出另存逐SHA恢复；契约/台账/当前矩阵/路线/AC/回执、所有失败/源指纹/凭据模式/SHA与index字节核对后本地提交。未重跑全浏览器/课程、不代签非作者/容量/生产。
