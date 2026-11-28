# Wiki fixed historical body and explicit restore implementation plan

> Use Code, brainstorming, writing-plans/executing-plans and security-auditor. The user requests direct continued development, not another approval interview or subagents. Native-only evidence is a prerequisite, not counted product delivery.

**Goal:** Deliver current-page historical正文 reading and explicit restoration as a new normal Wiki Git commit, not the known unsupported REST ref wrapper.

**Architecture:** Current native OAuth/repository/Wiki permission, exact grant and incarnation remain authority. Reuse isolated bare GitHTTP transport only, with caller identity and derived `.wiki.git` URL. Prove current native page/history and exact Git HEAD/tree/path/body correspondence; selected SHA must belong to that current page's complete bounded history. Restore one canonical file on the proved Wiki HEAD with a single exact-old-head lease and normal child, never reset/rename/delete, never use background owner credentials or arbitrary SHA/ref/path/URL. Private Wiki remains native truth; no second content database.

**Tech Stack:** Existing TypeScript/Fastify/node Git process helper; no dependencies, scopes or new UI. Dedicated default-disabled read and restore flags, dependent on existing Wiki/history and write policies; configurable absolute Git executable.

## 1. Real native prerequisite and red tests
- Disposable isolated Gitea: original read/write actors, advertised filtered Wiki upload-pack, HEAD discovery, exact old SHA fetch, canonical ASCII/percent-encoded Unicode `.md` file proof; ordinary writer normal child changes native page/history and preserves others/ordinary repository refs; real REST concurrent change rejects stale Git lease; private native revocation denies Git read.
- Preserve failures, including wrong raw-Unicode filename assumption; never widen to arbitrary paths or treat same-name content as historical proof.
- Add failing route/service/Git tests for actual historic read/restore, name/SHA/flags/strict body, privacy, budgets, actor/token/grant/repo/incarnation, allowed-current-page history, stale/race/uncertain/commit audit and other-file preservation.

## 2. Bounded current-page proof and history read
- Current page still exists and Wiki enabled/internal; use current complete history max100, current catalog max100 and text32768 bytes, raw UTF8/base64 checks. No deleted-page/arbitrary-commit recovery in this batch; reject missing/foreign/malformed selected SHA before Git object reads.
- HEAD discovered from authenticated fixed Wiki URL, validated branch ref/full nonzero40hex; no hardcoded main/master, client-chosen branch or credential-bearing URL. Require actual filter capability on Wiki URL, not normal repository.
- Fetch current head and selected SHA filtered depth1; exact commit/tree/object checks, canonical percent-encoded logicalName+'.md', regular file mode100644/100755 only, size before blob read; strict UTF8/control/size budget. Prove current file bytes equal native current body and last-modification SHA is a member of native per-page history, whole tree bounded and unchanged across observations. Do not execute source/attributes/hooks/submodules.
- Bind revision to exact actor/token/grant, repo ID/incarnation/unit/permissions, discovered Wiki ref/head/tree, current page/history and selected fixed blob/body. Recheck native identity/authority after awaits and final native/Git observation, discard loaded content on context change. Return only historical page/body/commit/current head proof and explicit nonAtomic/historyRetained metadata, not authors/emails/transport URLs.

## 3. Explicit restore write
- Dedicated POST restore: selected historical SHA, expected bound revision, confirm/nonAtomic/historyRetained acknowledgements; no arbitrary body, rename, path, ref or actor. Current nonarchived writer, unchanged supported original title/name, existing Unicode write gate for Unicode names.
- Recompute full proof before dispatch, no-op rejection, create exactly one normal child of proved Wiki HEAD, preserve current file mode/all other tree entries. Original author's identity is not impersonated; commit uses current authenticated writer with trusted native email, fixed server message.
- Once beforePush callback completes, one exact old-ref lease push; known stale/rejection409, dispatched ambiguous/network/post-check/audit/current permission mismatch503 unknown. No retry, rollback, reverse restore or compensating commit. Audit ID/hash only with actual attempted child SHA, no old/new body or credentials.
- Verify fixed current native page/body/new last commit, complete per-page history contains original and previous versions, other native summaries and full Git tree equal expected, normal repository Issue/PR/refs unchanged; final current authority/head observation.

## 4. Freeze, real product OAuth and delivery
- Real original-four-scope read/writer/peer sessions. Product read/restore must use real GitHTTP, no mocked responses/service fake writer or direct fixture file operations claimed as product delivery. ASCII, CRLF, Unicode with spaced title, repeated restore as new history, read denial, stale/cross-actor revision, actual concurrent REST and Git writers, actual pre/postdispatch revocation/downgrade, native disabled/archived behavior, no new UI.
- Deterministic service/Git tests for malformed native history/object/path/mode/size/encoding, budgets, two-pass context drift, SQL-free immutable historical bytes, audit/ACK faults; distinguish fixture seams from native evidence.
- Source freeze then all new/related/full services, types/build/workbench and native prerequisite/new OAuth/legacy Wiki Unicode lifecycle/history/base plus template Git/auto-PR compatibility as required. Preserve old evidence, browser report, failures and allowed raw log/JSON hashes, close only owned instances.
- Only after actual business acceptance, count one integrated historical-body/restore capability95->96, not API/tests/prerequisite separately; update five ledgers/current F13/AC contract. Local commits only, no push/main/deploy/production enablement. Full B remains active, all unrelated gaps retained.
