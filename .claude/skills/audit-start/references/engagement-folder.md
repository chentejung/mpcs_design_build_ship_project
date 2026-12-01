# Engagement folder: layout, schedule templates and side files

The CLI (`web/scripts/audit-cli.ts`) reads only what this page describes, through the folder adapter in `web/src/lib/folder`. The engine's slot templates (`SLOT_TEMPLATES` in `web/src/lib/engine/templates.ts`) are the source of truth for each file's sheets and columns; this page explains them for the auditor.

## Layout

```
engagements/<client>-<FYE>/
  engagement.md                 settings (below)
  shared/
    current-tb.xlsx             the client's current TB, before closing entries            (required)
    journals/                   the journal export: one .xlsx, or one per month             (required)
    client-statements.docx      this year's client-prepared statements, all four            (required)
    prior-year-tb.xlsx          last year's audited TB, before closing entries              (required: opening balances)
    prior-year-statements.docx  last year's audited statements                              (required: comparatives)
    account-map.json            confirmed account mapping
    column-map.json             confirmed column mappings for the shared files (optional)
  revenue/                      the revenue cycle
    trade-receivables/          aged-listing.xlsx (required); schedule.xlsx, provision-matrix.xlsx (optional);
                                confirmations.json; column-map.json (optional)
    revenue/                    schedule.xlsx (optional); column-map.json (optional)
    impairment-loss/            (no files: checked from the TB and journals)
  dispositions.json             the auditor's decisions on flags
  adjustments.json              proposed adjustments (written by `adjust add`)
  adjusted-statements.md, .xlsx adjusted figures per statement caption (written by `adjust apply`)
  status.html                   the status page (written by `status`, `run` and `adjust`)
  .status-server.json           the local page server's pid and port (while it runs)
  drafts/                       the orchestrator's scratch files: scan and preview output, narratives
  runs/<run-id>/                one folder per run, never edited: run.json, flags.md, workpapers.xlsx
```

Files must carry the template name (e.g. `schedule.xlsx`). When the auditor uploads a file under another name and it is plainly the same document, offer to rename it; `scan` lists such files as `unexpectedFiles`.

The line-item schedules and the provision matrix are optional: without a schedule the rollforward comes from the journals alone, and without a matrix the run notes that the loss allowance was not re-performed. The prior-year files are required: there is no completed engagement in a folder to carry opening balances from, so a run without them is refused, naming the file.

## engagement.md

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

- **Framework**: IAS 1 or IFRS 18 (IFRS 18 applies to periods beginning on or after 1 Jan 2027 unless early adopted). The line-item skills use it; the engine does not.
- **Presentation unit**: 1 (whole currency units) or 1000 (thousands). Rebuilt figures are rounded to it and must then equal the presented amounts exactly. Defaults to 1.
- **Performance materiality** and **clearly trivial** (required) only rank judgement flags; they never let a difference pass the stop rule.
- **Fluctuation percent** and **fluctuation amount**: a fluctuation needs an explanation when it exceeds both. Default to 10% and the performance materiality.

## Schedule templates

Column names below are what the engine expects. A client file with different headers works once the auditor confirms a column mapping.

| File | Sheet | Columns |
|---|---|---|
| `current-tb.xlsx`, `prior-year-tb.xlsx` | Trial balance | Account, Account name, Debit, Credit, optional Line item |
| `journals/*.xlsx` | Journal lines | Entry number, Date, Account, Account name, Description, Debit, Credit |
| `revenue/trade-receivables/schedule.xlsx` | Journal lines | as journals: every line posted to the receivables and allowance accounts |
| | Rollforward | Movement, Amount |
| | Allowance rollforward (if an allowance exists) | Movement, Amount |
| `revenue/trade-receivables/aged-listing.xlsx` | Aged listing | Customer, Invoice number, Invoice date, Due date, Outstanding, optional Bucket |
| `revenue/trade-receivables/provision-matrix.xlsx` | Provision matrix | Bucket, Gross, Rate, Allowance |
| | Individually assessed (optional) | Customer, Gross, Allowance |
| `revenue/revenue/schedule.xlsx` | Journal lines | as journals: every line posted to revenue |
| | Rollforward | Movement, Amount |

