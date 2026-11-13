# Projects 默认列显式切换

F09限定增量：选择当前Project的一个已有列作为默认列；只改变default标记，不移动卡片，不创建/删除/排序列或修改标题颜色。Gitea为唯一来源，无新UI/DB/依赖/scope，学校SSO排除，默认关闭，仅本地提交，未push/合main/部署。[验证回执](evidence/2026-11-13-project-column-default.md)。

## 开关与契约

严格`WEB_PROJECT_COLUMN_DEFAULT_ENABLED=false`，开启依赖`WEB_PROJECTS_READ_ENABLED=true`；不启Project write、列标题/颜色、sorting或卡片写。原四scope及既有受支持profile不变：`write:user write:repository write:issue read:organization`。当前非归档write（无需admin）、open仓库Project、明确Projects单元、同actor/token/grant/门户会话必需。讨论单元与此列元数据操作无关，不读取卡片/Issue/PR正文。

根路径`/api/portal/v1/repos/:id/projects/:projectId/columns/default`：

- `GET/HEAD /manage` → `{project:{id,title,description,state},columns:[{id,title,color,default,sorting}],revision,nonAtomic:true}`，类型`ProjectColumnsManagement`。
- `POST /:columnId`，仅`{expectedRevision:"<64hex>",confirm:true,nonAtomic:true}` → 200 `{column,columns,revision,nonAtomic:true}`，类型`ProjectColumnDefaultResult`。目标column.default=true，columns为实际原生完整顺序。

ID严格规范安全正整数，无query/GET或HEAD正文/传输标记，bodyLimit16KiB；沿Origin/CSRF/维护守卫、私有no-store，HEAD成功空正文但做完整管理检查。无`default:false`或清空全部默认列接口，不接受sorting/columns/columnId/title/color/URL等额外正文。旧标题/颜色和sorting接口即使开启，仍拒绝default字段。

原生完整有界0..20列、最多两窗口、仅空页结束，拒绝截断、畸形、无效UTF8、重复/外来列；只有0或1个default允许操作，多默认异常502，不自动修复。空Project管理返回空列，写入外来列404；只有一个非默认列也不会合成默认，需明确选择。最多20列时仍可设置已有列。

已为默认列409不派发，旧revision/观察变化409、目标不在当前完整列目录404、容量413、畸形502；read403、closed/归档409、Projects关闭422、真实撤权404、退出401、Demo422。匿名写可先CSRF403。名称/颜色纯文本及受验证颜色，不返回creator/邮箱、卡片、讨论正文或template/card配置；无内容脱敏保证。

## 单次写入与保留核验

复用有界列metadata双观察快照及Project/config复核，revision绑定当前Project、完整有序列投影、repo/actor/token/精确grant。管理需完整观察一致并最后授权。写入两份完整预检及最后权限检查后，只发送一次固定原生`POST /projects/:projectId/columns/:columnId/default`，无正文、query或额外字段；不分成“先清旧、再设新”两次写。

严格204且空确认；写后完整管理回读必须只把目标default设true、其余设false，保留所有列id/title/color/sorting、原生顺序及Project配置。最后当前身份/仓库/单元/会话复核后，写ID-only审计`project_columns.defaulted`，detail=`projectId:columnId:non-atomic`。

真实夹具验证普通Issue/PR原列绑定、控制Project成员、讨论内容和refs保留，但产品只观察列metadata/config，不维护或冻结全看板/所有Project成员账本。当前门户卡片绑定仍要求显式columnId，未新增“省略列即自动放置”的接口，不将本项冒称卡片排序/批量或完整自动化。

## 不确定性与运行边界

原生重复设置默认仍204、错误If-Match仍204；一次请求不等于CAS/原子权限隔离。最后预检后仍可并发切换默认、改变Project/列/授权或出现ABA；写后发现不一致不能防止/撤销覆盖。无持久幂等/跨重启回执，不宣称原生内部事务边界已验证。

只要派发原生写，任意状态/网络/确认/回读、字段/配置/其它列变化、晚期归档/撤权/退出或审计失败，统一未知503 `PROJECT_COLUMN_WRITE_UNCERTAIN`。默认列可能已改变，不自动重发、反向切回或补偿；只在仍获授权时人工只读核对，退出/撤权后停止私有读取，新revision不证明前次未执行。恢复原默认列是重新读取后明确确认的一次新非原子操作。

最坏管理12固定JSON GET、切换36加1POST，另有多次身份/仓库检查。无整体deadline/取消/全站并发/速率/生产容量签收，C需独立预算，默认关闭。列/Project删除、整列置换、卡片排序（已有原生路线NO_GO）/批量/跨仓、字段/筛选/迭代/路线图/自动化与新UI/非作者/生产仍缺，F09/全B未完成。
