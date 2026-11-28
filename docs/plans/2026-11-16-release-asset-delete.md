# Release attachment deletion implementation plan

**Goal:** Complete explicit deletion of one existing draft or published Release attachment, including full target confirmation, current authorization and unknown-result recovery semantics; not attachment replacement or secure erasure.

**Architecture:** Reuse the existing complete bounded Release/attachment snapshot and native authority. A new independent default-off flag exposes self-contained management and confirmation routes. Bind the revision to actor/token/exact grant, deletion intent, repository/Release/asset IDs and complete snapshot. After two consistent preflight reads and final access checks, dispatch exactly one fixed native DELETE and verify only that selected attachment disappeared while peers/Release/tag remain unchanged. Native has no assumed CAS: postdispatch errors are uncertain and never retried/compensated. No metadata GET is falsely claimed to verify all attachment bytes or erase backups.

**Tech Stack:** Existing TypeScript/Fastify/Gitea native routes, no DB/dependency/scope/UI. User requested continued implementation, not repeated plan approval. No actual production config/data changes, push/main/deployment; school SSO excluded.

## Reviewed alternatives and risks

- Delete one selected stable ID, not rename-to-hidden, same-name upload, or delete/recreate replacement. The latter change semantics and may leave data accessible or destroy identity. Attachment replacement remains explicitly separate.
- A dedicated target-bound delete revision prevents reusing a rename/upload preview or another asset's deletion confirmation. Require `confirm:true`, `nonAtomic:true`, `irreversible:true`; do not infer destructive consent from knowing an asset ID.
- Last preflight cannot lock native state, visibility, permissions, tag or bytes. A concurrent writer may change an attachment before DELETE or re-add another attachment afterward. Snapshot verification detects some outcomes, not all ABA/races. Normal success is observed deletion of an ID, not proof that the bytes observed earlier were frozen or globally destroyed.

## Execution and acceptance

1. Native gate: new isolated fixture, read403/nonadmin writer, draft/published deletion, wrong repo/Release404, wrong If-Match behavior, repeat, direct UUID lookup after deletion, archive/unit/revoke and unchanged peers/Release/refs. Record raw statuses; retain original failures. Native-only is not product acceptance.
2. RED tests for unavailable delete routes/functions; implement minimal shared types, `server/release-assets.ts`, `server/release-routes.ts`, `.env.example`. New `WEB_RELEASE_ASSET_DELETE_ENABLED=false` depends on existing Release and asset-read flags, never enables upload/rename/Release manage. No new production flag approval.
3. Service/HTTP tests: full target-bound revision and intent isolation, complete100/overflow, malformed/foreign IDs and metadata, permission/draft/archive/unit/session/credential changes, strict body/query/HEAD/CSRF/maintenance; DELETE status/transport/ack/verification/audit failures stay unknown after exactly one dispatch; no compensation. Verify peers/Release/tag preservation and no product byte downloads.
4. Fresh real OAuth product gate with original exact four scopes, actual native downgrade/revoke, both draft and published routes, old preview rejection and independent readback of uncertain outcomes, ID-only audit and no pageerrors/native Issue/PR/ref mutation. Freeze and run relevant old upload/rename/assets/management regressions, full services/types/build/workbench; archive hashes/raw bytes/cleanup and update F18 ledgers/A-C contract. Count only accepted deletion capability; full B remains active.

## Execution result

Frozen `6a00611a802b10b5463177d2d65e3dfa07514401`:18new/181related/2980services/types/build/workbench4/eight native-OAuth chains PASS,805sources/4113old evidence raw-byte retained. Real OAuth6groups,3actual revocations,2acknowledged audited DELETEs+1actually deleted then revoked uncertain503,preflight revoke zero DELETE,independent owner readback,all peers/Release/tag/Issue/PR/refs preserved. 2934 product native requests,no product byte reads. Initial RED and nested repository stats oracle failure retained; projection now tests exact PR content and endpoint identity/ref/SHA rather than mutable repo counters/timestamps.92→93ONE capability,not fullF18/B. No push/main/deployment/production approval/real config or DB changes. [Receipt](../evidence/2026-11-16-release-asset-delete.md). Whole-B active,school SSO excluded.
