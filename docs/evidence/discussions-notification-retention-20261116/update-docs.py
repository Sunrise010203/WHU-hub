from pathlib import Path
import json

r = Path.cwd(); out = r / 'docs/evidence/discussions-notification-retention-20261116'
s = json.loads((out / 'summary.json').read_text(encoding='utf8'))
assert s['services'] == 2962 and len(s['realRuns']) == 13 and s['capabilityCount'] == 92
commit, gets = s['testedSourceCommit'], s['newOAuthNativeApiRequests']

def prepend(name, text):
    p = r / name; raw = p.read_bytes(); value = raw.decode('utf-8-sig').replace('\r\n', '\n'); first, rest = value.split('\n', 1)
    assert '2026-11-16最新：[Discussions受保护离线通知保留' not in value
    p.write_bytes((first + '\n\n' + text.rstrip() + '\n' + rest).replace('\n', '\r\n' if b'\r\n' in raw else '\n').encode('utf8'))

latest = f'> 2026-11-16最新：[Discussions受保护离线通知保留/导出/恢复候选](backend-discussions-notification-retention.md)新增1集成限定闭环，91→92子项，非92完整包/完整F13/全B。文件系统运维者显式选择仓库incarnation、严格时间与read/all策略，原库readOnly、一致before.sqlite、ID-only元数据与完整SHA确认，独立候选事务删除/共享revision仅+1；覆盖隐藏/失权/停用空间，不扩张在线admin收件箱权限。verify绑定原路径与十一表完整代际，并从前快照推导精确候选，不能靠伪造receipt摘要批准额外改动；源变化/篡改/SQL或receipt失败拒绝采用，不自动替换源库。DISCUSSIONS_DB_PATH已纳入managed-backup/restore，配置存在则flag关闭也覆盖；未批准新生产feature flags。32新专项、959相关/2962服务、类型构建/工作台4和十三条冻结native/OAuth链通过，[回执](evidence/2026-11-16-discussions-notification-retention.md)。801冻结源码/4012旧证据保全；新真实OAuth16组含8次真实撤权、28条实际HTTP通知在隐藏/撤权后离线保留、原库不变/候选新路径启动/持续投递与离线恢复，{gets}次产品原生全GET、69条ID-only HTTP审计，运维另有receipt。100000满额/SQL与ACK/receipt故障/CLI/schema4 managed恢复是service fixture，不冒称生产负载或整站原生灾备。stopped仅操作者声明，verify不是原子切换锁，私密完整快照须C核验ACL/磁盘和持续停写采用；真实生产/非作者签收、自动保留/订阅身份生命周期、举报/跨仓检索/全站跨通道通知/UI/Wiki和其它F域仍待。学校SSO排除；仅本地提交，不push/main/部署/启用/真实库操作，全B目标active；下方是历史时点。'
for name in ['docs/backend-b-current-status.md', 'docs/backend-b-completion-ledger.md', 'docs/backend-b-remaining-roadmap.md']: prepend(name, latest)
prepend('docs/plans/2026-11-10-b-full-completion.md', latest.replace('(backend-', '(../backend-').replace('(evidence/', '(../evidence/'))

prepend('docs/backend-ac-handoff.md', f'''## 2026-11-16 Discussions 受保护离线保留/导出/恢复候选（待非作者签收）

- **A：** [契约](backend-discussions-notification-retention.md)是受保护本地运维命令，不是新用户API/管理员收件箱；本人在线清理边界不变。保留策略可能显式删除未读、隐藏/失权记录；原文/历史/订阅保持。采用候选后revision变化须重新加载，旧事件不回填。无新UI、全站/邮件通知或非作者签收结论。
- **C：** `ops:discussions:retention plan/apply/verify`：完整私密before快照、选中ID-only导出、完整SHA确认、独立after.sqlite与receipt；verify核对原路径全表代际和精确推导结果，不自动覆盖/改名/切配置。stopped是声明不是检测，须保持全部讨论库写者停机至明确采用或放弃，核验受保护ACL/非静态/非Git目录、磁盘/负载与回退点。配置的DISCUSSIONS_DB_PATH即使flag关闭也进入managed-backup，基础启用则要求持久路径；schema4真实备份恢复单测已过，但不等于整站原生灾备或其它新域库全覆盖。生产feature批准清单未扩张，原预检仍fail closed；实际采用/生产签收PENDING。完整快照有私密正文，禁止随Git/公共渠道归档；恢复旧快照会恢复旧事件。
- **证据：** [回执](evidence/2026-11-16-discussions-notification-retention.md)，32新/959相关/2962全服务、类型构建/工作台4与十三链通过；新真实OAuth16组，8次真实撤权、28条隐藏/撤权收件通知的离线候选与新路径继续投递、{gets}次产品原生全GET/69条ID-only HTTP审计（离线另有receipt）。100000容量、SQL/ACK/receipt/WAL/伪造receipt/链接路径/真实CLI和schema4 managed恢复由service fixture验证。801冻结源码/4012旧证据原字节保全，91→92一个限定子项；不push/main/部署/生产启用/真实库操作，不等于完整F13/B。
''')

