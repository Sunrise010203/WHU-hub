# B 回执：模板元数据显式应用

日期2026-11-14，基线`cdaa1e0`，冻结源码`8ca87f1`，分支`codex/b-template-metadata-20261114`。限定业务为Markdown和受限表单显式应用labels/assignees/branch ref；[契约](../backend-template-metadata.md)。不是完整F08，不增加scope/UI/DB/依赖，不改真实配置/业务库或旧服务，不push/合main/部署。

## 原生发现与实际实现

两个冻结前发现实例`1794633639645`、`1794633762977`各4组通过；后者明确验证原生assignees不分页，带page=2/limit=1仍完整返回2个。原生read成员metadata POST201静默丢labels/assignees、保留ref，普通write成员五字段一次POST完整应用。相同请求/错误If-Match仍重复创建，无CAS/持久幂等。归档423、Issues关闭403、撤权404；原Issue/ref保留。随后fixture helper添加metadata form，冻结后全新实例`1794634629918`再4组通过，不拿旧probe充当最终冻结验证。

新独立默认false能力，两格式preview/submit都要求当前write/非归档/Issues明确开启；旧read的title/body-only路径不变。复用旧显式内容规则，完整模板proof、两轮完整有界候选及分支SHA、最终内容/actor/token/精确supported grant绑定。候选标签投影含description，assignees仅id/login；不声称绑定所有原生候选字段。固定及刷新identity都检查。单POST五字段、严格JSON/201/完整元数据及两次固定Issue回读，最后再预览/授权；派发后任何异常503，不重试/认领/补写/删除。ref为可变branch而非不可变commit pin；无事务/原子撤权/ABA/持久幂等。

## 失败先行及复验

- `red.log`新15全红（缺能力/路由）。实现后`specialized-1.log`13通过2失败：匿名POST无CSRF先403非401，HTTP actor改变使会话401非proof409。修正测试预期，不放松产品守卫。
- late-label测试曾把变更安排在第二次label观察之后，只能暴露非原子窗口、不可要求产品倒查未来；实施前调整为首次assignee读取时改变，使第二次label观察实际看见。其它late测试仍第二次assignee读。保留此事实，不冒称消除非原子窗口。
- 第二轮新15＋旧73＝88通过；`types-1.log`保留2条测试类型诊断（union body字段/可空patch.title），分别用字段存在判断和typeof修正；后续类型无诊断。
- 再补直接helper固定/刷新actor/token/精确supported/unsupported grant和派发后凭据/审计失败2组，新17＋旧73＝90通过。稳定scope排序仍通过，detached身份场景是服务边界夹具，不宣称真实OAuth里复现对象分离。
- 冻结后最初专项命令漏列12个旧identity guard测试，78/78通过另存`specialized-frozen.log`；随后补全清单，`specialized-all-frozen.log`90/90，不能把78写成90。全服务1232/1232，失败/取消/跳过0；TypeScript/Vite build通过。604选定源文件SHA不变。
- 首次新OAuth`1794634405096`7组通过；冻结后`1794634669440`7组通过，真实四scope双context、无mock响应/业务行seed。普通writer而非admin，真正创建Markdown/form的2个label＋owner assignee＋main ref；旧read仍仅title/body。真实label description及模板Git文件变化拒绝旧proof，归档/Issues关闭/降权/撤权/退出，另一actor可继续用。
- 新OAuth真实native201后，产品外fixture撤权使门户503且一个完整metadata Issue持久保留；仅一次POST，没有补写/补偿。产品总5 POST＝旧title/body1＋新metadata4，新metadata成功ID-only审计3，另1实际创建无成功审计；审计不是完整已应用账本。
- 两条既有form submit/Markdown submit真实OAuth分别5/6组兼容通过，沿旧title/body-only、撤权后未知及原生CRLF边界。既有工作台4/4，不是新增UI/全浏览器/课程/所有F域/生产验收。

## 保全、预算与状态

浏览器前备份1473历史证据，新浏览器JSON另存，全部历史逐SHA恢复。归档`template-metadata-20261114/`保留原生发现/冻结及新旧OAuth原始JSON/harness、红/首轮预期/类型诊断/全部最终日志、源码和历史manifest、cleanup、凭据模式扫描及SHA256SUMS；工作区及Git index原始字节核验。仅保存测试证据，不复制真实.env/app.ini/DB/凭据；模式扫描不是一般保密性保证。

preview最多24固定资源GET，submit50 GET＋1 POST，另有身份/仓库核验；无整体deadline/取消/全站并发/生产容量保证，最后检查后变化/ABA仍在，重复Issue及原生通知/提及/Hook副作用不能撤销。新开关保持关闭，A/C独立容量/非作者/生产签收PENDING，不代签。

**新增1个限定能力，累计52＋1＝53个后端能力/修复子项，非53个完整包。** 完整规则/更多元数据/管理、CRLF frontmatter、可靠依赖/子任务/重复/批量/高级Issue、其它F域、新UI/非作者/生产仍缺。学校SSO继续排除，全B未完成，无冻结剩余子项总数/可信百分比。
