# Evidence maintenance instructions

- Keep source tests, concise acceptance conclusions, and explicit limitations; do not erase failure history.
- Put raw logs, per-request nativeRequests, full-tree fingerprints and repeated legacy regression payloads in ignored `.runtime/` or an approved external artifact store, not Git.
- A new/modified evidence JSON or log must contain at most 200 newlines and 50000 bytes. Do not minify to evade this budget. Prefer one concise summary plus artifact SHA256 and location.
- Do not force-add ignored logs, archives, databases, environment files, credentials, or production data.
- The 2026-11-16 relocation is intentional and user-authorized. Use `large-artifacts-20261116.csv` and the cleanup receipt to find archived originals. Old SHA256SUMS/manifests describe their old snapshot, not the current cleaned tree.
- Establish a new post-cleanup baseline before resuming verification; retain the old baseline and relocation receipt rather than silently rewriting history.
- Never count artifact cleanup, test counts, API counts, or log lines as completed business capabilities.
