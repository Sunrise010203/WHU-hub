from pathlib import Path
import json,re
root=Path.cwd();home=root/'.runtime/b-completion/project-portfolio-20261115'
specs=[('oauth','project-portfolio-portal',6),('legacy-roadmap','project-roadmap-portal',7),('legacy-recurring','project-recurring-portal',6),('legacy-membership','project-membership-portal',7),('legacy-fields','project-custom-fields-portal',9),('legacy-mixed','project-combined-filters-portal',7),('legacy-saved','project-saved-views-portal',7),('legacy-formulas','project-formulas-portal',6),('legacy-defaults','project-defaults-portal',7),('legacy-required','project-required-portal',7)]
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
runs=[]
for label,report,count in specs:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(label+'.log'))).group(1)
 v=json.loads(read(root/'.runtime'/('phase2-isolated-'+instance)/(report+'.json')))
 assert v['completed'] and len(v['checks'])==count and not v.get('errors'),label
 runs.append({'name':label,'report':report,'instance':instance,'checks':count,'completed':True})
(home/'runs.json').write_text(json.dumps(runs,indent=2),encoding='utf-8')
source=json.loads(read(home/'source-manifest.json'));history=json.loads(read(home/'history.json'))
assert len(source['files'])==732 and len(history)==3039
headline='> 2026-11-15最新：[跨Project实时统一路线图](backend-project-portfolio.md)新增1限定能力，累计79子项（非79完整包/完整跨项目规划/F09/全B）。只读POST、明确1..5同仓或跨仓目标、公共UTC窗口和稳定UUID时间源，保持同Issue不同Project各自真实值与计数；全部目标先授权，两轮未筛及已筛完整观察比较、全目标原生/身份/三单元终检，最后同步SQL revision证明防末仓检查时首仓字段变化。100成员关系次数/完整未筛组合256KiB，零命中不藏错误/缺失/容量。54新专项、2242服务/838 Projects与列、类型构建/工作台4，冻结真实OAuth6及旧roadmap7/recurring6/membership7/fields9/mixed7/saved7/formulas6/defaults7/required7通过，[回执](evidence/2026-11-15-project-portfolio.md)保留初始失败及夹具修正。732源码/3039历史证据逐字保全；默认关闭依赖roadmap，无新库/scope/原生产品写/UI。两轮不是全局原子快照，原生ABA和最终观察后窗口仍在，无整体deadline/生产请求与并发容量承诺；依赖关键路径/保存统一路线图配置/全站发现、可靠事件/自动默认初始化/批量/燃尽/自动分配/通用自动化、真实无列验收/管理写及其它F域仍缺。仅本地提交不push/合main/部署/启用，学校SSO排除，A/C非作者及生产PENDING，全B保持active，下方保留历史时点。'
for name in ['docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']:
 p=root/name;s=p.read_text(encoding='utf-8-sig');head,tail=s.split('\n',1);addition=headline
 if '/plans/' in name:addition=addition.replace('](backend-','](../backend-').replace('](evidence/','](../evidence/')
 assert '累计79子项' not in s
 p.write_text(head+'\n\n'+addition+'\n'+tail,encoding='utf-8')
p=root/'docs/backend-ac-handoff.md';s=p.read_text(encoding='utf-8-sig');head,tail=s.split('\n',1)
addition='''## 2026-11-15 跨 Project 实时统一路线图（待非作者签收）

- **A：** [契约](backend-project-portfolio.md)。明确1..5目标与各自字段UUID，共用时间窗口而非按同名字段拼图；同Issue跨Project不合并，totalCards是完整成员关系次数而非去重卡数/匹配数。每组保留未排期/窗口外/必填缺失等真实状态，失败整请求拒绝；只读POST仍要Origin/CSRF，无新UI。54专项、真实OAuth6及旧链/工作台通过不代替A独立验收。
- **C：** WEB_PROJECTS_PORTFOLIO_ENABLED默认false，依赖roadmap及其原依赖；原四scope，每仓当前普通read，无新库/索引/worker或产品原生写。两轮最多五个完整Project链及逐目标终检大幅放大GET，新真实整链实测17926次原生GET（含登录/授权），末Project每次基线预览14次Project读取，不是单接口总请求预算。100关系/256KiB是拒绝边界，不是生产容量/并发/延迟承诺，无整体deadline；需独立限流/恢复/容量签收。最后同步SQL证明只防字段revision窗口，不使原生或撤权原子化。
- **范围：** 78→79只计一个限定能力，不按仓库/项目/API拆计。跨项目依赖/关键路径、保存路线图配置、全站发现/索引、其它F域和全B仍未完成。学校SSO排除；本批仅本地提交，不push/合main/部署/启用。[回执](evidence/2026-11-15-project-portfolio.md)。
'''
p.write_text(head+'\n\n'+addition+'\n'+tail,encoding='utf-8')
for name in ['roadmap','custom-fields','membership','recurring','required','saved-views']:
 p=root/('docs/backend-project-'+name+'.md');s=p.read_text(encoding='utf-8-sig');head,tail=s.split('\n',1)
 note='> 2026-11-15后续：[跨Project统一路线图](backend-project-portfolio.md)已接通明确同仓/跨仓多目标及本契约既有实时语义；54专项、真实OAuth6和受影响旧链通过，见[回执](evidence/2026-11-15-project-portfolio.md)。这是默认关闭、无新UI的只读聚合限定能力，不是完整跨项目规划/F09/全B；依赖/关键路径/保存路线图配置、原生最终观察后窗口、非作者与生产容量签收仍缺。以下为原契约及历史时点，不以本批替代。'
 p.write_text(head+'\n\n'+note+'\n'+tail,encoding='utf-8')