A workbook with a single sheet is read whatever the sheet is called. The journal export must cover every month of the period exactly once, with nothing dated outside it. The Word statements follow the firm's statements template (IFRS single entity (IAS 1), FY2026 v2, ADR 0004): all four primary statements, each the first table after its heading (a group's "Consolidated statement of …" headings, and the older "Statement of profit or loss and other comprehensive income", are recognised too).
- Statement of financial position, statement of profit or loss, statement of cash flows: one column per year, headed by the current and prior year. A row with a caption and no amounts is a section heading ("Non-current liabilities", "Current liabilities"); it tells apart captions that appear twice, such as Loans and borrowings and Lease liabilities. The face presents captions (e.g. Trade and other receivables); the note lines behind them are not on the face. Statements that still present Trade receivables and Prepayments and other receivables separately (template FY2026 v1) are read as their sum.
- Statement of changes in equity: columns Share capital, Retained earnings and Total equity, with one block of rows per year from "Balance at 1 January <year>" to "Balance at 31 December <year>" (profit for the year, dividends, issue of share capital in between). A table with year columns holding the total only is also read; its component columns are then not examined.
- The statement of cash flows uses the indirect method from profit before tax. The engine rebuilds every line from the journals: each entry's cash is attributed to the lines of its other legs, and non-cash charges against fixed assets are the depreciation and amortisation add-backs.

**Movement labels.** Amounts that reduce the balance are shown positive and deducted; FX, reclassifications and other are signed.

- Gross trade receivables: Opening balance, Credit sales, Cash receipts, Credit notes, Write-offs, Foreign exchange, Reclassifications, Closing balance.
- Loss allowance (shown as a positive balance): Opening balance, Impairment charge, Reversals, Write-offs used, Foreign exchange, Closing balance.
- Revenue: Opening balance (nil), Credit sales, Cash sales, Credit notes, Other, Closing balance.

The closing balance should be a formula; a typed number is reported as a possible explanation when a difference exists.

**Ageing buckets** (days past due at the year-end): Not yet due, 1-30 days, 31-60 days, 61-90 days, Over 90 days. Client labels such as "Current" or "91+" are recognised. Rates may be decimals (0.05) or percentages (5%).

## Side files (written only after the auditor confirms)

