# Native suggestion publication — Batch 3 execution detail / ADR

**Status:** core and native API locally implemented under the approved native-thread plan; no deployed or portal capability is enabled. Complete Batch 3 acceptance remains in progress. This is a refinement, not a replacement acceptance goal.

## Decision

Keep structured suggestions separate from Markdown. An immutable suggestion belongs to one submitted managed comment, its content version, and the thread's immutable new-side source head/blob/range. Creating it consumes a thread revision. Any later thread change invalidates that suggestion; old-side suggestions are rejected, not mapped onto the source branch. Replacement is an explicit UTF-8 byte string (empty means delete the selected complete lines). Preserve unselected bytes including CRLF and missing final newline. Limit replacement to 64 KiB and resulting text to 8 MiB; reject binary, symlink and nonliteral paths, invalid UTF-8 and no-op replacements.

Prepare one single-parent commit in an isolated temporary Git repository using native commit signing and pushing environment. Persist an immutable publication intent containing actor, source repository, exact old/new head, result tree/blob, and a cryptographically random ownership token included in the generated commit message. Reserve the thread using revision CAS and a durable active-intent ID. Existing versioned edit/delete/reply/resolve operations cannot advance a reserved thread. Commit the intent before invoking Git; never hold a DB transaction across receive-pack.

Publish exactly once with `--force-with-lease=refs/heads/<source>:<full old head>`, an explicit candidate-to-source refspec and native hooks. The candidate must be a direct child of the expected head, so this is an exact-head fast-forward, never a force rewrite. Recheck current actor, PR selection/state, both repositories, source Code write, branch protection, fixed source blob, current internal/base/source refs and reservation immediately before publication. Native receive hooks remain authoritative for permission/protection changes after that check; DB selection and external Git publication cannot be made one atomic transaction.

Only a definitive Git rejection or a failure before invoking Git may finalize REJECTED and release the reservation. Generic transport/process failure or DB receipt failure remains PUBLISHING/unknown and keeps the reservation. Recovery is read-only with respect to Git: require the exact recorded candidate with the ownership token, exact parent/tree/result blob and reachability from the recorded source branch before finalizing APPLIED. Object existence alone, a similar commit, old head still current, elapsed time and a missing ref are not evidence of nonpublication. Never retry a push or compensate by moving refs. Terminal DB completion and reservation release are one transaction. Recovery requires current read access to the current and original source repositories; it does not require an open PR or grant permission to publish again. Pending intents block issue and involved-repository deletion so evidence is not discarded.

## Alternatives and boundaries

- Reuse `ChangeRepoFiles` directly: rejected because it publishes before a durable intent and its general update path does not provide the needed exact-head/ownership recovery contract.
- Infer suggestions from fenced Markdown or remap old ranges: rejected because display content and guessed ranges cannot authorize source mutation.
- Automatically retry or mark failure when the branch is old again: rejected because a successful push followed by a reset is indistinguishable without stronger evidence.
- A distributed DB/Git transaction or generic job framework: unnecessary and unavailable. A narrow durable state machine is sufficient but intentionally leaves unverifiable outcomes for manual reconciliation.

## Ordered verification

1. Native model schema RED; add migration 361, immutable suggestion/intent records, revision reservation and terminal CAS. Test stale/cross-thread/tombstone rejection, rollback, concurrent reservation, terminal idempotence, legacy guards, deletion protection and migration preservation/repeat application.
2. Native fixed-object service and exact-lease publisher. Test byte-accurate multiline edits/deletion/CRLF/EOF/literal paths, source write/protection, stale refs/selection/version, no arbitrary Markdown/code execution, two real Git publishers and immutable anchors.
3. Durable recovery tests for rejected push, post-publication receipt failure, response loss and actual process restart. Do not describe in-process tests as restart/OAuth acceptance.
4. Only after the core is verified: strict native API/OpenAPI, separately default-off portal, real non-admin four-scope OAuth and full contribution/adjacent chain. These remain required for R01.3 VERIFIED.
5. Run affected packages, fmt, Linux lint, matching clean build/hook regression, sequential patch replay and freeze a new evidence directory. Never modify the prior frozen Batch 2 artifacts or existing instances.

No push, merge, deployment, production flag or A UI changes. All 45-target counts remain unchanged until complete acceptance.

## Native API continuation

Expose the core through a separate `review-suggestions-v1` capability, not by changing `review-threads-v1` or interpreting Markdown. Use authenticated, thread-scoped suggestion collection GET/POST, suggestion GET and explicit apply POST, plus intent GET/recover POST. Creation and apply carry the complete explicit selection/review/comment/content-version/head/blob/range/revision binding. Creation requires an explicitly present replacement, including empty string for line deletion. Strict JSON rejects unknown/duplicate fields and trailing values; recovery accepts only an empty object. Reads require current and original source visibility even on historical closed/archived threads. Collection cursors are ID-based and revision-bound. Keep native repository token scope checks and actual role checks separate.

Return public DTOs only: suggestion content/binding and intent identity/state/exact old/new head with its recorded revision, never its private ownership token. A reserved suggestion has at most one intent; suggestion GET allows discovery after an apply response is lost. Intent GET remains available after terminal comment redaction removes the suggestion text. An uncertain apply/recovery returns an explicit 503 outcome and an authorized receipt when available; no automatically repeated POST, repush, time-based failure inference or ref compensation. Intent GET does not recover or mutate state. Recovery POST only proves already-published Git and records a DB receipt; it is allowed for a reader with the required token scope and does not require an open/unarchived PR or source write.

Verification order: retain missing-route RED, implement DTOs/scoped readers/routes, then exercise strict/presence validation, stale/cross-thread/role/scope rejection without writes, real native-hook apply, lost receipt with intent discovery and read-only recovery, historical read/redaction, fixed old/new heads and unchanged hidden PENDING records. Regenerate and validate both specifications, rerun neighboring contracts and matching clean-candidate hook tests, then export a new sequential patch and freeze separately. Portal/OAuth/full contribution and standalone suggestion restart remain subsequent required acceptance, not implied by these API tests.

## Execution checkpoint

Core `a0471b0` / `0013`, native API `f9e88fe` / `0014` and final read guards `e17be5c` / `0015` are locally committed with separate frozen evidence and independent candidates; the unique R01 summary records exact source-bound regression scope and the five pre-existing Windows failures. Read guards recheck observed revision/visibility after building responses, not a claim of atomic authorization or all-database isolation. Next execute the remaining separately default-off portal thread/suggestion loop, real four-scope non-admin OAuth and complete contribution/adjacent chain, then standalone suggestion restart. No deployment/main/push authorization is implied; R01.3 and all business counts stay unchanged.
