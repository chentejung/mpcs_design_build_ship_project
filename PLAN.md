# Project Plan — Audit Workbench (Design, Build, Ship, MPCS 51238)

> Working plan for Audit Workbench. **Fair: Tue Dec 1.** Proposal page: `proposal/index.html`.
> Vocabulary: `CONTEXT.md`. Decisions: `docs/adr/` (current architecture: ADR 0001 + ADR 0003).
> Rewritten Nov 28 for the web platform (branch `audit-platform-plan`); the Nov 16 roadmap and the Nov 17 skills-first design are kept in the decisions log.

---

## One-liner
Auditors spend days reconciling a client's year-end numbers, comparing them with last year and checking the client's financial statements by hand; Audit Workbench does the repetitive reconciling and comparing, and shows the auditor only what needs their judgement.

## Who it's for
All auditors in the long term; small external audit firms first. IFRS + ISA. Continuing audits of a single entity.

## The auditor's journey (agreed Nov 28)

1. **Sign in** with email and password. Accounts exist only by invitation. The auditor sees only the engagements whose engagement team they are on.
2. **My engagements**: the auditor's engagements, grouped by client, with their role and status. They choose this year's engagement.
3. **Opening balances** are pulled from the client's last **completed engagement** on the platform. If there is none (first year on the platform), the auditor uploads last year's audited trial balance. Until one of these exists, the engagement shows "opening balances pending" and cannot run.
4. **Preparation**, step by step. Each step unlocks the next, and changing an earlier step marks the later ones for redoing:
   1. **Files**: one upload slot per required file. Each slot's columns are checked on upload.
   2. **Column mapping**: file headers → schedule template fields. Rules first, then an AI suggestion, then the auditor confirms.
   3. **Account mapping**: every TB account → a statement line. The revenue-cycle accounts map to their deep line items. Rules first, then an AI suggestion, then the auditor confirms.
   4. **Classification**: journal lines the rules can't place get an AI suggestion, which the auditor confirms or defers. Deferred lines stay "Unclassified".

   Confirmed mappings are saved per client and offered again next year.
5. **Run** (one button). The server examines every ready cycle and applies the **stop rule**: any non-zero difference stops the run. If nothing differs, the same run compares the four **client-prepared statements**. Each run is frozen forever.
6. **Results**, shown on the web page:
   - stop-rule differences that must be fixed
   - judgement flags, ranked
   - fluctuations against last year
   - rollforwards and lead schedules
   - coverage map
   - statements comparison
   - Excel workpapers download

   The auditor records a **disposition** on each flag and on each fluctuation that needs an explanation.
7. **Re-run** after the client fixes something. The auditor re-uploads, which adds a new **file version** and never overwrites the old one. Each flag shows resolved, still open, or new against the previous run.
8. **Complete engagement** (engagement manager). The engagement becomes read-only and its closing balances become next year's opening balances.

## Roles and access
- **Firm admin**: creates clients, opens each year's engagement and assigns its engagement manager.
- **Engagement manager**: adds preparers and reviewers, edits the engagement settings, and completes the engagement.
- **Preparer**: does the preparation, starts runs and records dispositions.
- **Reviewer**: sign-off is deferred until after Dec 1.

Access is per engagement. A client is visible only through an engagement you are on. Being on FY2026's team also lets you read FY2025's opening balances and audited statements, but not its working files or flags. Access is enforced in the database with row-level security (RLS) on every table and on the Storage bucket, not only hidden in the UI.

**Login checks:**
- invitation-only accounts
- email verification
- password reset
- Supabase's rate limiting on failed sign-ins
- 8-hour session timeout
- RLS access tests proving that a user can't read another team's engagement even through the API

Later: MFA and an audit log of logins and access.

## Engagement settings
Recorded when the engagement is opened:
- client
- year-end and period start
- framework (IFRS, locked once created)
- currency and **presentation unit**
- **performance materiality**
- **clearly trivial threshold**
- fluctuation thresholds (percentage and amount)

Only the manager can edit the settings. Each run records the values it used, and edits apply from the next run.

## Thresholds and the stop rule
- **Exact match** before the statements: opening balances, schedule vs TB, rollforward vs TB, aged listing vs TB, and the cross-checks (credit sales vs revenue, allowance charge vs impairment expense) must agree to the cent.
- **Statements**: each rebuilt figure is rounded to the presentation unit, and must then equal the presented amount exactly. Totals and subtotals must add up exactly as presented.
- **Clearly trivial and performance materiality** only rank the flags that need judgement (journal-entry tests, AI-classified lines, ageing and allowance items, misclassifications). They never let a difference pass.
- **Fluctuations** use their own percentage-and-amount thresholds. They need a disposition, but never stop a run.

## Cycles
Every statement line belongs to a cycle. The results page shows the full cycle map with each line's coverage.

- **Revenue cycle (deep)**: Revenue, Trade receivables (with the loss allowance), and Impairment losses on trade receivables. These are the existing cycle manifest, `revenue-cycle` agent logic, and line-item skills.
- **Every other line**: the shallow check only (opening + movements = closing, and agrees with the TB), labelled as such.

**Revenue-cycle files:**

