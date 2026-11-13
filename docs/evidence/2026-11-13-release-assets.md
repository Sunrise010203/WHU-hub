# B 增量回执：Release 附件目录与受控下载

## 范围和受测源码

基线`d02ef7c693866b0b2f64773273c81abb3d8a7fb2`，分支`codex/b-release-assets-20261113`，冻结受测源`85f5f1c2e92761656a18100be486a031d0d9f51f`。按用户继续开发指令补[限定附件读取/下载](../backend-release-assets.md)：默认关闭、原四scope，真实Gitea唯一来源，无上传/附件管理、新UI/DB、权限扩展或生产启用。学校SSO排除，仅本地提交，未push/合main/部署；前次PR #9不当作本批发布。

独立`WEB_RELEASE_ASSETS_ENABLED=false`依赖Releases底座，底座原行为不变，不启manage/publish或新附件写入。目录最多100且完整，不分页/截断；文件最多1MiB，固定已核对UUID路径，忽略原生URL，强制opaque attachment/安全文件名/nosniff及SHA256。草稿须write，否则404；归档可读、Release单元必需。两轮目录快照、逐附件绑定及下载三快照夹双字节一致性，最后repo/actor/token/grant/会话守卫；不发私有部分或提前前缀。

**新增1个限定附件目录/下载能力，累计37＋1＝38个后端能力/修复子项，不是38个完整工作包。** 上传/附件管理、大文件/续传、发布隔离/签名、新UI/非作者/生产仍缺，F18/全B未完成。

## 最终验证

| 检查 | 结果 |
|---|---|
| 新专项 / 原Release兼容 | 新11＋原64＝75/75，0失败/跳过 |
| 全服务 | 975/975（基线964＋11），失败/取消/跳过均0 |
| TypeScript / Vite构建 | PASS |
| 冻结后全新原生门禁 | 4组，`phase2-isolated-1794534610294` |
| 冻结后真四scope双context OAuth | 4组，`phase2-isolated-1794534629654`，无mock/业务库种行 |
| 既有Release浏览器专项 | 10/10，默认demo/mock界面兼容，不当新附件UI验收 |
| 主浏览器全套 / 课程Pages | 本批未重跑，未冒称全绿；上批干净main同顺序对照252通过/12失败、课程6通过/1失败仍保留 |
| 新附件UI / 非作者 / 生产 | 未实施 / PENDING / 未签收 |

新专项包含严格开关依赖、HTTP/ID/query/GET/HEAD正文/Range/条件请求、目录0/21/100和超限、嵌入与独立完整集合及逐项metadata绑定、错误/重复/UTF8/文件名、外来ID、read/草稿隐藏/归档/单元、精确二进制与长度/大小/部分响应/变化、最后撤权/退出/actor/token/精确grant及profile变化。原Release64项证明既有读/草稿/发布/管理边界没有被本接口改写。

最终原生实测：发布Release21附件、列表与Release嵌入集合均完整；原生page1/2/3＋limit20均21，schema无分页参数。metadata GET带octet-stream仍JSON；固定`/attachments/:uuid`由read成员取得10字节非UTF8样本（含00/ff/c3/80），摘要`b3648feed3ef8b60aa1e7068ac5e2e3d5d1e04d0ab6fd2543e572bc1722326b5`。跨Release/跨仓ID404、草稿read元数据和字节404、匿名303不跟随，归档200、关闭单元原生403；实际撤权后metadata/bytes404，refs不变。

最终门户两个独立OAuth context精确`write:user write:repository write:issue read:organization`。member完整21目录不泄漏UUID/URL/作者/正文/计数；下载精确字节、类型/安全Disposition/摘要匹配，HEAD空正文。member草稿404、owner草稿可读；外来ID404，归档允许，关闭单元422，真实成员撤销后目录/下载404，owner仍能读，退出401。Range/If-None-Match/query/GET/HEAD正文严格400，页面错误0；refs保留、产品security_audit表0行。

一次成功GET和一次HEAD合计原生download_count为4：各做两次字节读取。无显式产品写不代表原生计数无副作用；失败之前已读也可能计数，不能据此统计真实用户成功下载次数，不额外回写或补偿。

## 失败发现与修正

初始9个新测试因缺路由/功能全红，首次实现与原64项共73通过；后补精确token/grant变更组成为74通过。最初原生单附件门禁4组虽通过，但不足以证明目录分页；首次真实OAuth21目录502，完整保留`oauth-1.log`及失败报告（0完成组），不冒称一次通过。

扩展原生21附件门禁`phase2-isolated-1794534220834`明确观测21/21/21而非20/1/0，断言失败保存。单独补“原生不分页21条应成功”的复现测试，修复前同样502失败，见`pagination-red.log`；然后依据真实schema/响应改为固定无query完整目录、100硬上限、Release嵌入集合及独立目录核对，绝不截取前20或降低完整性/权限要求。修正后11新＋64旧共75通过，第二次早期OAuth`phase2-isolated-1794534367854`4组通过；之后冻结并在两全新实例重跑才作为最终验收。

初始单附件门禁`phase2-isolated-1794533562176`、上述失败和修正后报告均独立保留，不删除早期证据。原生浏览下载URL在不同API投影中可为UUID或带标签/文件名链接，产品始终忽略它，以严格UUID构造唯一允许的本源路径。

## 证据和保全

原始目录`release-assets-20261113/`含红/绿/分页复现、失败/最终原生及OAuth、服务/类型/构建/浏览器日志、JSON、SHA256SUMS、527份含ops受测源码指纹，以及835份历史证据清单与恢复结果。没有归档app.ini、数据库、凭据或真实.env。原始文件按目录专用-text属性保留字节，磁盘/index/HEAD逐份校验。

Release浏览器输出另存后835份原证据逐份SHA恢复；E盘两份他人文档SHA/mtime不变。当前node_modules独立junction/static10.1.10及外部共享static10.1.10与上一批核对结果一致，本批未安装/修改依赖；不追溯将上一批外部版本变化抹去。4180/4191/4192/4480/4482/4580/4606/4498/8092测试端口全部关闭，不停止其它服务。

本批不改src、tests/browser、浏览器harness或依赖定义；没有通过更改A页面或断言修复上批12浏览器/1课程基线失败。只选择既有Release浏览器专项，旧完整回归结果见[上批回执](2026-11-12-pull-search.md)，不能将其算成本批新全套验收。

## 运行限制与待签收

顺序观察仍非原子授权/内容快照，最后检查后仍会变化；SHA仅为本次观察摘要，不是签名或发布者信任。目录最多220固定资源GET、下载332（含两次字节），另有多次身份/仓库请求；接受1MiB，但适配器上游可先缓冲最多4MiB再拒绝，不保证整个请求内存仅1MiB。整体deadline/取消/并发/速率及生产容量未签收，默认关闭。A新附件UI及缓存清理、C预算/非作者/生产详见[集中待签收](../backend-ac-handoff.md)，不据此转移其余B业务职责。
