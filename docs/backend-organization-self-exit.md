# Organization/team self-exit: native API path not available to ordinary members

> 2026-11-26后续：新隔离clean原生03f14c2/0048已修复共享成员删除事务的陈旧最后owner判定；3条真实RED转绿、18完整原生包/4474门户/类型/build/26相关浏览器通过。新binary实际Web/Git/并发双owner/重启及原四scope OAuth权限/会话相邻链已有证据，清理器重复回执exit1与独立只读收口exit0分别保留。[修复证据与限制](evidence/2026-11-26-r04-last-owner-guard.md)。未新增门户自退出接口/功能，REST普通成员403不变，完整R04.2仍IN_PROGRESS；下文未修复描述属于前一候选历史。

> 2026-11-26接续已完成真实等价路径调查：当前冻结ec26962的普通成员原生Web团队/组织退出、真实Git权限变化及重启已证，REST403仍保留，不把Web路径冒充门户OAuth交付。进一步确定性服务交错暴露最后owner陈旧预读可删至0的有效RED，**未修复前不签安全自退出或完整R04.2**；[当前证据与边界](evidence/2026-11-26-r04-governance-discovery.md)。下文为11-16历史API调查，不再解读为所有原生路径均不可用。

> 2026-11-16最终冻结6组原生门禁复验，普通成员team/org自退出仍403，未交付/未计数。[原始证据与失败记录](evidence/2026-11-16-release-asset-delete.md)。不扩张本页结论为所有原生/上游替代均不可能。

2026-11-16 investigation, **not a delivered self-exit feature and not a capability-count increment**. [Plan](plans/2026-11-16-organization-self-exit.md). No new product routes/UI/scopes or privileged background account.

Fresh isolated native fixture, two private teams, one ordinary direct member in both; previously-approved exact organization-write profile (scoped PAT, **not real OAuth product acceptance**):

| Native DELETE | Actual status | Verified state afterward |
| --- | --- | --- |
| Ordinary member removes self from one team | 403 | Both team memberships and organization membership unchanged |
| Ordinary member removes self from organization | 403 | Both teams and organization unchanged |
| Same actor with original read:organization grant, either path | 403 | No membership change |
| Sole owner removes self from Owners team / organization | 500 / 500 | Owner still present in this fixture; do not treat native500 as a safe production refusal or retry instruction |
| Member explicitly promoted to additional owner, then removes self from organization | 204 | Own organization and all team memberships removed; original owner retained |

The ordinary-member paths are **NO_GO for this installed native API**. Promoting the member, impersonating an owner, storing privileged credentials, or substituting an owner-approved removal request would alter the required authorization or user-visible outcome; none was implemented. Existing owner-managed removal remains independent and unchanged.

This does not establish that every equivalent native web route or an upstream change is impossible. Full ordinary-member self-exit, owner lifecycle/last-owner safety and inherited/effective permission behavior remain F14 work; school SSO is not a dependency or an excuse to exclude them. A Gitea web-session action cannot be silently represented as an OAuth REST feature.

The initial gate incorrectly expected the shared product adapter to preserve raw403 in `upstreamStatus`; it intentionally maps403 to private404. The corrected native probe uses bounded, fixed-origin raw HTTP and records actual statuses. Keep both logs and the incomplete report; product error mapping was not changed. Repro: `npx tsx scripts/verify-collaboration.ts --organization-self-exit-gate` creates only a new fictional instance. No real configuration/database or existing service was modified.
