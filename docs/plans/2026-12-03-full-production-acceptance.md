# WHU-hub Full Production Acceptance Implementation Plan

> **Sequence update:** Publish the locally verified candidate to GitHub `main` first, then resume production acceptance. Source synchronization is not a production rollout or sign-off. Loading time and login are outside the remaining acceptance scope.

**Goal:** Record evidence for all in-scope rubric requirements and validate the exact GitHub revision deployed to the existing production portal.

**Architecture:** Start from the deployed `origin/main` revision. Run existing automated and isolated Gitea checks first. Reuse same-revision production evidence when its scope matches; use disposable identities and repositories for missing live flows, and a real authorized campus identity for the positive admission check. Keep credentials, raw headers, and production data out of the report.

**Tech Stack:** npm, TypeScript, Fastify, Playwright, Gitea, SQLite, GitHub, systemd.

---

### 1. Baseline and configuration

- Compare `origin/main`, production revision, `/health`, and `/ready` and inspect the admission, governance, and collaboration prerequisites without exposing configuration values that are credentials.
- Map every requirement in [the rubric checklist](../rubric-remediation-todo.md#5-评审前终验核对清单pre-defense-smoke-checklist) to direct evidence, regression evidence, or a missing check. Record scenarios individually; a synthetic identity cannot prove actual delivery to a campus mailbox.

### 2. Candidate acceptance

- Run `npm run build`, `npm test`, and `npm run test:e2e` on the candidate; rerun failures in isolation to distinguish a defect from the test environment. Use the existing Gitea fixtures for real Git and OAuth where available.
- Verify launch from a clean local instance and compare the [user guide](../user-guide.md), [architecture](../architecture.md), and [deployment guide](../deployment-guide.md) against the candidate. Keep any known limitations explicit.
- Verify admission; compare owner, observer, reviewer, and admin behavior; cover repository creation, Git/ZIP/editor, history/diff and refs; run the publication rejection/resubmit/approval/publish/history chain; verify highlights, filters, Issue/PR/Fork/Star, two desktop layouts, and the three-page cold/warm timing. Use only disposable test data for writes and a real authorized campus identity for the positive admission check.
- If an external prerequisite or required check is unresolved, document what is proven and leave the production revision unchanged.

### 3. Synchronize and deploy as separate steps

- Stage only scoped, redacted files. Verify the candidate against the current upstream base, push without rewriting history, and verify the exact accepted SHA on GitHub.
- Follow [production operations](../production-operations.md): stage a separate release using the exact GitHub SHA, verify readiness and backup/rollback, switch only the needed service, and independently check version, health, readiness, and public entry points. Revert the service if the new revision fails smoke checks.