for name in ['docs/backend-discussions-notifications.md', 'docs/backend-discussions-notification-cleanup.md']:
    prepend(name, '> 2026-11-16后续：[受保护离线保留/导出/恢复候选](backend-discussions-notification-retention.md)及DISCUSSIONS_DB_PATH的managed-backup覆盖已新增代码，包含隐藏/失权记录的本地运维流程，但不开放在线admin收件箱或自动替换源库。下文“运维导出/恢复/备份整合尚缺”是本页原始验收时点；当前边界以新契约和[回执](evidence/2026-11-16-discussions-notification-retention.md)为准，真实停写采用/ACL/生产和非作者签收仍未完成。')

for name, row in [
    ('docs/backend-b-remaining-roadmap.md', '| F13 知识讨论 | Wiki历史正文/恢复/安全更名；独立讨论基础/治理/组织/搜索/作者恢复/标签/订阅持久通知/本人清理及[离线保留导出恢复候选](backend-discussions-notification-retention.md)已有后端，仍需举报/跨仓索引/批量移动/全站与跨通道可靠通知/UI | 讨论库managed-backup槽位已纳入；候选不原子替换源库，持续停写/ACL/磁盘负载/实际采用/非作者生产签收仍待，未批准新生产flag/整站灾备；不等于完整F13 |'),
    ('docs/plans/2026-11-10-b-full-completion.md', '| F13 | 受限Wiki；独立讨论基础/治理/组织/搜索/作者恢复/标签/持久通知/本人清理及[受保护保留导出恢复候选](../backend-discussions-notification-retention.md)，讨论库managed备份覆盖 | Wiki历史正文/恢复/安全更名；举报/跨仓索引/批量移动/全站跨通道可靠通知/UI；自动保留与订阅身份生命周期、实际ACL/持续停写采用/磁盘负载与非作者生产签收 | IN_PROGRESS：默认关闭；无原子文件采用锁/原生授权SQL审计跨库原子；生产feature批准未扩张，不等于整站备份或全B |')]:
    p = r / name; raw = p.read_bytes(); text = raw.decode('utf-8-sig').replace('\r\n', '\n'); lines = text.splitlines(); assert sum(line.startswith('| F13 ') for line in lines) == 1
    p.write_bytes(('\n'.join(row if line.startswith('| F13 ') else line for line in lines) + '\n').replace('\n', '\r\n' if b'\r\n' in raw else '\n').encode('utf8'))

with (r / 'docs/plans/2026-11-16-discussions-notification-retention.md').open('a', encoding='utf8') as f:
    f.write(f'\n## Execution result\n\nFrozen `{commit}`:32 new/959 related/2962 services,types/build/workbench4 and all13 native/OAuth chains passed;801 frozen sources/4012 old evidence raw bytes retained. [Receipt](../evidence/2026-11-16-discussions-notification-retention.md). New real OAuth16 groups,8 actual revocations,28 actually HTTP-created hidden/revoked notifications retained into verified candidate,{gets} native product GETs/zero writes,69 ID-only HTTP audits,separate operator receipt;source unchanged,explicit candidate new-path startup/continuing delivery/offline restore and flag-off behavior passed. Full100000/fault/forged receipt/WAL/CLI and real schema4 managed-backup restore are service fixtures,not OAuth load or full-site native disaster recovery. Original missing-module RED, first OAuth null-prototype mismatch and first frozen governance CSS preload lifecycle failure retained. Governance harness now waits login network-idle and closes all contexts before every offline stop, without clearing/filtering pageerrors; every final gate rerun after refreeze. Count91→92 ONE integrated operator recovery capability,not fullF13/B. No automatic source replacement;stopped is attestation,verify only current all-table generation,not a maintenance/adoption lock. Private ACL/disk/load/actual stop/adopt/non-author/production and all remaining F-domain requirements stay pending. No push/main/deployment/real configuration/database changes;school SSO excluded;goal active.\n')

