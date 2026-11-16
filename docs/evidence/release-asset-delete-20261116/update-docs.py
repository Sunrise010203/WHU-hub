from pathlib import Path
import json
r = Path.cwd(); out = r / 'docs/evidence/release-asset-delete-20261116'
s = json.loads((out / 'summary.json').read_text(encoding='utf8'))
assert s['services'] == 2980 and len(s['realRuns']) == 8 and s['capabilityCount'] == 93
commit, requests = s['testedSourceCommit'], s['newOAuthNativeRequests']
def prepend(name, text):
    p = r / name; raw = p.read_bytes(); first, rest = raw.decode('utf-8-sig').replace('\r\n', '\n').split('\n', 1)
    assert '2026-11-16最新：[Release单附件显式删除]' not in first + rest
    p.write_bytes((first + '\n\n' + text.rstrip() + '\n' + rest).replace('\n', '\r\n' if b'\r\n' in raw else '\n').encode('utf8'))
def row(name, prefix, value):
    p = r / name; raw = p.read_bytes(); lines = raw.decode('utf-8-sig').replace('\r\n', '\n').splitlines(); assert sum(x.startswith(prefix) for x in lines) == 1
    p.write_bytes(('\n'.join(value if x.startswith(prefix) else x for x in lines) + '\n').replace('\n', '\r\n' if b'\r\n' in raw else '\n').encode('utf8'))
