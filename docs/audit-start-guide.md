# Audit start: user guide

How to run an audit examination with the `audit-start` skill in Claude Code: the files it needs, what you see while it runs, and what it produces. The skill is the developer and evaluation tool kept by ADR 0003: a thin command-line wrapper over the same engine the web platform uses (`web/src/lib/engine`), so both give the same numbers. Terms follow `CONTEXT.md`.

## 1. One-time setup

From the repo root:

```bash
npm install --prefix web
```

Every command below runs from the repo root as `npm run --silent --prefix web audit -- <command>`. To try it on synthetic data first:

```bash
npm run --silent --prefix web audit -- fixtures engagements --force
```

This writes two sample engagements from the engine's fixtures, already prepared (mappings and classifications confirmed), with answer keys beside them:

- `engagements/harbour-trading-clean` (Harbour Trading Ltd): everything before the statements agrees; one Revenue figure is mistyped on the client's statement of profit or loss.
- `engagements/bayside-co-messy` (Bayside Co): planted trade receivables errors, so the stop rule fires.

`--force` replaces existing sample folders, including their runs. `engagements/` is gitignored, so client files are never committed.

## 2. Prepare the engagement folder

One folder per client and year:

```
engagements/<client>-<FYE>/
  engagement.md
  shared/
    current-tb.xlsx
    journals/                    one workbook, or one per month
    client-statements.docx
    prior-year-tb.xlsx           opening balances
    prior-year-statements.docx   comparatives
  revenue/
    trade-receivables/
      aged-listing.xlsx
      schedule.xlsx              optional
      provision-matrix.xlsx      optional
    revenue/
      schedule.xlsx              optional
    impairment-loss/             no files needed
```

`engagement.md` holds the settings:

```markdown
# Engagement

- Client: Harbour Trading Ltd
- Year-end: 2026-12-31
- Period start: 2026-01-01
- Framework: IAS 1
- Presentation unit: 1
- Performance materiality: 15000
- Clearly trivial: 750
- Fluctuation percent: 10
- Fluctuation amount: 10000
```

Presentation unit (1 or 1000) defaults to 1; the fluctuation thresholds default to 10% and the performance materiality.

The files' sheets and columns, the movement labels and ageing buckets, and the side-file formats are in `.claude/skills/audit-start/references/engagement-folder.md`. Headers need not match exactly: when a client's columns are named differently (e.g. "Doc No.", "Narrative") the orchestrator proposes a column mapping and you confirm it once. Every account on both trial balances needs an account mapping you have confirmed.

## 3. Start an examination

In Claude Code:

```
audit start engagements/bayside-co-messy
```

or `/audit-start engagements/bayside-co-messy`. With a single engagement folder, "audit start" alone is enough.

## 4. What you see

**Scan.** Every missing file named and described, every file that does not fit its template, and anything else the run would be refused for. For example: "Missing revenue/trade-receivables/aged-listing.xlsx: Aged receivables listing at year-end, one row per open invoice."

**Mappings (only when needed).** One batch of questions, such as "Account 1150 'Provision for doubtful debts': Trade receivables, loss allowance?" or "Journal column 'Doc No.': Entry number?". Answers are saved to `shared/account-map.json` and the folder's `column-map.json`.

**Pending classifications.** Journal lines on the receivables accounts that no rule could place, in one batch, each with the cycle agent's suggestion:

```
JE0156  2026-11-18  "Re-booked INV-1103 Orchid Retail - cleared from suspense"
Dr 1100 Trade receivables 1,250 / Cr 2900 Suspense
Suggested: credit-sale. The description names an invoice re-booked from suspense; confirm against INV-1103.
```

Confirm, change or defer. Answers go to `revenue/trade-receivables/confirmations.json`. A deferred line stays in Unclassified, and every flag that rests on it says so.

