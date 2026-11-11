# B 连续三批实施计划

> 使用 writing-plans / executing-plans；用户要求多做几批再集中报告。当前会话串行执行，不委派，不逐小批次等待确认。

**Goal:** 清除已知依赖告警，补上普通仓库标签编辑/删除后端，并对整合代码完成真实双角色UI/API业务闭环验证；不等同全B结项。

**Architecture:** 最小补丁升级，不做全依赖追新；原Gitea为标签唯一真相源，新接口沿用MetadataContext身份/仓库复核但派发后任何错误统一未知，不改旧接口。仅新虚构实例、真实OAuth与静态构建进行双角色验证，不使用旧部署凭据。

**Tech Stack:** Node、npm lockfile、Fastify、React、Gitea 28.2.0、SQLite、Playwright。

## 边界和方案选择

- 延续此前授权：学校SSO排除，现有.env/真实DB/旧服务/他人文件不动；本地分批提交，暂不推送合并部署。新增写能力默认关闭。
- 依赖：选择@fastify/static同主版本安全补丁和必要的传递依赖更新，替代audit fix --force或全量升级。当前node_modules是指向原checkout的junction，**不得向它安装**；lock-only后在全新忽略目录npm ci，再只替换本工作区junction，原目标不动。
- 标签：原生能力实测先行。普通本仓库非归档非互斥标签的name/color/description编辑及定义删除；不做组织共享/高级标签治理、新UI或绑定恢复。删除会同时移除该标签在Issue/PR中的绑定，要求明确confirmDetach；不声称能列举/原子锁住全部绑定。
- 新GET详情返回revision（规范投影SHA256），PATCH及POST /delete要求expectedRevision、confirm:true、nonAtomic:true；两次预检不是原生CAS。原生不提供CAS时不能悄悄承诺并发安全；写后读回/最终授权失败均503未知，不重试/回滚，删除404只有在实时仓库授权仍成立时可作标签缺失证据。
- 方案比较：复用既有绑定增删接口会混淆删除定义与解除单项绑定；新建本地标签库会制造双真相源；故新增独立默认关闭WEB_LABEL_LIFECYCLE_ENABLED，依赖WEB_ISSUE_LABELS_ENABLED。保持旧路由和响应不变。

## Batch 1：依赖安全补丁

Files: package.json、package-lock.json、server/static-serving.test.ts。

1. 保存npm audit/outdated/修复元数据；audit前3项moderate、exit1为失败基线。
2. @fastify/static锁定10.1.10，先package-lock-only --ignore-scripts，不碰共享node_modules；在全新目录npm ci后将本工作区junction改指新安装。
3. 检查lock diff只涉及必要链，保留原始安装/audit日志；不强制主版本升级或加入override。
4. 静态资源/SPA/敏感路径/接口不回退HTML回归；npm test及npm run build。成功标准：audit退出0且0项已知告警、从lock干净安装成功、旧原目标包保持10.1.7。
5. 单独本地提交，外部审计数据库结论不当作“无任何安全风险”。

## Batch 2：普通标签生命周期

Files: scripts/verify-label-lifecycle.ts、scripts/verify-collaboration.ts、server/label-lifecycle.ts、server/label-lifecycle.test.ts、server/issue-metadata-routes.ts、.env.example。

1. 全新Gitea实测owner/write/read、外库ID、PATCH规范字段与DELETE副作用、错误If-Match是否CAS、归档；保留原始脱敏报告，门禁不通过则不强行实现。
2. 新测试先失败：详情/白名单/确认/revision/advanced标签/只读/撤权/CSRF/维护/默认关闭/上下文变化/写后读回/派发后丢失回执。
3. 最小实现新GET /labels/:labelId、PATCH同路径、POST同路径/delete；只传name/color/description，不改变exclusive/archived，不碰旧绑定接口或MetadataContext.write的旧语义。
4. 真正OAuth owner与非admin write身份各自完成编辑，read拒绝；真实删除验证两个Issue/PR绑定和无关标签/正文保留；API-only如实标记。
5. 专项/完整服务/构建通过，交接接口与已知非CAS/删除不可撤回边界，独立本地提交。

## Batch 3：整合真实双角色闭环和总回归

Files: scripts/verify-integrated-roles.ts、scripts/verify-collaboration.ts、docs/evidence新目录、B全量台账。

1. 备份全部历史证据原字节；构建完成后启动新虚构实例和真实门户静态页面，禁止page.route、mock上游或旧环境凭据。
2. 真实owner/普通协作者各独立浏览器context、精确OAuth scope。真实UI工作台/私有项目读取、上传固定SHA文件并创建PR、另角色阅读/评论；按页面实际支持能力验证，不启用已知危险审核提交。
3. 真实撤权后API404、UI清除私有信息，退出后401；新标签生命周期API可组合验证，但不假称没有UI的能力已通过UI。
4. 保留页面错误、关键截图、原生提交/PR/评论核对和分步骤结果。仅实际覆盖的业务可称闭环，扫描/Runner/SSO及全业务签收不在内。
5. 最终npm test/build后完整205主浏览器及7课程严格串行，保存新报告再恢复全部历史文件并逐字节校验，检查新测试监听关闭；原始日志/JSON随Git，排除秘密/DB/junction。
6. 更新各批交接和B台账，校验Git内原始报告摘要、工作区clean，集中报告三批结果及仍未完成事项。

## 执行结论（2026-11-11）

- 三批均完成本轮限定目标：依赖补丁当日audit3→0；普通标签定义生命周期后端；新Gitea/真正静态门户双角色七组闭环。分别见 `docs/backend-dependency-security.md`、`docs/backend-label-lifecycle.md` 及 `docs/evidence/2026-11-11-b-multi-batch.md`。
- 依赖隔离npm ci成功且原共享目标仍10.1.7；原生门禁五组证明非CAS、外库DELETE204无效果和归档原生不保护等真实边界，门户显式限制。首次错误状态假设/测试logout预期错误均保留，未放宽产品授权。
- 新静态测试与12项标签测试；受影响55、全服务751及TypeScript/Vite通过，真实owner/非admin write的编辑/删除及ID-only持久审计通过。标签API没有新UI，不冒称全部Issue功能完成。
- 205主浏览器后7课程/Pages严格串行通过；164历史证据恢复一致。四张真实UI截图已查看；无上游mock、业务数据种入、真实扫描/Runner、危险审核提交或合并。
- 本轮测试监听关闭，原配置/数据库/服务/他人文件不动。仅本地提交，不推送合main或部署；全B剩余、A/C独立签收和学校SSO排除规则不变。
