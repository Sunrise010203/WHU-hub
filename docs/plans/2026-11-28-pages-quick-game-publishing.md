# Pages Quick Game Publishing Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Publish a game from a project or from a local HTML/ZIP and share its unchanged link.

**Architecture:** Resolve and inspect a pinned repository snapshot for suggestions; read bounded local packages without writing files to disk. Both paths use the existing Pages authorization, SQLite publication transaction and isolated site listener.

**Tech Stack:** TypeScript, Fastify, yauzl, SQLite, React Query, Node test runner, Playwright.

---

1. Add failing endpoint regressions in `server/pages-quick.test.ts`: assert GET candidates, a fixed repository publish, an uploaded version with a null SHA, permission/consent rejection and an unchanged site on invalid input. Run `npx tsx --test server/pages-quick.test.ts` and confirm missing routes fail.
2. Update shared limits in `shared/campus.ts` and the explicit Pages reader in `server/gitea.ts` without changing text reads. In `server/pages-files.ts`, reuse metadata and byte limits; add safe ZIP reading in `server/pages-package.ts`. In `server/pages.ts`, connect candidates, pinned publishing and bounded scoped upload to the existing compare-and-swap publisher. Test zip structure and request/expansion caps and the repository binary adapter separately.
3. Add quick publishing, copy fallback and tutorial in `src/PagesQuickPublish.tsx`, integrating with `src/PagesSettings.tsx`; identify uploaded versions in both history views. Update `docs/campus-workflows.md`. In `tests/browser/campus.spec.ts`, use one small game for both paths and test anonymous keyboard/touch use, copy fallback and capacity messages.
4. Run Pages-related tests, `npm test`, `npm run build`, and the campus browser suite on isolated loopback ports. Review the diff, and commit only the scoped verified changes locally; do not push, deploy, or access production.
