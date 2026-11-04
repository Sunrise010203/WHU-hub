# Coding Agent and operations implementation plan

**Goal:** deliver an opt-in task → reviewed multi-file proposal → remote isolated verification → new branch and PR workflow, plus deployable operations tooling.

**Assumptions:** Gitea remains authoritative. No production host, paid AI call, existing service restart or untrusted local code execution is authorized. A dedicated remote sandbox must be configured before verification is usable. Existing phases and uncommitted changes stay intact. No automatic merge or main-branch writes.

**Architecture:** encrypted SQLite drafts; fixed-commit, size-bounded text snapshots; strict model JSON and path allowlists; human approval bound to a content digest; fixed remote verifier protocol; atomic Gitea multi-file commit into a new task branch. Ambiguous publishing outcomes are terminal and require inspection, not blind retries. Single portal instance.

**Tech Stack:** TypeScript, Fastify, React, node:sqlite/crypto, Node test runner; reference Docker verifier on a separate disposable host.

1. Implement proposal validation, encrypted task storage, verifier protocol and task routes. Verify with unit/injected HTTP tests: permissions, consent, traversal, secrets, stale base, restart, verification binding, publish gating, no base writes.
2. Add repository Coding Agent page using existing visual components. Verify build and browser workflow with explicit mocked services.
3. Add readiness/private metrics/maintenance controls, production container and preflight. Verify safe failure and absence of high-cardinality/secret labels.
4. Implement offline backup and fresh-directory restore with checksums and path/symlink guards. Verify temporary fixtures, corruption, traversal, overwrite rejection; do not touch actual data.
5. Document configuration and honest deployment/sandbox limitations. Run full server suite and production build. Run isolated Gitea integration where tooling permits. No automatic commits or push.

## Verified outcome

- 89 server tests, 43 browser tests, production build and production Compose syntax validation passed.
- 12 isolated Gitea integration groups passed, including actual OAuth → multi-file proposal → approved mock verification → new branch atomic update/create/delete → actual PR. Main SHA stayed unchanged. Gitea requires contents.branch to be a branch name: create the unique task branch from old_ref_name=reviewed SHA first, then commit there and validate parent/head before PR.
- Model, OSV and remote verifier responses were explicit mocks. No paid model call, Docker workload or untrusted repository code was executed. A real disposable sandbox VM and production rollout remain external deployment prerequisites.
- Backup tests restored both temporary files and a real temporary SQLite fixture (integrity_check=ok); no actual platform data was backed up, restored or migrated.
- Evidence: E:/WHU-hub/review-20261104-phase56/. All 16 pre-existing docs/evidence files were restored and SHA-256 checked. Existing services, credentials, previous changes and non-main branch were preserved. No commit or push performed.
