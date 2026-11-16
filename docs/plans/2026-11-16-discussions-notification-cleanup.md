# Discussion notification cleanup Implementation Plan

**Goal:** Let a current reader explicitly delete 1–100 selected, currently visible own notification rows atomically, freeing retained-recipient capacity without deleting content or other recipients' copies.

**Architecture:** Reuse schema4, the notification flag, the existing BEGIN IMMEDIATE/shared revision CAS and native authorization gates. POST `/api/portal/v1/repos/:id/discussions/notifications/delete` accepts exactly `{revision,notificationIds}`. Validate a nonempty distinct UUIDv4 array of at most100; validate every selected row against the same own-recipient/current-visible predicate as inbox before any DELETE. Return `{revision,deletedNotificationIds}` in selection order. Never auto-prune, act for another recipient, expose hidden counts, or fan out deletion events.

**Tech Stack:** Existing TypeScript, Fastify, node:sqlite, original OAuth scopes and isolated Gitea harness; no dependencies, migration, new flags or UI.

## Decisions and assumptions

- User asked to continue implementing B directly, without another proposal/approval cycle. Work remains local and isolated; school SSO excluded. No delegation, push/main, deployment, production enablement or real database operations.
- Prefer explicit selected deletion over automatic age-based retention (unrequested silent data loss) or admin inbox management (privacy boundary change). Deletion is irreversible for selected notification copies, not content/subscriptions/history; the API requires an explicit choice and fresh revision. Test only isolated fixtures. Repeating with a refreshed revision yields404; stale revision yields409. No durable HTTP idempotency or undo.
- Any missing, foreign, cross-space or currently hidden selection yields404 for the whole operation with no partial results. Admin has no bypass. Read and unread notifications can be explicitly selected. Hidden-topic/reply/parent-tree behavior exactly matches inbox. Visible locked/closed/archived-category notifications remain deletable; archived repository POST and disabled discussion space remain denied as before.
- One committed batch increments shared revision exactly once, affects only selected current recipient rows, retains other copies of shared event IDs, and emits only an ID audit. DELETE/revision failures roll back all rows. COMMIT acknowledgement loss or postcommit native/audit failure reports503 unknown, never retry/compensate. Final current native authorization remains nontransactional with local SQL (ABA/final window retained).
- Personal deletion is partial quota recovery only: inaccessible/hidden/orphan-recipient records cannot be administratively purged here. Export, administrative retention/quota recovery, global/cross-channel delivery and production operational approval remain missing. Do not claim this removes the entire production capacity blocker.

## Execution and verification

1. Write `server/discussions-notification-cleanup.test.ts` RED for missing route and store action. Preserve failing log in a new runtime directory; do not overwrite earlier evidence.
2. Modify only `server/discussions-notifications.ts`, `server/independent-discussions.ts`, `server/independent-discussion-routes.ts`, `shared/independent-discussions.ts`: extend command/parser/dispatch/result; prevalidate every row, then scoped prepared DELETEs inside existing transaction.
3. Expand tests: strict shape/IDs/bounds; shared event-recipient isolation and admin; hidden trees and all-or-nothing; CAS; SQL second-delete/revision failure and COMMIT ACK; exact100 and capacity100000 cleanup->new fanout; flag-off/restart/offline backup recovery; pre/post actor/token/grant/repo/native await/audit changes and security middleware.
4. Extend the existing real notification OAuth verifier with an opt-in cleanup mode and dedicated runner flag. Preserve old mode behavior and run both. Verify actual owner/member OAuth, selected read/unread deletion, unknown/mixed requests, hidden-tree/admin isolation, real pre/post revoke, same-event other-recipient survival, concurrent change409, restart/restore/flag-off preservation and native GET-only/no page errors. No seeded production business rows.
5. Freeze committed source; run new/related/all service tests, TypeScript/build, workbench and native/new+legacy notification OAuth checks. Archive raw logs/reports, hashes and cleanup status, retaining all old evidence byte-for-byte. Update contract and four B ledgers only to the extent verified; cumulative90 does not advance until acceptance is complete. Full B goal remains active.