**Report.** The messy sample (the explanations are the agents' and vary):

```
Outcome: stopped by the stop rule. 5 differences before the statements, so the
client-prepared statements were not examined.
Judgement flags: 0 above performance materiality · 4 between the thresholds · 1 clearly trivial
Fluctuations needing explanation: 3

• Gross trade receivables, schedule vs TB: 5,580. Receipt JE0115 (5,490) is missing from
  the schedule, and the opening balance was typed 26,090 instead of the audited 26,000 (90).
• Cash receipts: −5,490. The Harbour Foods receipt JE0115 is not on the schedule.
• Provision matrix, 61-90 days: 6,100. Kestrel Stores is in the matrix and also assessed
  individually, which overstates the allowance by 915.
• Credit balances: −500. Westbay Hotels overpaid; reclassify it to contract liabilities.
```

The stop rule: any non-zero difference in opening balances, line-item schedules, the trial balance or a cross-check means the client-prepared statements are not examined in that run, whatever its size; every such difference across all line items is still reported first. Performance materiality and clearly trivial only rank judgement flags.

**Decisions and adjustments.** Tell the orchestrator which flags you accept or reject; a rejection needs a reason, and a fluctuation needs your explanation. For accepted flags it drafts balanced proposed adjustments (accounts suggested, amount from the flag), for example "ADJ-1 Dr 1000 Cash 5,490 / Cr 1100 Trade receivables 5,490", and records them once you confirm. When a run has examined the statements, it writes the adjusted figures for every statement caption. Accepting a figure presented wrongly on the statements is a presentation correction and needs no journal entry.

## 5. Status page

Every engagement has a status page, `engagements/<client>-<FYE>/status.html`. It **opens in your browser as soon as the skill starts** ("audit start" or "audit status"):

- The orchestrator serves the engagement folder at `http://localhost:8740/status.html` (the next free port up to 8759), bound to localhost only.
- Through VS Code Remote-SSH, VS Code forwards that port and opens the page on your own computer; on a desktop machine it opens with the system browser. If nothing can be opened, the orchestrator gives you the URL.
- While you prepare and run, the page is in **live mode** and reloads every 10 seconds. After a run, the page stops reloading.
- The local server stops by itself after two hours without a request.

To refresh it by hand, say "audit status" or run `npm run --silent --prefix web audit -- status <engagement-folder> --open`.

| Section | Shows |
|---|---|
| Preparation | Ready or not; each file, missing or with problems; account mappings to confirm; journal lines to classify (with the other side of each entry) |
| Latest run | Outcome (refused, stopped by the stop rule, or statements examined), counts, links to `flags.md`, `workpapers.xlsx`, `run.json` and the adjusted statements |
| Awaiting the auditor | Differences, statement differences and judgement flags above clearly trivial without a decision; fluctuations needing explanation |
| Differences, statements, judgement flags | Each item: expected, actual, difference, the explanation, the tests the engine ran (✓ where one matches), sources and your decision; the client-prepared figures against the rebuilt figures and last year's audited comparatives |
| Fluctuations | Every line item against last year, with those exceeding both thresholds marked |
| Rollforwards and TB checks | Each movement rebuilt against the client's schedule, with the TB and aged listing closings; shallow checks of every other line item |
| Provision matrix re-performance | Each bucket: re-aged listing gross against the matrix, rates, re-performed and client allowance, against the ledger |
| Coverage, adjustments and decisions, run history | Depth per line item; proposed adjustments and every decision with its reason; every run with its outcome |

## 6. Output

Each run writes `engagements/<client>-<FYE>/runs/<timestamp>/`, once. Nothing changes it afterwards.

| File | Contents |
|---|---|
| `flags.md` | The report: outcome; differences that must be fixed, with the explanations the engine tested; statement differences; judgement flags by rank; fluctuations needing explanation; Unclassified lines; coverage; notes; the agents' other judgements; the files used |
| `workpapers.xlsx` | Summary · Differences · Judgement flags · Fluctuations · Rollforwards · Lead schedules · Statements · Coverage |
| `run.json` | The permanent record: the engine's result (or the refusal), the settings, every file used with its fingerprint, the confirmed mappings and classifications, the narratives |

These engagement-level files carry over between runs: `dispositions.json` (your decisions and reasons), `adjustments.json` (proposed adjustments), `adjusted-statements.md` and `.xlsx` (rewritten from the latest examined run), and the mapping and confirmation files.

## 7. Re-running

Upload a corrected or new file into its folder and say "audit start" again. The scan says whether anything changed since the last run; every run examines the whole engagement again and records a new run folder.

## 8. What is checked

| Area | Depth |
|---|---|
| Trade receivables (gross and loss allowance), revenue, impairment losses on trade receivables | Deep: rebuilt from last year's audited closing and every journal line; compared with the schedule, TB and aged listing; provision matrix re-performed; cross-checks to revenue, impairment loss and cash; difference explanations; journal entry tests |
| Every other note line (and the revenue cycle's when the auditor did not choose it) | Shallow: last year's audited closing + the year's journal lines = TB |
| All four primary statements | Compared with the rebuilt figures (face, casting, cross-statement, comparatives) when the stop rule does not fire; presented in every run (`financialStatements`: audited once the stop rule passed, otherwise a draft), titled "Consolidated …" for a group |
| Notes | The client's notes are not examined yet; each run presents one note per face caption with several note lines (e.g. Trade and other receivables: trade receivables, loss allowance, other receivables, prepayments), listing the accounts behind each line |

## 9. Checking against the answer keys

After a run on a sample engagement, compare it with the answer key:

```bash
npm run --silent --prefix web audit -- check \
  engagements/bayside-co-messy/runs/<run-id>/run.json \
  engagements/bayside-co-messy.answer-key.json
```

It exits 1 when anything expected is missing or anything unexpected appears.
