---
status: accepted
---

# Web platform is the product; the examination scripts become its engine

Supersedes ADR 0002. The auditor now works in a browser: signs in, sees only the engagements they are on, uploads files, confirms column and account mappings and reads results on web pages. The deterministic scripts from `.claude/skills/audit-start/scripts` move into a shared library that the web server calls, and the judgment tasks (mapping suggestions, classifying journal lines, narratives) become server-side model calls. ADR 0001 still holds: code computes every amount. The Claude Code skills stay as a developer and evaluation tool, not as the product.

## Considered Options

- **Web front end driving Claude Code / Agent SDK on the server**: closest to ADR 0002, but long-running agent sessions are hard to host on Vercel and slow for a page the auditor waits on.
- **Web app only for login and display, examination run locally in Claude Code**: keeps ADR 0002 intact, but access control would only guard the results, not the client files or the run itself.

## Consequences

- Access control (one engagement team per engagement) is enforced in the database with row-level security, not only in the UI.
- Client files are stored in a private Supabase Storage bucket, under paths tied to the engagement and guarded by the same policies as the database. This reverses v1's "no client data stored" rule; Google Drive (issue #2) is deferred to a later per-firm option. Only synthetic data is used until a firm agrees to real data.
