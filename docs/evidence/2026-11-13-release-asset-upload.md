# B增量回执：Release有界单文件上传

## 范围与冻结源

基线`1a84e48`，分支`codex/b-release-asset-upload-20261113`，冻结受测源`8839dc037d2e3c17dbd5ef1a0c252e093ad8f084`。[契约](../backend-release-asset-upload.md)补F18单个附件上传：独立默认false、依赖Releases及附件read、精确原四scope，当前非归档write/明确Release单元与同actor/token/grant/会话。支持published/draft、空文件至1MiB，规范base64 JSON输入；双完整预检、单次multipart＋精确name query、严格201/新id及UUID/目录绑定、旧metadata与Release/tag保留、两次真实字节与输入一致、最终授权及ID-only审计。

不上传至外部URL，不覆盖/删除/替换旧文件，不改变Release状态；不启rename/manage/publish。无新UI/DB/依赖/scope，学校SSO排除，仅本地提交，未push/合main/部署；不将前次PR #9当本批发布。**新增1个限定上传能力，累计41＋1＝42个后端能力/修复子项，不是42个完整工作包。** 删除/替换、大文件/续传/发布隔离/签名扫描及F18/全B、新UI/非作者/生产仍缺，卡片排序NO_GO未重计。

## 最终验证

| 检查 | 结果 |
|---|---|
| 新专项＋原Release | 新15＋原87＝102/102，失败/取消/跳过均0 |
| 全服务 | 1029/1029（基线1014＋15），失败/取消/跳过均0 |
| TypeScript / Vite构建 | PASS |
| 冻结后全新原生门禁 | 4组，`phase2-isolated-1794541313884` |
| 冻结后全新真四scope双context OAuth | 4组，`phase2-isolated-1794541334492`，无mock/业务库种行 |
| 既有Release/组织/归档浏览器专项 | 10/10，0 skipped/flaky；demo/mock兼容，不当新上传UI验收 |
| 主浏览器全套 / 课程Pages | 本批未重跑；此前干净main同顺序252通过/12失败、课程6通过/1失败保留，不冒称全站全绿 |
| 新上传UI / 非作者 / 生产 | 未实施 / PENDING / 未启用或签收 |

原生read403、nonadmin writer201，Unicode非UTF8文件真实上传，回读SHA256=`b3648feed3ef8b60aa1e7068ac5e2e3d5d1e04d0ab6fd2543e572bc1722326b5`。新id/UUID不复用旧成员，21个旧附件metadata与相对顺序、Release字段/tag/refs保留。空文件/1MiB/draft可上传，最大文件真实字节逐字节一致。外来仓库/Release404、关闭Release单元403、实际降级403/恢复后再撤权404。

原生错误If-Match仍201、相同name再次创建不同id/UUID，**归档仓库也仍可201上传**。门户独立拒绝归档/同名，不能声称CAS或原子权限/归档隔离。multipart直接传字面引号会变为`%22`，完整原始响应保留；原生受支持name query可精确保留引号/百分号/分号/Unicode。产品固定ASCII传输filename，仅一个校验后name参数、一个attachment form字段，不让客户端决定URL/其它字段。

真实门户两个独立OAuth context精确`write:user write:repository write:issue read:organization`。read管理403、提升nonadmin write，owner/member revision不同且跨actor reuse409。实际3次产品上传：published非UTF8含引号/百分号/分号文件名、draft空文件、published 1MiB且255 UTF8字节名称。每次旧revision及最新revision下的精确同名均409，三个新文件各原生download_count=2，证实产品上传内双字节回读。管理maxBytes/完整目录及最小响应无UUID/URL/作者/正文/计数。