latest = f'> 2026-11-16最新：[Release单附件显式删除](backend-release-asset-delete.md)新增1限定能力，92→93子项，非93完整包/完整F18/全B。独立默认关闭、原四scope；删除意图/目标repo-Release-asset/actor-token-grant和完整快照绑定revision，必须confirm/nonAtomic/irreversible均true；两轮预验、一次DELETE、204及完整剩余快照/当前授权/ID-only审计，不删Release/tag，不下载字节，不重试/重新上传补偿。原生错误If-Match仍删除、归档仍允许，门户独立守卫不是CAS/原子授权或安全擦除；派发后错误503未知。18新增/181相关/2980服务、类型构建/工作台4及八条冻结native/OAuth链通过，[回执](evidence/2026-11-16-release-asset-delete.md)。805源码/4113旧证据逐字保全；新真实OAuth6组，{requests}次产品原生请求，2次明确成功审计+1次真实删除后立即实际撤权的未知503，3次真实撤权，终检前撤权零DELETE/owner独立核对及其它附件/Release/tag/Issue/PR/refs保全已验，产品无字节读取。另对[组织普通成员自退出](backend-organization-self-exit.md)实测原生API403，最后owner500且夹具资格保留、第二owner204；不是交付或计数，不通过owner凭据绕过，等价原生路径/上游替代尚未穷尽。附件替换/大文件/发布隔离/签名扫描、新UI/非作者/生产与其余F域仍待。学校SSO排除；仅本地提交，不push/main/部署/真实配置数据库或生产feature批准，全B目标active；下方保留历史时点。'
for name in ['docs/backend-b-current-status.md', 'docs/backend-b-completion-ledger.md', 'docs/backend-b-remaining-roadmap.md']: prepend(name, latest)
prepend('docs/plans/2026-11-10-b-full-completion.md', latest.replace('(backend-', '(../backend-').replace('(evidence/', '(../evidence/'))
prepend('docs/backend-ac-handoff.md', f'''## 2026-11-16 Release 单附件显式删除 / 组织自退出 API 门禁

- **A：** [删除契约](backend-release-asset-delete.md)；新独立默认关闭，GET/HEAD明确目标/manage返回asset/revision/nonAtomic/irreversible；POST仅expectedRevision及三个true确认。不能挪用更名/上传或另一个附件的预览，不自动重发/重新上传/删除同名项。503表示可能已删除；仍获授权时只读人工核对，撤权/退出后停止私有读取。无新UI，非作者签收PENDING，不承诺undelete或冻结先前观察字节。
- **C：** 原生没有附件CAS，错误If-Match/归档仍可删除；最后预检到DELETE仍有权限/可见性/内容并发窗口。操作不是安全擦除或备份销毁；最大100目录、管理220/删除至多330固定资源GET+1DELETE另授权，无整体deadline/生产容量保证。没有新scope/数据库/依赖，也没有扩张生产feature批准清单或修改真实配置；完整负载/恢复/生产签收仍待。
- **组织：** [普通成员自退出](backend-organization-self-exit.md)本次原生team/org DELETE均403；最后owner500且夹具资格保留，第二owner可204退出。原生scoped PAT探测不是OAuth产品交付，不计完成，不引入owner后台凭据，不用申请管理员移除替代。等价原生路径/上游改造尚未穷尽，F14继续保留。
- **证据：** [回执](evidence/2026-11-16-release-asset-delete.md)，冻结`{commit}`，18新/181相关/2980服务、类型构建/工作台4及八链通过；新真实OAuth6组，3次实际撤权、2成功审计+1已删除后撤权未知503，owner独立回读，{requests}次产品原生请求/无字节读取，Issue/PR/refs保全。805源码/4113旧证据逐字不变，92→93 ONE限定能力；未push/main/部署/生产启用或真实数据库操作，全B尚未完成。
''')
row('docs/backend-b-current-status.md', '| F14 ', '| F14 组织团队 | 本人org/team清单、[组织/团队创建、邀请、成员/角色与仓库绑定](backend-management-writes.md) | [普通成员自退出本次原生API路线NO_GO](backend-organization-self-exit.md)，等价原生/上游替代尚未穷尽；继承/自定义角色及高级组织治理仍缺。已有管理写不误列为未交付，不用学校SSO排除项替代剩余责任 |')
row('docs/backend-b-remaining-roadmap.md', '| F14 ', '| F14 组织团队 | 本人清单、组织/团队创建、邀请、成员移除/角色与仓库绑定已有后端；[普通成员自退出本次API路线NO_GO](backend-organization-self-exit.md)，继承/自定义角色/高级治理仍缺 | 不使用后台owner凭据绕过，不把原生PAT探测计作OAuth交付；等价原生/上游路径及非作者生产签收仍待，学校SSO排除 |')
row('docs/plans/2026-11-10-b-full-completion.md', '| F14 ', '| F14 | 私有组织/基本团队、邀请、成员/角色/绑定写入；本人org/team读取 | [普通成员自行退出本次原生API路线NO_GO](../backend-organization-self-exit.md)，继承/自定义角色/高级治理及等价原生或上游替代仍缺 | IN_PROGRESS：已交付管理写维持默认关闭；普通自退出未交付/不计数，不用owner凭据绕过 |')
row('docs/backend-b-current-status.md', '| F18 Release ', '| F18 Release | 列表/详情/草稿/正式发布；[非原子编辑/删除](backend-release-management.md)、[附件目录/下载](backend-release-assets.md)、[可逆附件更名](backend-release-asset-rename.md)、[有界单文件上传](backend-release-asset-upload.md)、[单附件显式不可逆删除](backend-release-asset-delete.md) | 附件替换、大文件/续传、发布并发隔离及完整版本/签名/扫描策略；新UI/非作者/生产仍待，删除非CAS/非安全擦除，下载计数副作用见契约 |')
row('docs/backend-b-remaining-roadmap.md', '| F18 Release ', '| F18 Release | 列表/草稿/正式发布、编辑/删除、附件目录/下载/可逆更名/有界上传及[单附件显式删除](backend-release-asset-delete.md)已有后端；仍缺替换/大文件/续传/完整版本签名扫描 | 新删除非CAS/非安全擦除/无自动补偿；A新UI和非作者签收、C并发隔离/负载/备份恢复与生产仍待 |')
row('docs/plans/2026-11-10-b-full-completion.md', '| F18 ', '| F18 | Release列表/详情/草稿/正式发布、编辑/删除、附件读取/可逆更名/有界上传及[单附件显式删除](../backend-release-asset-delete.md) | 附件替换/大文件/续传/完整版本策略及发布隔离/签名扫描；负载/恢复/新UI和非作者生产签收 | IN_PROGRESS：原生无CAS，删除不是安全擦除/undelete，未知结果不重试/补偿 |')
for name in ['docs/backend-release-asset-rename.md', 'docs/backend-release-asset-upload.md']:
    prepend(name, '> 2026-11-16后续：[单附件显式不可逆删除](backend-release-asset-delete.md)已独立默认关闭交付，不由本页开关启用，不替代附件更名/上传/原位替换。下文“删除仍缺”为历史时点；当前真实验收和未知结果边界见[新回执](evidence/2026-11-16-release-asset-delete.md)，新UI/非作者/生产仍待。')
