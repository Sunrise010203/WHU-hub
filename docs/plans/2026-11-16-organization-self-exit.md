# Organization and team self-exit implementation plan

**Goal:** Complete the missing F14 self-exit lifecycle using current native membership authority, without granting ordinary members owner powers or introducing school identity dependencies.

**Architecture:** Gate-first investigation of the installed native server's self-removal endpoints with the already-approved organization write grant. If native permits self-exit, add explicit self-only preview/confirmation routes bound to stable actor, credentials, organization/team IDs and current membership. Never accept another member login, impersonate an owner, or infer loss of all repository access from team removal. Native authorization remains authoritative; no CAS or distributed revocation guarantee is invented. If a path is denied, retain that evidence and evaluate a genuinely equivalent native route rather than presenting an owner request as self-exit.

**Tech Stack:** Existing TypeScript/Fastify/Gitea adapter and fresh isolated native fixture. No new scopes, dependencies, production flags, credentials, database, UI, production operations or deployment. School SSO excluded. User requested direct continued development, so design review and alternatives are recorded here rather than requesting another approval round. Previous turn completed retention acceptance (92 limited items), not whole B.

## Design review

- Prefer native self-removal to a second membership store. Rejected alternatives: using owner credentials in the background (privilege escalation), or calling an invitation/removal request complete self-exit (different end state).
- Native organization/team API permissions and last-owner safeguards must be measured first, not assumed from endpoint names or existing owner-removal code. A scoped PAT gate is native evidence only; eventual product acceptance requires real OAuth and HTTP routes.
- Organization exit can remove multiple team memberships; team exit may also remove organization membership when no other membership remains. Existing independent repository grants may survive. Confirmation must describe the actual operation, not promise global access revocation.
- Preflight and postflight observations are not native CAS. Any exception after dispatch must be uncertain, never retried or compensated automatically. Identity binding includes actor ID/login, token and exact sorted supported grant. Owner/last-owner behavior must be proven rather than silently reducing the feature to nonowners.

## Execution

1. Add a dedicated native gate and dispatch switch in `scripts/verify-collaboration.ts`. Use new fictional organizations/teams/repositories; record only IDs, statuses and permission outcomes, never tokens or passwords. Verify member self-exit, read-grant denial, nonmember/cross-target behavior, multiple/last-team effects, owner/last-owner behavior and unchanged repository content/refs. Run the gate; preserve failures and classify each native path GO/NO_GO.
2. For proven paths, write failing service tests before minimal self-only implementation and strict routes. Validate exact body/query, actor/credential/grant changes, stable org/team identity and membership observations, all denial and unknown-result boundaries. No weakening of existing owner management.
3. Add real OAuth product acceptance against a fresh native instance: exact previously-approved grant, CSRF/Origin/maintenance/HEAD/input checks, ordinary member self-exit, native permission loss and independent grant preservation, unknown-result and session lifecycle checks. Do not use mocked responses or SQL-seeded membership as OAuth proof.
4. Freeze code, run new/related/full services, types/build, existing workbench and relevant old management/organizations/notification gates. Archive failure/final logs and raw-byte/hash proof, close only owned fixture processes, update current status/F14 matrices and A/C contract with exact tested scope. Count only accepted capability, not a rejected route or native-only probe. Keep whole-B active, no push/main/production changes.

## Execution result

Native6groups completed and rerun at the same final source freeze. Ordinary member with existing write grant receives403 for team/org self-exit; read grant also403; last owner500 with membership retained in fixture; second owner204. Native API path NO_GO,not product delivery/count. Initial product-adapter403 mapping error preserved and raw fixed-origin bounded probe corrected without altering product mapping. No privilege escalation or owner-removal-request substitution. Equivalent native/upstream alternatives not exhausted;F14 stays incomplete. [Receipt](../evidence/2026-11-16-release-asset-delete.md). Whole-B active,school SSO excluded.
