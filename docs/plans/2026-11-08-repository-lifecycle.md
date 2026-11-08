# Repository lifecycle completion plan

## Assumptions and decisions

The request concerns B's repository lifecycle backend, not A's UI or unrelated Agent/campus work. Work proceeds without intermediate approval as requested. Gitea remains authoritative; no existing repository is deleted or transferred during development.

* Import uses native Git migration (history/branches/tags, not a text snapshot). Public HTTPS sources only, no embedded credentials, with an operator allowlist and independently enforced native migration/egress policy. Native jobs/size/time/storage limits are deployment prerequisites, not guarantees supplied by a checkbox or a DNS precheck.
* Templates use native template marking/generation, current source read permission, private destinations, and never copy hooks/webhooks. They copy the native default-branch template, not an immutable-SHA history clone.
* Transfer is the actual native ownership lifecycle, including recipient acceptance/rejection. No administrator impersonation or organization write-scope expansion.
* Ordinary deletion means an explicitly named **recoverable portal recycle bin**: rename + private + archive the same native repository, retain its ID and all collaboration data, block normal portal access, and restore it explicitly. This is not permanent native deletion or revocation of all native collaborator access. Recovery defaults to private, so restoration never silently republishes coursework.
* Permanent deletion is separately confirmed and irreversible through the product. Native Gitea has no undelete API. Whole-instance offline backup/restore remains the disaster-recovery strategy; never claim a Git bundle restores Issues/PRs/attachments.
* Use a durable SQLite operation journal, idempotency UUIDs and per-resource pending-operation locks. Native metadata has no CAS; double reads detect observed races but cannot exclude external/native writers. Unknown write outcomes are never automatically retried or compensated; explicit read-only reconciliation must prove the observed outcome.
* New features default off. Default-disabled is not production acceptance. Existing production environment files and other roles' edits remain untouched.

## Execution and verification

1. Native capability probes on freshly created fictional fixtures → verify template generation, transfer pending/accept/reject, archived rename/restore and permanent delete semantics.
2. Shared contracts, durable journal, source/identity/confirmation validation → negative tests and restart/concurrency tests.
3. Lifecycle services and routes → owner/recipient/current OAuth permissions, Origin/CSRF, maintenance, no-store, unknown-response and no-retry tests.
4. Real native and browser-OAuth tests → verify Git refs and binary blobs, Issue/PR/comments/releases/members survive recycle/restore; delete only disposable fixtures.
5. Clean selected-source typecheck/build/backend/browser regression → record evidence and exact boundaries; preserve all concurrent workspace changes. Update API/ledger to distinguish implementation, integration and deployment.

## Alternatives rejected

Hard-delete followed by Git-only restore loses collaboration data. Admin-only database surgery conflicts with least privilege and live Gitea consistency. Arbitrary user migration URLs protected only by a portal DNS check are not SSRF-safe. Archival alone must not be relabeled deletion; the recycle bin includes durable identity, normal-access exclusion, rename, private state, explicit recovery and separate irreversible purge.
