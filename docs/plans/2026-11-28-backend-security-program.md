# Backend Security Program Implementation Plan

> **For Codex:** Execute one narrowly scoped defensive batch at a time in the attached worktree. Authorization is continuous within the limits below.

**Goal:** Review six backend security boundaries, fix confirmed in-scope risks, and leave verifiable acceptance and a residual-risk register.

**Architecture:** Start at `fe33513`; retain the previous local session/OAuth, static-file, and upstream response evidence. Prefer existing gates and shared policies over new interfaces. Use synthetic configuration, approved test fixtures and bounded local regression tests only.

**Tech stack:** Node.js, TypeScript, Fastify, SQLite, Gitea, Node test runner.

| Boundary | Baseline / checkpoints | Pending review |
|---|---|---|
| Request admission and availability | Nov 26 entry hardening; Nov 27 bounded upstream response | Public ingress, request limits, proxy assumptions |
| Authentication, sessions, object authorization | Nov 26 session allocation, OAuth attempt binding and shared revocation regression | Representative access checks and fail-closed behavior |
| Static files, downloads and Pages | Nov 26 portal static guards and download controls | Separate Pages authorization and static response boundary |
| Upstream and secret exposure | Nov 27 explicit redirect policy, body bounds/cancellation | Remaining external providers, configuration/credential separation |
| Webhook and internal automation | Existing per-repository signatures, queue bounds and status publication checks | Replay/idempotency, runtime credential and allowlist gates |
| Dependencies and production configuration | Existing lockfile and production preflight | Preflight/runtime parity, dependency advisory status and remaining deployment checks |

## Batch 1: Automation startup and preflight parity

- [x] Add synthetic disabled/enabled controls and reject runtime-invalid token, secret and allowlist settings without echoing them.
- [x] Run the preflight suite against the original code; `preflight-red.log` records the expected failure.
- [x] Reuse the now-pure runtime validator in preflight; preserve dedicated-mount enforcement and reject empty allowlist segments at both gates.
- [x] Preflight/security/store/operations targeted regression passes 31/31.

## Batch 2: Public Pages authorization work budget

- [x] Add a deferred-verifier regression for the shared public GET/HEAD capacity; retained `pages-capacity-red.log` records the expected failure.
- [x] Set a fixed per-listener limit of 16 concurrent fresh eligibility checks; on overload return 503/no-store with `Retry-After: 1`, without stale authorization or an internal queue. Pages/static targeted regression passes 48/48.
- [x] Pages authorization/publication and static portal regression passed; combined checkpoint `npm test` passed 4514/4514 before batch 4.

## Batch 3: Idempotent processing of authenticated webhook jobs

- [x] Add a synthetic store-level completed-job/restart test; `webhook-store-red.log` records that duplicate content was not deduplicated.
- [x] Look up signed-body digest in the same repository after delivery-ID validation; use a non-unique index compatible with historical duplicate rows, without persisting aliases or raw bodies.
- [x] Queue/webhook/SQL regressions pass 22/22. Ignored events are not deduped, and the change does not sign the transport headers.

## Batch 4: Production credential separation

- [x] Add synthetic cross-role reuse cases and a correct distinct-credentials control; `secret-separation-red.log` records the expected failure.
- [x] Add an exact effective-value uniqueness check for configured secrets, preserving existing role-specific validation and nonsecret output. The AI key uses the same trim as its runtime loader. Preflight/operations/backup regression passes 21/21.
- [x] Run final verification. `npm test` 4515/4515, production build passed, isolated Gitea OAuth/Pages 8/8 and Pages browser 3/3. Campus browser 5/7: the two frontend failures also occur on unchanged baseline `fe33513` with the same missing controls.

## Program exit

All six rows have explicit review scope, evidence and residual risks; confirmed in-scope high-risk issues are fixed and verified; final `npm test` and `npm run build` pass. Keep tests proportional to the changes, and keep raw evidence under ignored `.runtime/`. A checkpoint does not complete the program. Track deployment-only items separately; no dependency changes, OAuth scope expansion, production data, push, merge or deployment. No exploit development, live probing, or offensive automation.
