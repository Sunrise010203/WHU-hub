# PR个人审核人请求：作者验证证据

日期：2026-11-10。独立工作区基线 `5ca8638cab18e066b8a6752b266d9da80f218c64`，延续用户批准的全量B计划；不是F06或全部B结项。没有新UI、合并/推送/部署、真实.env或既有服务变更。

## 实现与服务验证

- `server/pr-reviewer-requests.ts`、`server/pr-reviewer-request-routes.ts`、`shared/pr-reviewer-requests.ts`、app注册与两个默认false开关。Gitea请求状态权威，无新数据库、管理员凭据或OAuth scope。
- 专项 **25通过**：同仓/直接Fork、候选分页、只读读取/写入403、精确双ID/SHA/版本、集合hash、单人请求/撤销、严格action/参数、团队/空字段/重复/容量、完整候选预算、账号重绑定、请求集合中途变化、晚到丢失回执/撤权/注销、不匹配读回和无重试。
- 每库当前权限和PR来源在返回/派发前后检查；原生成功PR集合读取才证明撤销，不把403/404当不存在。源Fork本身PR模块无需开启。
- 全服务 **637通过、0失败/跳过**，最终日志 `.runtime/b-completion/reviewer-full-tests-final.log`；新增25，上一批612。构建通过，`reviewer-build-final.log`；保留已有大chunk警告，无新编译错误。
- 源码SHA256清单 `.runtime/b-completion/reviewer-fingerprints.json`；只含路径和hash，无token/密码。

测试演进保留：`reviewer-red.log`为模块不存在；首次实现把9字段数错为10，修正后18通过。自检用 `reviewer-strict-red.log` 复现action数组被字符串转换误接收，修正为严格值比较。`reviewer-capacity-red.log`证明100人满集合仍派发并无法读回，现改为零派发413，且团队null拒绝；`reviewer-source-module-red.log`复现源ForkPR模块不相关限制，现去除该多余条件。最终25/637全绿，不用删除断言掩盖失败。

## 最终全新原生与真正OAuth

目录 `.runtime/phase2-isolated-1794314683282/`，端口4802/4803，Gitea28.2.0：

- `pr-reviewer-native-report.json`：**4组**。同仓请求POST201/撤销DELETE204；PR requested_reviewers及teams均为明确数组；候选包含目标read用户、排除非成员。原生只读请求者POST201，作者自请求422，非成员审核人422且前后无仓库访问权。请求/撤销保持已有1条行评论的PENDING草稿未发布。目标PR跨个人直接Fork可用，源ForkPR模块关闭。
- `pr-reviewer-portal-report.json`：**6组真正OAuth**，三账号精确原有四scope。请求/候选读取、同仓添加/撤销、旧revision拒绝、readonly/CSRF/严格字段/nonAtomic、上游owner缺源Fork授权404/显式grant后可操作/撤权再拒绝、未知回执及只读核对、logout/撤权。
- 丢失回执是**实际nativePOST返回后**的故障注入，不是自然网络故障；真实请求已创建，503不自动重发，同一PR只读发现一个请求。分别记录注入与真实原生行为，不混用。
- 产品仓库写流量仅请求集合POST/DELETE；无review提交、compare、合并或自动赋权。原生PENDING草稿通过独立夹具创建，不是产品review POST；最终核对仍PENDING、comments_count=1。
- `report.json`范围 **PR_REVIEWER_REQUESTS_NATIVE_AND_REAL_OAUTH**，不是全历史集成或所有审核能力通过。

容量/循环式候选分页/畸形JSON字段/中途状态变化是合成服务测试；原生夹具未创建100个真实审核人，也未证明所有版本/协议边界。schema中有draft响应字段但没有显式draft编辑；线程resolve仅发现声明，不作交付。

### 原生门禁修正记录

- 初轮 `.runtime/phase2-isolated-1794313717916/` 假定只读请求者403，实测201，断言失败。保留 `reviewer-native.log`；修正门禁记录真实原生权限，门户write要求不放宽，且由真实OAuth403证明。
- 第二轮 `.runtime/phase2-isolated-1794313778136/` 原生4组通过；随后补充真实非成员与团队字段形状验证，并新建 `.runtime/phase2-isolated-1794314348830/` 原生4/OAuth6通过。
- 容量/团队null及源ForkPR模块边界自检后再次全新原生/OAuth复验：中间 `.runtime/phase2-isolated-1794314551340/` 通过，最终以上4683282目录对应最终源码。历史成功不冒充最后新增边界的验证。

## 页面回归与运行

- 初轮课程/Pages **7通过（15.8s）**，日志 `reviewer-campus.log`。初轮主浏览器199/200，`ai-collaboration`创建Issue页404、等待标题字段超时；失败trace/截图/context保存在 `reviewer-browser-initial-failure/`，JSON `reviewer-browser-tests-initial.json`。
- 排查确认 `scripts/test-server.mjs` 会隐式调用Vite重建共享dist；两个浏览器套件并行启动使正在读取的静态目录短暂缺失。最终构建后，两个页面套件完全串行，不改产品/测试断言或增加重试来掩盖。
- 最终主浏览器 **200通过（4.3m）、0失败/跳过/重试**，`reviewer-browser-final.log` / `reviewer-browser-tests-final.json`；结束后再运行课程/Pages **7通过（18.8s）**，`reviewer-campus-final.log`。最终截图另存 `reviewer-browser-screenshots/`，仅还原本轮生成的8份已跟踪历史PNG，无截图/旧报告差异混入。
- 最终源码指纹不变、diff检查通过；4802/4803/4804/4806/4807无本轮遗留监听。原4484/3180健康均200；原checkout仍只保留原先未跟踪的自主Agent计划。

## 未完成与交接

接口及限制 `docs/backend-pr-reviewer-requests.md`。请求不等于批准，候选不保证能读源Fork，不自动赋权；两开关默认关闭，无新UI。旧同仓review POST及跨Fork审核提交的草稿隔离仍需治理，团队、草稿PR、线程/建议、冲突及其它B范围保持未完成；A/C签收单列。只读/写后核对不具备CAS/幂等/持久日志承诺。