| File | Required? |
|---|---|
| Current TB | Required |
| Journal export | Required |
| Aged AR listing | Required |
| Client-prepared statements (.docx, fixed synthetic template) | Required |
| Prior-year audited TB | Only when there is no completed prior engagement |
| Line-item schedule | Optional: checked when present, otherwise the rollforward comes from the journals alone |
| Provision matrix | Optional |

## Statements comparison (Dec 1 scope)
On all four statements:
- (a) each figure on the face equals the rebuilt figure from mapped TB balances
- (b) totals and subtotals add up
- (c) the statements agree with each other: profit across the income statement and equity statement, closing cash across the balance sheet and cash flow statement, total equity across the balance sheet and equity statement
- (d) comparatives equal last year's audited figures

Numbers quoted in the notes and wording checks against the client template come later (issue #3).

## Architecture (ADR 0003)
- **Next.js on Vercel.** The web app is the product.
- **One engine.** The skill scripts (`.claude/skills/audit-start/scripts`) are ported to TypeScript in `web/src/lib/engine` and become the only copy of the checks. The v1 `web/src/lib/examination` is deleted. The Claude Code skills become a thin command-line wrapper over the engine, kept for development and evaluation.
- **Code computes every amount (ADR 0001).** The model only suggests column mappings, account mappings and classifications, and writes narratives. The auditor confirms every suggestion before it is saved.
- **Runs execute on the server.** A server function reads the file versions from Storage, runs the engine and saves the run. Uploads go straight from the browser to Storage.
- **Supabase**:
  - Auth
  - Postgres for firms, clients, engagements, teams, settings, file versions, mappings, classifications, runs, flags and dispositions
  - a private Storage bucket with engagement-scoped paths
  - RLS everywhere
- **AI**: the Claude API (a Sonnet-class model), called only from the server, with a monthly spending limit. Results are cached per file version. Synthetic data only.

## Demo for the fair
- One firm. **Carol** is the firm admin.
- **Alice** manages Harbour Trading (clean sample) and Meridian Group (group). She is a preparer on Bayside Co (the messy sample, renamed) and the reviewer on Northwind Foods.
- **Bob** manages Bayside and Northwind, and prepares on Meridian. He is not on Harbour.
- Harbour, Bayside and Meridian have a seeded completed FY2025 engagement, so the opening-balance pull is visible. Northwind is a first year: its opening balances come from uploaded prior-year files.
- What the demo shows:
  - Bob can't see Harbour at all.
  - Harbour passes the stop rule, and the statements comparison finds the transposed Revenue figure (−18,000).
  - Bayside stops and lists every difference.
- Two richer cases (details, expected results and sources in `docs/demo-cases.md`; upload files in `web/demo-files/<client>/`):
  - **Meridian Group plc**, a group modelled on Macfarlane Group PLC's 2023 consolidated statements. Alice manages and Bob prepares; FY2025 is completed.
    - Click: log in as Bob, open Meridian FY2026 and keep every cycle.
    - Upload the TB, the 12 monthly journal files, the statements and the four revenue-cycle files.
    - The account mapping is carried forward (69 accounts): confirm it.
    - Classify the one line no rule places, the Larkfield contra: accept the AI's "Reclassification". Picking it by hand works too, but then the AI-confirmed flag doesn't appear. Then run.
    - Notice: every title reads "Consolidated statement of …".
    - Notice: the run stops on 5 differences. An FX revaluation is in the TB but not in the journals (4,430 on receivables and other income), and the aged listing holds a January credit note (−15,760).
    - Notice: 10 judgement flags, ranked. A round 250,000 revenue accrual on 31 December and a duplicate invoice (229,910) are above performance materiality. Below it come the 29 December cut-off invoice, the outdated over-90-days rate (−22,752), suspense, a credit balance and the AI-confirmed contra.
    - Notice: the change analysis tells the story. Revenue is up 18.0% while receivable days go from 41 to 57, December is 538,150 above last December, there is a new 2.5m term loan and a new 1.85m distribution-centre lease.
  - **Northwind Foods Ltd**, a first-year client. Bob manages and Alice reviews; there is no FY2025 engagement.
    - Click: log in as Bob and open Northwind FY2026; opening balances show as pending.
    - Upload `prior-year-tb.xlsx` and `prior-year-statements.docx` with this year's files.
    - Confirm the suggested mapping: every account is suggested from the TB's line-item column. Then run.
    - Notice: the stop rule passes, so the statements are examined, and the statements are "audited".
    - Notice: the comparison finds 7 presentation errors.
      - Gross profit doesn't cast (+10,000).
      - The 2025 comparatives for distribution and administrative costs are last year's draft (±14,600).
      - The provision is presented inside trade and other payables (±28,000).
      - A 30 December purchase is left out of investing cash flows, so closing cash on the cash flow doesn't agree with the balance sheet (+14,800).
    - Notice: 3 flags (a cut-off invoice, a credit balance, a mis-aged invoice). The analysis shows the gross margin falling from 29% to 26%.
    - Sign-off is Alice's, the reviewer, once every flag has a disposition; Bob prepared the run, so he cannot sign it off.
- Say during the demo:
  - Accounts exist only by invitation. The demo cast was created directly by the seed script, so no emails are sent today.
  - Invitation and password-reset emails aren't live yet: Supabase needs our own email sender (custom SMTP) before it lets us use the branded templates in `web/supabase/templates`. That comes after Dec 1.

## Evaluation
- The answer-key checks for all four engagements (Harbour, Bayside, Meridian, Northwind) run in `vitest` against the engine and through the folder CLI (`audit fixtures`, `run`, `check`): the right flags, no false flags, and the stop rule firing exactly when it should under exact match.
- RLS tests for each role and for cross-team access.
- Classification and mapping accuracy measured against the synthetic answer keys.

## Build order (Nov 28 → Dec 1)
1. **Auth and access.** Schema for firms, clients, engagements, teams and roles. RLS and access tests. Invitation, verification, reset and session timeout. Seed script for the demo cast.
2. **My engagements** list, and engagement settings.
3. **Engine port** into `web/src/lib/engine`, with the answer-key tests passing. Point the skills at it.
4. **Opening balances**: from the completed prior engagement, with the prior-year TB upload as the fallback.
5. **Files**: Storage upload slots, file versions, and per-slot column checks.
6. **Column mapping, account mapping, then classification**: rules, then an AI suggestion, then the auditor confirms. Mappings are carried forward per client.
7. **Run on the server**: stop rule, statements comparison (a)–(d), frozen runs.
8. **Results page** with dispositions, previous-run comparison and workpapers download.
9. **Complete engagement**, deploy, `/security-review`, then test with auditors.

**Deferred**:
- reviewer sign-off
- proposed adjustments and adjusted statements in the web app (the Claude Code skill already has them)
- Google Drive storage
- notes and wording checks
- deep checks for cycles beyond revenue
- MFA and the login audit log
- consolidation, FX, and arbitrary client layouts

## Risks
- **Three days.** Auth and access come first. If time runs short, cut from the end of the build order, never from access control.
- **Exact match is strict.** Real data will almost always stop on its first run, so the previous-run comparison and clear "must fix" listing matter for the demo story.
- **Porting the engine.** The answer-key tests must pass before the web app uses the engine.
- **Client data.** Synthetic only until a firm agrees. Client data never goes to free-tier models. IFRS text and illustrative sets are never bundled.

---

## User interviews — to fill in

At least 3 auditors. Record their words.

1. Tell me about the last time you reconciled a client's year-end numbers to their schedules. What did you start from?
2. What took the longest before you could start actual testing?
3. When the numbers didn't tie, how did you find out why?
4. How do you decide which fluctuations or entries to look deeper into?
5. Would you trust a tool that stops on any difference, however small? What would you want it to show you?

---

## Decisions log
- **Nov 28 platform plan** (this rewrite):
  - The web platform is the product, and the skill scripts become its engine (ADR 0003, superseding ADR 0002).
  - Access is per engagement, with roles firm admin, engagement manager, preparer and reviewer.
  - Opening balances come from the last completed engagement, with the prior-year TB as the fallback.
  - The stop rule is now exact match: clearly trivial and performance materiality only rank judgement flags.
  - Statements are compared after rounding to the presentation unit.
  - Every TB account must be mapped.
  - Preparation (files → column mapping → account mapping → classification) comes before a run, and the statements comparison runs automatically when nothing differs.
  - Storage is Supabase Storage, and the AI is the Claude API.
  - Dispositions are in for Dec 1. Sign-off and adjustments in the web app are deferred.
- **Nov 17 skills-first design** (ADR 0002, now superseded): the examination was built as Claude Code skills (an `audit-start` orchestrator, a `revenue-cycle` agent and line-item skills) with Node scripts computing every amount, plus a local status page, proposed adjustments and adjusted statements. These remain as the developer and evaluation tool.
- **Nov 17 v1 shipped** (PR #4–#6): Supabase sign-in with employee ID, and a browser-only revenue-cycle examination with the stop rule and Word statement comparison. Specs: issues #1 (v1), #2 (v2 platform), #3 (v2 checks).
- **Nov 16 platform design**:
  - Firms join by invitation.
  - An engagement is one client and one year, with a locked framework.
  - Engagement teams have preparer and reviewer roles.
  - Fluctuations need explanations but never stop a run.
  - Runs and file versions are never edited.
  - The orchestrator was code, with Gemini free tier for judgement (superseded).
- **Nov 16 design session**:
  - An orchestrator with one agent per cycle.
  - Deterministic code computes every number (ADR 0001).
  - Three stages, with a stop rule before the client's statements.
  - Wording compared against last year and against a client template tailored from the firm's illustrative set.
  - "Consolidated" is reserved for group consolidation, which is out of scope.
- **Nov 6**:
  - The audience is all auditors, with small firms as the initial segment.
  - Explored financial-statement drafting automation (see `research/2026-11-06-drafting-assistant-direction.md`).
- **Nov 3**:
  - Audit Workbench only (Filing Analyzer dropped).
  - A productivity tool, not a training simulator.
  - IFRS + ISA.
  - Synthetic companies with planted misstatements.