`shared/account-map.json`: every account on either trial balance, with its note line and, for trade receivables, its component. Only entries with `"confirmed": true` reach the engine; a run is refused while any account lacks one. `scan` lists the accounts still to confirm, with a rule-based suggestion (from the TB's "Line item" column or the account name).
```json
{ "accounts": {
  "1100": { "lineItem": "Trade receivables", "component": "gross", "confirmed": true },
  "1150": { "lineItem": "Trade receivables", "component": "loss-allowance", "confirmed": true },
  "1300": { "lineItem": "Prepayments", "confirmed": true },
  "4000": { "lineItem": "Revenue", "confirmed": true }
} }
```
Note lines (the firm's statements template, IFRS single entity (IAS 1), FY2026 v2; `STATEMENT_LINES` in `web/src/lib/engine/catalogue.ts`): each account maps to the line its note discloses it in, which rolls up into a face caption. By face caption, with the cycle:
- Property, plant and equipment (fixed assets): Land and buildings; Plant and equipment; Fixtures and fittings; Motor vehicles. Right-of-use assets; Intangible assets (fixed assets).
- Inventories (purchases and payables).
- Trade and other receivables: Trade receivables, gross and loss allowance components (revenue cycle, in depth); Other receivables; Prepayments (overheads).
- Cash and cash equivalents (treasury and financing): Bank balances; Cash on hand.
- Share capital; Retained earnings (equity; map the dividends account to Retained earnings too: it is closed into retained earnings at the year-end).
- Loans and borrowings (treasury and financing): Bank loans (non-current); Bank loans (current); Bank overdrafts. Lease liabilities (non-current); Lease liabilities (current).
- Deferred tax liabilities; Current tax liabilities (tax).
- Trade and other payables (purchases and payables): Trade payables; Accrued expenses; Other taxation and social security; Other payables (a suspense account goes here).
- Provisions (overheads).
- Profit or loss: Revenue (revenue cycle, in depth); Cost of sales (purchases and payables); Other income, Distribution costs, Administrative expenses (overheads); Impairment loss on trade receivables (revenue cycle, in depth); Finance income; Finance costs: Interest on bank overdrafts and loans, Interest on lease liabilities (treasury and financing); Income tax expense: Current tax expense, Deferred tax expense (tax).

Map an account to the note line's exact name, including "(current)" or "(non-current)" for bank loans and lease liabilities. Mappings carried forward under an earlier name still count: "Impairment losses on trade receivables", and the FY2026 v1 lines, each read as the note line that took its name over ("Prepayments and other receivables" → Prepayments, "Trade and other payables" → Trade payables, "Cash and cash equivalents" → Bank balances, "Property, plant and equipment" → Plant and equipment, "Loans and borrowings (current)" → Bank loans (current), "Finance costs" → Interest on bank overdrafts and loans, "Income tax expense" → Current tax expense). Re-confirm them against the note lines so the notes group the accounts correctly.

`<folder>/column-map.json`: per file in that folder, template column → the client's header (`"journals"` in `shared/` covers every file in `shared/journals/`). `scan` puts a ready-made proposal in `columnProposals` for each file whose headers do not fit.
```json
{ "journals": { "Entry number": "Doc No.", "Description": "Narrative", "Debit": "Dr", "Credit": "Cr" } }
```

`revenue/trade-receivables/confirmations.json`: the auditor's category for each journal line no rule could place, keyed by the line id `scan` reports (`entry|account|amount`). `"deferred"` leaves the line in Unclassified: the run goes ahead and every flag that rests on it says so. A line whose `suggestion` (the cycle agent's) equals the confirmed category counts as AI-suggested and raises an `ai-classified-line` judgement flag; set `"aiSuggested"` to override.
```json
{ "lines": {
  "JE0331|1100|1250.00": { "category": "credit-sale", "confirmedBy": "auditor", "suggestion": "credit-sale", "reasoning": "Invoice re-booked from suspense; agreed to the signed invoice." }
} }
```
Categories: gross lines use credit-sale, receipt, credit-note, write-off, fx, reclassification; allowance lines use charge, reversal, write-off-used, fx; either may be deferred.

`dispositions.json`: the auditor's decision on each flag, keyed by the flag key shown in `flags.md`.
```json
{ "schedule-vs-tb|Trade receivables|Gross trade receivables|": { "decision": "accepted", "reason": "Receipt JE0251 missing from the schedule", "adjustment": "ADJ-1", "run": "2026-11-28T10-15-30" } }
```

`adjustments.json`: proposed adjustments, appended by `adjust add` from a JSON list. Each names the run and flag it corrects, must balance, and may only use accounts of that run's account mapping; the amount comes from the flag or from the entry the auditor confirmed (`adjust add` warns when the two differ). Mark an adjustment `"posted": true` once the client has posted it, so later runs (which already include it) do not apply it twice.
```json
[{ "adjustment": "ADJ-1", "run": "2026-11-28T10-15-30", "flag": "<flag key>", "description": "Record receipt JE0251 omitted from the schedule",
   "lines": [{ "account": "1000", "debit": 5490 }, { "account": "1100", "credit": 5490 }] }]
```
A statement difference on a figure presented wrongly (`statement-amount`, `statement-casting`, `statement-comparative`) needs no journal entry: accepting it in `dispositions.json` makes `adjust apply` correct that figure as a presentation correction.

## Drafts and narratives

`drafts/` is the orchestrator's scratch space, overwritten freely: `scan.json` and `preview.json` (from `--out`), and `narratives.json`, which the orchestrator assembles from the cycle agents' reports and passes to `run --narratives`:
```json
{ "<flag, difference, statement difference or fluctuation key>": "<narrative>",
  "review|Provision matrix rates": "<a judgement that is not a flag>" }
```
Keys must come from the preview of the same inputs; `run` refuses a key the result does not have, before writing anything.

## Run outputs

`runs/<run-id>/` is written once by `run` and never edited:
- `run.json`: the engine's RunResult (or the refusal and its problems), the settings, every file used with its sha256, the confirmed preparation (column maps, account mapping, classifications), the narratives and the inputs hash `scan` uses to tell whether anything changed since.
- `flags.md`: the outcome; differences that must be fixed (with the explanations the engine tested); statement differences; judgement flags by rank; fluctuations needing explanation; Unclassified lines; coverage; notes; other judgements; files used.
- `workpapers.xlsx`: the workpapers, one sheet per results section (not written for a refused run).
