# Organization/team self-exit: native API path not available to ordinary members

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