receipt='''# 跨Project实时统一路线图验证回执（2026-11-15）

- 基线 fcc43da；计划 9e7100c；冻结源码 **SOURCE**，分支 codex/b-project-portfolio-20261115。
- [契约](../backend-project-portfolio.md) / [计划](../plans/2026-11-15-project-portfolio.md) / [机器摘要](project-portfolio-20261115/summary.json) / [SHA256](project-portfolio-20261115/SHA256SUMS)。
- 54新专项；全服务2242/2242；Projects与列838/838；tsc/build；既有工作台4/4。732份冻结源码、3039份历史证据逐字不变，根browser-tests报告原字节恢复。
- 新真实四scope OAuth6组，另9条真实旧链（roadmap7、recurring6、membership7、fields9、mixed7、saved7、formulas6、defaults7、required7）。每条使用独立隔离Gitea；OAuth期间不重建dist，最终只验证本批实例/测试端口关闭，不停止旧服务。

## 实际能力证据

新链真实两私仓/三个Project：同仓相同Issue在两个Project使用不同字段/计划值；另一仓手动迭代、同仓循环迭代和日期源共用UTC轴；普通read、真实PR Issue alias、不同目标顺序和native/custom/mixed查询。全部目标预授权失败前无首仓卡片读取；后仓目录读中实际改首仓schema/标题/成员，零命中仍拒绝。第二轮后仓及最后原生Project检查时通过真实门户API修改首仓SQL值，最终同步证明实际拒绝；末轮真实撤首仓read或关闭PR单元同样拒绝。读取SQL前后相同，开关关闭/重启保留值和旧视图，新整链17926次原生请求含登录/授权，全部GET、refs不变；不是单接口请求预算。没有mock返回或业务SQL种值。

单元夹具另覆盖5目标、真实无列形状、100/101成员关系边界及两个单组各自合法而组合超过256KiB（零命中也拒绝）。真实新链小样本5成员关系不等于生产容量或真实无列状态验收；旧完整成员链继续覆盖22成员。

## 保留失败，不倒填全绿

1. 初始39项：1绿38红（接口尚未存在；一项404拒绝样例刚好满足状态预期，非能力已具备）。
2. 首版38/39：匿名POST先经过既有CSRF钩子，测试原先期望401但实际403；补充真实匿名会话及其正确CSRF后验证401，不改产品安全钩子。
3. 扩展47/48：容量夹具把仅属于Project4的新Issue同时放入Project9列，正确触发PROJECT_MEMBERSHIP_CHANGED；改为新成员合法未放列关系，实际总数101。另首次tsc两处entries隐式any，补最小显式类型。
4. 修正后48/48，再补各类型关闭/必填/5目标，最终54/54。首个真实链5组后在退出检查失败：退出前CSRF仍在使用，实际403而非预期401。只修验证脚本，同时验证旧CSRF403和刷新匿名CSRF后401；保留失败实例报告，再冻结源码并重跑54专项/全服务/Projects/类型构建/工作台与新真实链。新真实链及9条旧链最终全部通过。
5. 旧链编排脚本首次启动使用只读PowerShell HOME变量，未启动测试即失败；忽略目录内变量改名为batch后正常串行验证，无产品修改。

## 未交付与计数

仅78→79一个限定能力，不是完整包/完整F09/全B。新功能独立默认关闭，无新库/scope/原生写/UI。无全局原子快照或原子撤权，原生ABA和某目标最后观察之后的窗口仍在；SQL证明不是原生CAS。无整体deadline/生产请求与并发容量承诺，A/C非作者/生产PENDING。依赖关键路径/保存路线图配置/全站索引、自动默认初始化/可靠事件/批量/自动分配/燃尽/通用自动化、真实无列验收与管理写及其它F域仍缺。学校SSO排除。仅本地提交，未push、未合main、未部署启用；长期全B目标保持active。
'''.replace('SOURCE',source['testedSourceCommit'])
(root/'docs/evidence/2026-11-15-project-portfolio.md').write_text(receipt,encoding='utf-8')
print('Updated authoritative entries, ledger, full plan, A/C handoff and contracts after all real runs passed')
