# Discussions private reporting workflow implementation plan

> Use Code, brainstorming, writing-plans/executing-plans and security-auditor in this worktree. The user has requested direct continued development without repeated design approval or subagents.

**Goal:** Deliver the missing independent Discussions report submission, reporter-only lookup, administrator triage queue and durable resolution/reopening history, without replacing the scope with a read-only prerequisite.

**Architecture:** Add schema5 reports and report-events tables inside the existing dedicated Discussions SQLite. Current native identity/repository/incarnation remains authority; shared space revision CAS, report row/event insertion and transition commit together. Separate default-disabled API flag requires governance. Old schemas require stopped writers, consistent offline backup and explicit upgrade; closing the flag preserves v5 rows and existing notification recording. Reuse route authorization/CSRF/no-store/unknown-result patterns, not Issue reports or untrusted source execution.

**Tech:** TypeScript/Fastify, existing node:sqlite, no new dependencies/scopes/database/UI or native product writes.

## 1. Schema and validated commands (RED then green)
- Add shared report/status/reason/list/detail/event types. Commands: visible topic/reply report with revision/reason/detail; admin transition with revision/status/note. Reject extra keys, forged reporter/reviewer/timestamps, invalid UUID/types/controls and overbudget text.
- Reasons spam/abuse/off-topic/other; statuses pending/reviewing/resolved/dismissed. Start pending; pending/reviewing may move to another active or terminal state; terminal may reopen to reviewing only. No-op422 and invalid transition409.
- Strict report target composite foreign keys; nullable reply identifies topic target. Store reported contentVersion and submitted reason/detail, not title/body/history snapshots. Immutable submission. Initial pending event and each status event have ID/actor/time/revision and sequential version; reviewer notes private.
- At most one active report per reporter/target, 100 active per reporter/space, 10000 retained reports/space,50 events/report,32MiB report detail+event note bytes/space. Entire write rejects on capacity/SQL/CAS failure; no pruning or partial reports.

## 2. Business reads, writes and privacy
- Read member may report currently visible topic/root/second-level reply, including locked/closed/archived category content; archived repository remains read-only. Hidden topic/reply/parent tree and foreign/missing targets404, even for admin through normal submission.
- Own list/detail includes own submitted fields/status/target IDs/version/times only, remains readable after target hidden without re-exposing target content. Admin cannot inspect others via own endpoints. Explicit admin moderation queue/detail includes reporter IDs and event notes, including reports on hidden targets; does not copy target content. Real totals,20/page, optional exact status filter, stable order.
- Explicit admin transition does not alter target visibility, body, history, reply tree, accepted answer, tags or notifications; no automatic target-author notification and no reporter-private data in ordinary discussion DTOs.
- ID/status-only HTTP audit; report reason/detail/note never included. Route rechecks initial identity object/token/grant/repo/admin after each native await; final revision proof discards stale loaded reads. SQL commit or subsequent audit/current permission uncertainty503, no retry/rollback/compensation.

## 3. Migration and existing integration
- Constructor accepts exact schema1..5 table sets, upgrades through2/3/4 before5 only with new flag and explicit upgrade for existing DB; no implicit migration or rolling old binary. Flag off v5 preserves all reporting data and ordinary behavior. Change schema4 equality guards to>=4 where needed so existing subscriptions continue recording.
- Extend offline notification-retention validation/generation to exact v4/v5 tables; reports/events are included in full generation and are never retention-delete targets. Source/candidate report mutation must reject adoption. Managed backup/restoration must include the whole v5 DB and preserve private report history.

## 4. Verification and delivery
- Unit/store/HTTP/authority tests: all transitions/reopen, hidden/cross-target/privacy, pagination/capacity, two-connection and HTTP concurrent CAS, SQL/migration/commit-ACK/audit faults, old-schema preservation/flag-off notifications, protected retention/managed backup v5 preservation.
- New real OAuth isolated harness: owner/admin and ordinary read members with original four scopes; real HTTP-created topic/reply/report/triage rows, explicit admin promotion, actual precommit/postcommit revoke, terminal read downgrade, same-revision race, hidden target isolation, no native REST mutation, unchanged Issue/PR/refs. Offline4->5 consistent backup/upgrade and restore to new path; default-disabled restart compatibility. No mocked response or prefilled business rows as real acceptance.
- Freeze source; run new/related/full services, types/build/workbench and existing Discussions/notification-retention/managed paths. Preserve old evidence and all failed attempts, raw logs/hashes and only allowed artifacts. Stop only owned fixtures. Count one workflow only after real acceptance; local commits only, no push/main/deploy/production flag approval. Whole B goal remains active.