上传后published共23个附件，原21个metadata、相对顺序及下载计数不变，Release字段及refs保留。另行既有门户下载新文件一次、双字节核验完全一致，额外增加计数2，不与上传内回读混算。rename/Release管理及发布仍503。门户归档管理/写409、关闭单元422、跨仓/Release管理和写404；实际降级403、恢复后再撤权404，owner仍可管理。退出GET401/POST先CSRF403；query/GET及HEAD正文、空HEAD、CSRF、规范base64和超1MiB边界均验。375px既有工作台无横溢，页面错误0。持久审计正好3条`release_assets.uploaded`，仅ID detail。

## 失败、发现与修正

初始14项缺产品路由/实现全红（`red.log`）。最小实现新14＋原87共101/101通过，但类型检查指出新测试夹具Map中的`Buffer<ArrayBufferLike>`不符合DOM BodyInit；改为新建`Uint8Array`作为Response正文，不放宽产品类型、不强制cast、不安装依赖。失败输出`types-1.log`保留。

随后检查名称传输，原生发现实例证实字面引号被multipart编码改变，改用原生已支持name query。先收紧测试夹具为固定ASCII传输filename和仅一个精确name query，旧实现3项失败/11项通过（`transport-red.log`），再最小修改产品传输恢复101/101。后新增1项引号/百分号/分号/问号/井号精确往返，合计15新＋87旧＝102；不声称这15项全部先红。

最初原生发现实例`phase2-isolated-1794540635811`4组通过；首次真实OAuth`phase2-isolated-1794541074699`4组通过，仍是旧multipart实际名称版本，不能冒充最终精确名称路线验收。扩展原生`phase2-isolated-1794541176019`4组通过，保留multipart引号改变及明确name query正确的原始结果。冻结最终源码后，再用上表两个全新实例复验才作为最终结论；没有删掉失败或改A页面/既有浏览器断言凑绿。

## 非原子、资源与保全

无CAS/持久幂等/全局唯一名/ABA保护，最后预检后仍可归档/撤权/容量耗尽或创建同名；回读只能发现部分事后变化，不能防止/撤销并发。任何派发后非201/超时/畸形确认、目录/字节不符、读失败、晚期归档/撤权/退出/审计失败均未知503，不重发/改名重发/按同名认领/DELETE补偿。仍获授权时人工只读核对，退出/撤权后停止私有读取，新revision不证明前次未执行。

新文件双字节回读成功使原生计数增加2，失败已读也可能计数；不修改计数，不当真实用户下载统计。旧附件仅metadata保留核验，不承诺每次上传下载/冻结全部旧字节。SHA是观察摘要而非签名/恶意扫描，上传文件不展开/执行。精确name query可能进入原生/代理访问日志，C需独立保留/脱敏，ID-only门户安全审计不等于全部基础设施日志无名称。

最坏管理220固定资源GET、上传至多552加1POST，另有身份/仓库检查；JSON上限2MiB、解码文件0..1MiB，base64约4/3开销且字符串/Buffer/Blob/响应可并存，1MiB不是总内存上限。整体deadline/取消/全站并发/速率/生产容量需C独立预算，默认关闭。其余B业务见[范围核对](../backend-b-current-status.md)，A/C依赖不转移B剩余责任。

`release-asset-upload-20261113/`归档全部红/绿/类型错误及最终日志、中间/最终原生/OAuth JSON、浏览器报告/截图、540份含ops源码指纹、975历史证据SHA清单和恢复结果、环境清理、凭据模式扫描及SHA256SUMS。原始文件按专用-text属性保留，磁盘/index/HEAD逐份字节核验，不复制真实.env/app.ini/数据库/凭据。

浏览器新输出另存后975份历史证据逐份SHA恢复；E盘两份他人文档SHA/mtime不变，本地独立junction/static10.1.10和外部共享static10.1.10与上批一致，不安装/恢复共享依赖，不抹去此前外部版本变化。4180/4191/4192/4480/4482/4580/4606/4498/8092测试端口无监听，只关自己新启动的子进程。本批不改src、tests/browser、浏览器harness、依赖定义或生产配置；仅在服务测试公共夹具增加FormData请求体记录，便于断言实际multipart，不改变旧JSON记录或产品运行。