prepend('docs/backend-organization-self-exit.md', '> 2026-11-16最终冻结6组原生门禁复验，普通成员team/org自退出仍403，未交付/未计数。[原始证据与失败记录](evidence/2026-11-16-release-asset-delete.md)。不扩张本页结论为所有原生/上游替代均不可能。')
prepend('docs/backend-release-asset-delete.md', '> 最终验收：18新专项、181相关/2980服务、类型构建/工作台4与八条冻结native/OAuth链通过；[回执](evidence/2026-11-16-release-asset-delete.md)。仅本地交付，生产/非作者未签收；下文是能力边界，不是上线许可。')
for name, result in [
    ('docs/plans/2026-11-16-release-asset-delete.md', f'Frozen `{commit}`:18new/181related/2980services/types/build/workbench4/eight native-OAuth chains PASS,805sources/4113old evidence raw-byte retained. Real OAuth6groups,3actual revocations,2acknowledged audited DELETEs+1actually deleted then revoked uncertain503,preflight revoke zero DELETE,independent owner readback,all peers/Release/tag/Issue/PR/refs preserved. {requests} product native requests,no product byte reads. Initial RED and nested repository stats oracle failure retained; projection now tests exact PR content and endpoint identity/ref/SHA rather than mutable repo counters/timestamps.92→93ONE capability,not fullF18/B. No push/main/deployment/production approval/real config or DB changes.'),
    ('docs/plans/2026-11-16-organization-self-exit.md', 'Native6groups completed and rerun at the same final source freeze. Ordinary member with existing write grant receives403 for team/org self-exit; read grant also403; last owner500 with membership retained in fixture; second owner204. Native API path NO_GO,not product delivery/count. Initial product-adapter403 mapping error preserved and raw fixed-origin bounded probe corrected without altering product mapping. No privilege escalation or owner-removal-request substitution. Equivalent native/upstream alternatives not exhausted;F14 stays incomplete.')]:
    with (r / name).open('ab') as f: f.write(('\n## Execution result\n\n' + result + ' [Receipt](../evidence/2026-11-16-release-asset-delete.md). Whole-B active,school SSO excluded.\n').encode('utf8'))