receipt = f'''# Discussions 受保护通知保留/导出/恢复候选回执（2026-11-16）

## 范围与结论

- 基线 `a0fea90`、计划 `ebc8c7a`，冻结受测源码 `{commit}`。**32新专项、959相关、2962服务、TypeScript/构建与工作台4全部通过**。累计91→92个限定后端子项，非92完整包/完整F13/全B、非作者或生产签收。
- [契约](../backend-discussions-notification-retention.md) / [计划](../plans/2026-11-16-discussions-notification-retention.md) / [原始归档](discussions-notification-retention-20261116/README.md)。801份冻结源码、4012份旧证据逐字节保全，浏览器旧报告原字节恢复；探索不代替最终冻结验收。
- 十三条冻结链：原生4、新保留OAuth16、旧本人清理13、通知9、标签9、恢复8、搜索8、组织9、治理10、基础8、batch-plan9、fields9、Wiki7。[runs](discussions-notification-retention-20261116/runs.json) / [summary](discussions-notification-retention-20261116/summary.json)。

## 交付与实际验证

1. `ops:discussions:retention plan/apply/verify`：原库readOnly→一致完整before.sqlite与选中ID-only导出→全SHA确认→独立候选事务清理/revision仅+1→核对精确推导结果和原路径十一表代际。支持隐藏/失权/停用空间，严格 `< before`、read或明确all（含未读）；不扩张线上admin身份，不删正文/history/tags/answers/subscriptions/别仓。禁止原库自动DELETE/覆盖/改名/切配置。
2. 100000满额service fixture：包含没有当前身份会话的recipient4，完整候选清理后显式新路径启动，既有订阅继续给两收件人投递。严格cutoff/read/all、跨仓保全、错源路径、原库其它表/别仓变化、篡改候选并重算receipt摘要、零选择、重放、未知schema/FK/trigger、链接与硬链接、SQL/ACK/receipt失败全部验证。失败候选不得采用，不擅删现场；源库保持原状。
3. 真实CLI子进程的plan/apply/verify、参数失败与退出码；实际schema4数据通过managed-backup/restore到新路径后正文、订阅及清理状态保持。DISCUSSIONS_DB_PATH进入公共数据库清单：配置就覆盖，flag关闭也保留；基础启用则要求持久库，沿用路径/sidecar碰撞与SHA/quick_check。**没有批准此前未审查的生产flags；不是完整原生Gitea灾备验收。**
4. 新真实OAuth16组，原四scope、没有SQL业务种子：实际HTTP业务先隐藏主题、实际原生撤销收件人权限，关闭全部portal/context，再对28条实际通知导出/候选/verify；源库SHA不变、正文历史等旧行保全。显式候选新路径启动、重新授权本人读取、恢复可见性后继续双向真实投递；再停机备份新路径恢复，flag关闭期间旧业务仍投递，重开无旧事件复活。最终通知3条/回复31条、订阅2条；8次真实撤权、{gets}次产品原生API全GET、69条ID-only HTTP审计，页面错误为空、原生Issue/PR/refs保全。
5. 离线操作有独立[plan](discussions-notification-retention-20261116/retention-plan.json) / [选中元数据](discussions-notification-retention-20261116/retention-notifications.json) / [receipt](discussions-notification-retention-20261116/retention-receipt.json)，均仅来自隔离fixture；不冒称原生/HTTP审计。进程/端口与无强停旧服务见[清理回执](discussions-notification-retention-20261116/cleanup.json)。

## 原始失败与安全边界

- RED是缺失保留模块。首轮OAuth在旧space行保全断言遇到node:sqlite null-prototype对象与spread生成普通对象的原型差异；数据字段完全一致。改为完整JSON字段比较核验revision+1，没有放宽产品数据不变量。失败日志和completed=false探索报告保留。首轮冻结回归另在旧governance链捕获停止portal时浏览器仍预载CSS的页面错误；资产存在，修正login等待networkidle及每次停机先关闭全部context，保留原pageerror断言。原冻结日志/manifest与失败报告均保留，最终所有门禁基于重新冻结源码全部重跑，未复用旧绿灯。
- `--stopped`只是操作者声明，不检测进程或防重启。WAL单测刻意保留活跃但未提交写者，证明一致快照不包含未提交值，**不将它伪称停写检测**。verify仅证明当时原路径完整逻辑代际匹配，不提供原子文件切换或持续维护锁；C须停全部讨论写者直到采用/放弃。
- 受保护目录0700/文件0600不是Windows ACL/自定义静态根/特权路径交换防护证明。完整before.sqlite含私密正文，禁止提交Git或公开；归档只有隔离测试JSON与日志/摘要，没有数据库/env/ini/密码/session header。文本秘密模式扫描通过不是普遍秘密安全保证。
- 摘要是审核一致性，不是操作人/文件系统所有者的数字签名；候选实际投用后新的业务写会使旧receipt不再匹配“当前库”。回退旧快照会恢复旧通知；失败或过期必须新目录重新规划，不盲重放/自动补偿。

## 仍未完成

实际生产ACL/磁盘与负载、连续停写和真实采用窗口、完整站点原生灾备与其它新域持久库覆盖、非作者与生产签收仍待；没有自动淘汰调度/订阅身份清退、全站/邮件/跨通道投递或新UI。举报/跨仓检索/高级组织、Wiki与其它F域继续开发。学校SSO排除；仅本地提交，不push/main/部署/启用/真实库操作；全B目标保持active。

原字节/SHA、Git索引及文档链接复核见[SHA256SUMS](discussions-notification-retention-20261116/SHA256SUMS)与归档校验脚本。
'''
(r / 'docs/evidence/2026-11-16-discussions-notification-retention.md').write_text(receipt, encoding='utf8')
print('Updated four B ledgers/F13 matrices, A/C handoff, historical cross-references, plan and receipt')
