# Upstream Response Boundary Hardening

**Goal:** Third-round backend security work: check outbound destinations, redirect/credential handling and response resource boundaries. Keep the first two rounds intact; no dependencies, scopes, production configuration, deployment or other worktree changes.

**Baseline:** `1b27dde`. Inspection finds fixed/configured outbound destinations and explicit redirect rejection for Gitea, AI, verifier, OSV and readiness. No new SSRF or cross-origin credential leak is established. Two concrete resource gaps merit failing regressions: readiness parses an unbounded successful body, and Gitea rejects upstream error/redirect statuses without cancelling their unused bodies.

## Minimal design and acceptance

1. Add failing tests with bounded synthetic streams and a loopback-only HTTP fixture. Verify readiness refuses advertised and streamed health bodies over 64 KiB, cancels them, preserves generic 503/no-store/no-cookie responses and shares/caches the result. Verify Gitea cancels rejected bodies without parsing/reflecting them or following redirects, preserves status mappings and allowed raw404/success bodies. Preserve RED output.
2. Bound only the readiness JSON reader at 64 KiB (inclusive), checking both advertised and decoded bytes. Keep its existing timeout, single-flight and five-second cache. Cancel Gitea bodies before rejecting unsuccessful statuses, without letting cancellation failure replace their existing public errors. No new generic HTTP client or unrelated fetch rewrites.
3. Run targeted suites, full backend tests, build, affected browser regressions and isolated real Gitea OAuth compatibility. Preserve earlier logs; save new raw artifacts in ignored `.runtime/security-upstream-audit-20261127/` and concise evidence in docs.
4. Review exact diff, record limits and local commits. Never push, integrate main or deploy.

## Limits

- This bounds one health response and releases rejected Gitea responses; it is not gateway/global request limiting, all-upstream memory protection or a production DoS proof.
- The existing trusted configured hosts, HTTPS rules, deadlines and explicit redirect policies remain. No arbitrary-host DNS/egress framework is introduced.
- A 64 KiB health document becomes unavailable (503) if oversized; a legitimate larger deployment needs a separately reviewed policy, not silent truncation or treating unread content as healthy.
- Tests use finite virtual responses and owned loopback fixtures with dummy credentials, not production data or paid services. Real OAuth checks are compatibility controls, not proof of every new adverse scenario against native Gitea.

## Progress

- [x] Effective failures retained: initial eight regressions had six behavioral failures and two passing controls. An additional BOM control caught and corrected an intermediate decoding regression; both RED logs remain.
- [x] Minimal response-boundary fixes and targeted tests pass: nine new boundary tests, 73 combined tests. Final candidate source fingerprints are frozen before full verification.
- [x] Full regression results, evidence and limitations recorded in `docs/evidence/2026-11-27-upstream-response-hardening.md`: 4511 backend tests, build, 33 browser tests and six real OAuth groups pass. Product commit `794964cbf31b02598596a3e15456d644f6dc112a`; local only.