receipt = f'''# Release 单附件删除与组织自退出原生门禁回执（2026-11-16）

## 范围与验收

- 基线`d7c134b`；冻结受测源码`{commit}`。18新增专项、181相关、2980全服务、TypeScript/构建、工作台4和八条冻结native/OAuth链全部通过。805源码/4113旧证据逐字节保全，旧浏览器报告恢复。92→93 ONE限定业务能力，不是93完整包、完整F18/全B或非作者/生产签收。
- [删除契约](../backend-release-asset-delete.md) / [计划](../plans/2026-11-16-release-asset-delete.md) / [归档](release-asset-delete-20261116/README.md) / [summary](release-asset-delete-20261116/summary.json) / [runs](release-asset-delete-20261116/runs.json)。八链：新删除原生4、组织自退出原生6、新删除OAuth6、旧更名4/上传4/附件读取4、旧管理UI7（外层原生6+UI7共13）、旧本人组织读取9（外层原生6）。

## 新业务及真实证据

1. 独立默认关闭，沿原四scope，目标repo/Release/asset及删除意图、actor/token/grant/完整快照绑定revision；confirm/nonAtomic/irreversible都必须true。两轮预验→一次DELETE→204→完整剩余快照/终授权/ID-only审计。保持其它附件、Release/tag，不读字节，不自动重发/上传/补偿；100完整目录与101整拒、坏metadata/HTTP/授权/会话/故障边界由专项验证。
2. 新真实OAuth6组、没有SQL业务种子或伪造业务响应：非admin writer对正式和草稿附件2次成功删除并分别审计，跨actor/目标确认409；实际归档/单元/降级/撤权拒绝。HTTP接口预检末轮实际撤权无DELETE；原生DELETE返回204后立刻实际撤权，门户503未知，owner独立读取确认已经删除，再授权后旧revision不重放。共3次真实撤权、3次产品DELETE（2成功审计+1未知），{requests}次产品原生请求，产品无附件字节读取。
3. 剩余完整19附件metadata、Release及固定tag、无关Issue原始字段、PR内容/稳定ID/两端仓库-ref-SHA与全部refs保持。额外原生门禁/夹具另验选中UUID读取404、剩余非UTF8字节保持，不冒称产品删除会下载所有文件。审计只成功2条ID事件，未知删除没有伪装成功回执。详见[OAuth](release-asset-delete-20261116/oauth-final.json)与[原生](release-asset-delete-20261116/native-delete.json)。

## 独立缺口与失败保留

- [组织自退出](../backend-organization-self-exit.md)原生API门禁6组：普通member无论旧read或已批准write组织grant，team/org自行DELETE都403，资格未变；唯一owner两路500但夹具仍为owner，不能据此保证生产安全拒绝；明确增设第二owner后，其自行退出204并移除所属团队。**不交付/不计数，不用owner后台凭据或“请求管理员移除”替代普通成员自行退出。** 等价原生路径/上游方案尚未穷尽。证据是scoped PAT原生探测，不是自退出的真实OAuth产品验收。
- RED：删除函数/路由尚缺。组织首轮门禁误以为产品adapter保留原生403状态；实际私密映射404，修正native固定origin有界HTTP记录原状态，不改产品隐藏语义。首次删除OAuth比较完整嵌套repo对象，遇到原生open_pr_counter/updated_at合法变化；改为精确PR内容/ID/两端仓库/分支/SHA和完整refs核验，未放宽产品数据/权限不变量。保留所有原始日志及completed=false报告；探索不替代最终冻结重跑。

## 安全与交付边界

原生忽略If-Match、归档仍允许DELETE，门户守卫非CAS/原子撤权或发布隔离；回读只能发现部分竞态，不能冻结确认时字节或防ABA。删除不可在门户undelete，不是安全擦除/副本缓存与备份销毁。无持久HTTP幂等/整体deadline/全局限流/生产负载保证；2MiB元数据单测不是实际大文件负载。附件替换/续传/完整签名扫描、新UI、非作者/生产、F14和其它F域仍待，学校SSO排除。

原生新路径只在隔离夹具；[清理回执](release-asset-delete-20261116/cleanup.json)验证本批进程及端口关闭，无强停旧服务。归档仅虚构JSON/日志/脚本/hash，没有数据库/env/ini/密码/session header；文本秘密扫描不是普遍证明。SHA/Git索引原字节及文档链接复核，不改旧证据。仅本地提交，未push/main/部署/启用或真实配置数据库操作，生产feature批准不扩张；全B目标active。
'''
receipt += '\n首轮冻结另发现旧组织读取verifier还假设POST /orgs不存在而期望404；现有获批组织管理路由已交付、该read-only profile默认关闭，正确为503 ORGANIZATION_WRITE_DISABLED。修正旧门禁为精确503/code，保留不存在的顶层POST /teams为404并强化原生零写断言；原产品开关/授权未修改。保留原失败报告、旧冻结manifest和全部日志，重新冻结后所有最终门禁完整重跑，不复用旧通过结果。\n'
(r / 'docs/evidence/2026-11-16-release-asset-delete.md').write_bytes(receipt.encode('utf8'))
print('Updated B ledgers, F18 matrices, A/C handoff, contracts, plans and receipt')
