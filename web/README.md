# Audit Workbench (web)

The auditor's web platform: invitation-only sign-in, engagements visible only to their engagement team, and the revenue-cycle examination. Plan: `../PLAN.md`; spec: issue #8; vocabulary: `../CONTEXT.md`.

## Running locally

```bash
cp .env.example .env    # fill in the Supabase URL and keys
npm install
npm run dev             # http://localhost:3000
```

## Tests

- `npm test` runs the unit tests (engine, handlers, export). No services needed.
- `npm run test:db` runs the access tests against a local Supabase stack. They sign in as real users and prove what each one can read and change.

The local stack needs Docker, or Podman with its socket:

```bash
systemctl --user start podman.socket                            # Podman only
export DOCKER_HOST=unix:///run/user/$(id -u)/podman/podman.sock # Podman only
npx supabase start      # first run pulls the images
npx supabase db reset   # applies supabase/migrations
npm run test:db
```

The local stack's auth settings live in `supabase/config.jsonc`:
- public sign-up off (invitation only)
- email verification on
- passwords of at least 10 characters with letters and digits
- 8-hour sessions
- invitation and reset emails from `supabase/templates`, caught at http://127.0.0.1:54324

The hosted project needs the same settings in its dashboard.

## Preparation and results

- **Files** has three sections: engagement files (TB, journal export, client-prepared statements, and last year's audited TB and statements while opening balances are pending), one section per cycle with files, and optional additional resources (.xlsx, .docx or .pdf, any number, never read by a run). Every examined file is required.
- **Column mapping and account mapping** are done only once a preparer clicks Confirm, even when the rules resolved everything. Confirmations live in `step_confirmations` (migration `0009`); a new file version, or a later confirmation of an earlier step, marks a step "redo". Apply `0009` to the hosted project before deploying this code.
- The step bar is status only; each step has Previous and Next, and Next is enabled once the step is done.
- **Tabs** under the engagement name: Preparation (the steps), Results and Run history. Results and Run history open directly once there is a run.
- **Trade receivables** come from the trade receivables schedule, not the journal export: last year's audited closing plus the schedule's debits less its credits, for 1100 and 1150, agreed to the trial balance. A difference lists the journal-export lines that make it (ADR 0005). There is no classification step.
- **Results** shows an engagement-level summary and a card per cycle; each cycle has its own page (`/engagements/[id]/results/[cycle]`). Cycles and the statements template come from `src/lib/platform/cycles.ts`.

## Demo data

```bash
NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SECRET_KEY=… DEMO_PASSWORD=… npm run seed:demo
```

Creates the Demo Audit LLP firm:
- **Carol** (`carol@demo.test`): firm admin
- **Alice** (`alice@demo.test`): manages Harbour Trading Ltd and prepares on Bayside Co
- **Bob** (`bob@demo.test`): manages Bayside Co only

Each client has a completed FY2025 engagement and an open FY2026 engagement.

## Command line (Claude Code skills)

`npm run audit -- <command>` runs the engine over an engagement folder for the `audit-start` skill (ADR 0003): `scan`, `preview`, `run`, `status`, `adjust add|apply`, `fixtures` and `check`. The folder layout and the commands are described in `../.claude/skills/audit-start/`; the adapter is `src/lib/folder`. Paths are resolved from the directory you run npm in, so from the repo root use `npm run --silent --prefix web audit -- scan engagements/<folder>`.
