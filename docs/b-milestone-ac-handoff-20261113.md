# B阶段交付：2026-11-13增量

用户要求先将现有成果合并main，再继续下一批。阶段分支`codex/b-milestone-20261113`，PR [#13](https://github.com/Sunrise010203/WHU-hub/pull/13)。远端main基线`827d9118f460c31b775137ec300060ee8570c303`；B成果截至`2de241c`，先在本分支合入main得到受测源码`56c2052441a8e0ec6e7e307aed01a30a5ffdc644`，保留A/C运行保障、界面及其测试修改，无冲突、无历史改写。

本次在上次累计36项基础上新增7个后端能力/修复子项，累计43项，**不是43个完整包，也不是B全量完成或生产上线**。学校统一登录继续排除。各批“仅本地、未push/合main”的回执保留其当时事实，本次授权集中发布不追溯改写。

## A：本次新增接入

| 能力 | 契约及边界 |
|---|---|
| 跨仓PR关键词搜索 | [搜索契约](backend-pull-search.md)，区分merged与未合并关闭；不是跨仓代码/评论搜索 |
| Release附件目录/下载 | [完整有界目录及二进制下载](backend-release-assets.md)，最多100条、文件1MiB；原生下载会增加计数 |
| 当前Project卡片解绑 | [解绑契约](backend-project-card-detachment.md)，只移除绑定，不删除Issue/PR，保持其它Project成员 |
| Project单列sorting | [列排序](backend-project-column-order.md)，单列整数[-128,127]，不保证同值位置，不是整列置换 |
| Release附件更名 | [更名契约](backend-release-asset-rename.md)，只改名称、保留字节；恢复也是明确的新操作 |
| Release单文件上传 | [上传契约](backend-release-asset-upload.md)，0..1MiB、单次multipart、完整metadata和双字节回读；不是替换/续传 |
| Project默认列切换 | [默认列契约](backend-project-column-default.md)，单次POST，不搬卡片；支持从无默认首次设置，不支持清空默认 |

均为后端切片，没有新增管理UI。Portal卡片放置仍要求显式columnId，不自动使用默认列。写入须使用新读取的revision与明确确认；409重新核对，不静默覆盖。派发后未知503停止，禁止自动重试、反向恢复或删除补偿；revision不是CAS、锁或持久幂等回执。

## C：启用和独立验收

- 新开关在`.env.example`全部保持false；PR搜索独立，Projects各切片依赖read，附件更名/上传依赖Releases与assets read，细节以各契约为准。没有修改真实.env、业务库、旧服务或A/C工作目录；不部署、不自动打开开关。
- 没有扩大产品OAuth scope；新切片沿原四scope。既有通知授权profile不变，不能把所有scope一并放开来绕过依赖。
- 无原生CAS、已证明事务或原子权限/归档隔离，最终预检后的并发覆盖仍可能发生；失败回读不能撤销已派发写入。受限切片不等于完整发布隔离。
- 完整看板核验请求放大仍高，最坏1362固定JSON GET加1写另有授权检查；仅默认列metadata管理最多12 GET、切换36 GET加1 POST，另有身份/仓库检查。整请求deadline、取消、全站并发/限流/容量须C独立评估，作者验证不证明生产SLA。
- Wiki历史正文REST路线及同列卡片排序REST路线NO_GO保留，没有产品接口、不计完成；Blame真实隔离门禁仍未通过。

## 验证与未完成范围

本次在独立Git归档目录安装lock依赖并验证合并结果，不使用原工作区.env/数据库/node_modules，不覆盖原工作区历史浏览器输出。实际回归与原始日志见[阶段验证回执](evidence/2026-11-13-b-milestone-main.md)。各切片既有真实原生/OAuth及失败证据随Git保留，不把本次demo/mock界面回归当作重跑全部历史接口或新管理UI验收。

[当前范围](backend-b-current-status.md)、[剩余路线](backend-b-remaining-roadmap.md)与[集中A/C清单](backend-ac-handoff.md)保留B剩余业务、A/C非作者与生产签收。main包含代码不等于完整产品启用，亦不把未实现业务都转为等待A/C。
