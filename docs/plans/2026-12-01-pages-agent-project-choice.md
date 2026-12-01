# AI Pages Project Choice Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Generate two runnable AI Pages prompts with distinct code sources.

**Architecture:** Reuse Pages' repository snapshot publisher and static package
validation. The existing project grant can publish a fixed commit; the new
project grant is restricted to a single name and can resume only the
repository created for that name by the same account.

**Tech Stack:** Fastify, React, SQLite, TypeScript, PowerShell.

---

1. Add route regressions in `server/pages-agent.test.ts`: pin existing
   commits, reject crossed credentials, verify invalid packages create no
   project, and verify a successful local replay returns the same release.
   Run `npx tsx --test server/pages-agent.test.ts` before wiring the routes.
2. Wire exact scope matching in `server/pages-agent.ts` and `server/app.ts`.
   Reuse the Pages publish path in `server/pages.ts` and commit verified
   static files using `server/pages-agent-project.ts`. Run the focused route,
   publisher and native eligibility suites.
3. Add a branch/directory selector and the local choice in
   `src/PagesAgentDeploy.tsx`. Use `scripts/pages-agent-deploy.ps1` with
   distinct repository/local invocation parameters. Verify prompt switching
   and run the Windows client integration tests, type check, and build.
