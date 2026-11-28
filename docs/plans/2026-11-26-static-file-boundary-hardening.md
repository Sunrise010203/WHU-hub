# Static File Boundary Hardening

**Goal:** Continue the approved sensitive-file boundary audit by fixing reproduced anonymous reads through static-directory junctions and hardlinks.

**Baseline:** `997e925`, retaining the completed session/OAuth protections and their evidence. Existing test probes returned 200 and private sentinel bytes for both a directory junction outside the static root and a hardlinked file. No real/private user files were read.

**Minimal design:** Keep Fastify static routes and SPA fallback. Use the supported final `onFile` callback to authorize the real selected file before conditional, HEAD, Range or stream responses. Resolve the configured root once, require the real file to stay inside it with no hidden path components, and reject multiple hardlinks. Recheck file identity/link count against the sender's stat. All denials are generic 404; no private path or metadata is returned. Do not replace the static server, add extensions allowlists, alter Pages or modify dependencies.

The alternatives are a new custom streaming server (unnecessary complexity) or startup-only validation (does not protect an existing route whose file is replaced later). The final-file hook is the surgical fix within the already approved audit scope.

## Execution / acceptance

1. Add `server/static-file-boundary.test.ts`: actual junction and hardlink escape; hidden-path aliases; GET/HEAD/Range/conditional requests; index fallback; late replacement; safe in-root aliases and normal public Markdown/Python/assets. Preserve effective RED output.
2. Add `server/static-file-guard.ts` and connect only the existing static registration in `server/app.ts`. Use Node filesystem APIs, no added dependencies. Deny failures before sending data, while preserving ordinary SPA navigation and static metadata.
3. Run the static/entry/privacy/operations suites, full `npm test`, types/build and browser login/reader/download regression. Retain logs only under `.runtime/security-static-audit-20261126/`; do not overwrite the previous round's reports.
4. Review exact changes, record limits and local candidate, and commit without pushing, main integration or deployment.

## Limits

- Multiple-hardlink static assets intentionally become unavailable; deploy them as ordinary copied files. A configured root that is itself a deployment alias can be resolved at startup, but retargeting it requires app restart to authorize the new root.
- Root contents/parents remain trusted and must not be concurrently attacker-controlled. Path/stat verification is not an atomic descriptor-based defense against an arbitrary local filesystem writer, and it cannot identify secret bytes deliberately copied into an otherwise normal public file.
- Static startup glob enumeration behavior is unchanged; the fix protects bytes and metadata returned by HTTP, not arbitrary startup traversal/capacity.
- Windows tests use real directory junctions and hardlinks; do not claim unsupported real file-symlink creation, every filesystem, or production ACL verification.

## Progress

- [x] Effective failing regressions retained: original eight tests had six behavioral failures and two passing controls.
- [x] Final-file authorization implemented; ten boundary tests and the combined forty-test targeted batch pass.
- [x] Full/backend/browser verification and limitations recorded in `docs/evidence/2026-11-26-static-file-boundary-hardening.md`; product commit `2d96a224168a14ae3b7545e2f3f0d578a8e35062`.
