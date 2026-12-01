# Demo cases

Four synthetic engagements are used for testing and the fair demo. Each has an answer key: every stop-rule difference, judgement flag and statement difference the engine must report, with a short `why`. The engine must report all of them and nothing else.

| Client | Variant | Shape | Outcome |
|---|---|---|---|
| Harbour Trading Ltd | `clean` | Small trading company, FY2025 completed on the platform | Statements examined; one transposed Revenue figure (−18,000) |
| Bayside Co | `messy` | Same company shape, with planted revenue-cycle errors | Stopped: 3 differences, 5 flags |
| Meridian Group plc | `group` | Packaging distribution group, consolidated TB, FY2025 completed | Stopped: 3 differences, 9 flags |
| Northwind Foods Ltd | `first-year` | Food wholesaler in its first year on the platform | Statements examined: 7 statement differences, 3 flags |

The generators are `web/src/lib/engine/fixtures.ts` (Harbour, Bayside) and `web/src/lib/engine/demoCases.ts` (Meridian, Northwind). They work forwards from a hand-set FY2023 closing position. FY2024 and FY2025 are posted month by month. FY2026 is posted in full detail, one entry per invoice, credit note and receipt. So opening balances plus the year's journals always equal the closing TB. The statements are worked out the way a preparer would, never by running the engine (ADR 0001).

- **Folders and answer keys:** `npm run audit -- fixtures <dir>` writes them, then `run` and `check` compare a run with a key.
- **Upload files:** `npx tsx scripts/write-demo-files.ts` writes them to `web/demo-files/<client>/`.
- **Demo firm:** `npm run seed:demo` seeds all four clients into "Demo Audit LLP".

**Trade receivables (ADR 0005).** Each client's trade receivables schedule has one sheet, "Journal lines", listing every line of the year on 1100 (gross) and 1150 (loss allowance) with debits and credits. The run works out each closing balance as last year's audited closing plus the schedule's debits less its credits, and agrees it to the TB (`schedule-vs-tb`). When they differ, it compares the schedule's lines with the journal export's lines on the same accounts and lists the transactions that make the difference. No journal line is classified by hand.

- **Bayside:** the schedule is 5,490 above the TB. The journal export explains all of it: JE0251, "Receipt INV-1033 - Harbour Foods" (5 September), is missing from the schedule.
- **Meridian:** the schedule is 4,430 below the TB, and no journal line explains it. The schedule and the journal export agree line for line, so the TB holds the EUR revaluation as a top-side adjustment.

## Meridian Group plc (group)

**Modelled on:** Macfarlane Group PLC, *Annual Report and Accounts 2023* (year ended 31 December 2023), https://www.macfarlanegroup.com/wp-content/uploads/2024/04/Macfarlane-Group-Ltd-Annual-Report-and-Accounts-2023.pdf.

From that report we used the consolidated income statement (p. 84), the consolidated balance sheet (p. 87) and the consolidated cash flow statement (p. 88). We also used these notes:

- note 2, operating profit (depreciation, amortisation, staff costs)
- note 9, goodwill and intangibles
- note 10, property, plant and equipment
- note 11, right-of-use assets
- note 13, trade and other receivables and the expected credit loss provision matrix
- note 15, trade and other payables
- note 16, leases
- note 20, provisions

Figures were scaled to about a tenth and anonymised. No name, segment or figure of the real company appears in the app data. The proportions kept are listed below.

| | Macfarlane 2023 (£000) | Meridian FY2026 (£) |
|---|---|---|
| Revenue | 280,714 | 27,859,680 |
| Gross margin | 37.6% | 35.9% |
| Distribution costs / revenue | 3.7% (most delivery and staff cost in admin) | 4.4% |
| Administrative expenses / revenue | 26.1% | 24.3% |
| Operating margin | 7.9% | 7.0% |
| Goodwill and intangibles / total assets | 40% | 33% |
| Right-of-use assets / total assets | 16% | 15% |
| Trade receivables | ECL provision matrix, 5 ageing buckets, simplified approach | the same, plus one individually assessed customer |
| Accruals and deferred income | one line | accruals and deferred (sublet rent) income, both in Accrued expenses |
| Deferred contingent consideration | in other payables | in other payables |

Deliberate departures from the source:

- **Borrowings:** a five-year term loan (new in 2026) and an overdraft. Macfarlane's bank debt is an invoice-discounting facility.
- **Pension:** no defined-benefit surplus. The template has no line for one.
- **Presentation:** whole pounds rather than £000 (see "Engine finding" below).

**Chart:** 69 accounts across every note line of the statements template:

- PPE: land and buildings, plant, motor vehicles, fixtures and fittings
- right-of-use property and vehicles
- intangibles: goodwill, customer relationships, software
- bank accounts in GBP, EUR and a treasury deposit; petty cash; a bank overdraft
- accrued income, deferred income, contingent consideration and suspense
- revenue: distribution and manufactured packaging
- FX gains and losses, nine administrative expense accounts

**Ledger:** 16 regular customers, one of which (Rhein Verpackung GmbH) pays into the EUR account, plus a customer in administration (individually assessed), a one-off customer that overpaid, and an opening invoice written off. There are 12 monthly journal files. FY2025 has monthly postings, so the change analysis compares month by month.

**Settings:** group engagement, performance materiality 90,000, clearly trivial 4,500, fluctuations above 10% and 100,000.

### Expected results: stopped

| Kind | Line item / movement | Difference | Why |
|---|---|---|---|
| listing-vs-tb | Trade receivables, gross | −15,760 | The aged listing was run on 14 January 2027. It includes credit note CN-0601 (12 January 2027, Albion's December goods returned). |
| schedule-vs-tb | Trade receivables, gross | −4,430 | The year-end revaluation of Rhein Verpackung's EUR invoices was a top-side TB adjustment. Neither the schedule nor the journal export carries it, so no journal line explains the difference. |
| shallow-rebuilt-vs-tb | Other income | −4,430 | Its credit to foreign exchange gains. |

| Judgement flag | Difference | Why |
|---|---|---|
| journal-entry-test (Revenue) | 86,400 | Cut-off: INV-4398 dated 29 December 2026 for goods dispatched on 5 January 2027 |
| journal-entry-test (Revenue) | 250,000 | A round 250,000 "year-end revenue accrual – management estimate" on 31 December, with no document |
| revenue-unusual-account (Revenue) | 250,000 | The same accrual credits revenue against accrued income, not receivables or cash |
| duplicate-invoice (Trade receivables) | 229,910 | INV-4249 (Eastgate Logistics, October) keyed in twice. Eastgate paid once, so the copy is still open |
| listing-after-year-end | −15,760 | CN-0601 is dated after the year-end |
| matrix-arithmetic (Over 90 days) | −22,752 | The rate was updated to 30%, but the allowance column still applies last year's 18% |
| allowance-vs-matrix | −22,752 | The ledger allowance follows the outdated column |
| suspense-balance (Other payables) | −18,640 | An unidentified bank giro credit of 21 December, held in suspense |
| credit-balances | −12,480 | Sterling Laboratories overpaid INV-4330 |

The duplicate-invoice check was added for this case. It flags a credit sale whose description and amount appear in two or more journal entries.

### Change analysis (generated text)

- **Revenue:** "Up 4,249,780 (18.0%) on last year: 4000 Revenue - packaging distribution rose by 3,921,039; December was 538,150 above last December (2,570,080 against 2,031,930); receivable days rose from 41.0 days to 57.3 days." The first procedure is cut-off on the December invoices, starting with INV-4398 of 29 December.
- **Trade receivables:** up 62%. The summary opens with "4,430 of it is in the trial balance but not in the journal export (1100 Trade receivables control)".
- **Bank loans (non-current):** "New this year at 1,750,000 (nil last year): gearing rose from 0.6% to 20.6%." The procedure agrees the 2,500,000 drawdown of 1 July to the loan agreement.
- **Right-of-use assets:** up 55% for the new Daventry distribution centre lease (1,850,000 on 1 July 2026).
- **Bank balances:** the procedure asks what the suspense receipt represents.

## Northwind Foods Ltd (first year)

**Shape:** a single-entity food wholesaler supplying hotels, care homes, pubs and caterers, with a cash-and-carry counter. Revenue is 3.9m and the operating margin falls from 10.0% to 6.5% as food costs rise. It is not modelled on a particular company.

- **Chart:** 53 accounts. The TB's own line-item column gets every account suggested correctly, so first-year mapping is one confirmation.
- **Settings:** performance materiality 30,000, clearly trivial 1,500, fluctuations above 10% and 20,000.
- **First year:** there is no FY2025 engagement on the platform. The auditor uploads last year's audited TB and statements (`prior-year-tb.xlsx`, `prior-year-statements.docx` in its demo files). Opening balances and comparatives are built from them (`buildPriorFromFiles`).

### Expected results: statements examined

Every check before the statements agrees, so the stop rule passes. The comparison then finds the client's presentation errors. `financialStatements.status` is "audited".

| Statement difference | Caption | Difference | Why |
|---|---|---|---|
| statement-casting | P&L: Gross profit | 10,000 | Gross profit typed 10,000 too high; operating profit is right |
| statement-comparative | P&L: Distribution costs | 14,600 | The comparative is last year's draft: the audit moved 14,600 of drivers' agency costs from administrative expenses to distribution costs |
| statement-comparative | P&L: Administrative expenses | −14,600 | The other side |
| statement-amount | SOFP: Trade and other payables | 28,000 | The dilapidations provision is presented within payables |
| statement-amount | SOFP: Provisions | −28,000 | Provisions are presented as nil |
| statement-amount | SCF: Acquisition of PPE | 14,800 | The reach truck bought for cash on 30 December is left out |
| statement-cross-statement | SCF: Cash at 31 December | 14,800 | So the cash flow's closing cash is 14,800 above the balance sheet's |

| Judgement flag | Difference | Why |
|---|---|---|
| ageing-accuracy | 49,180 | NW-7308 is labelled "Not yet due" but is 1–30 days past due |
| journal-entry-test (Revenue) | 18,960 | Cut-off: NW-7399, dated 30 December, for a banquet delivered on 2 January 2027 |
| credit-balances | −3,260 | Ashby Wedding Venues overpaid |

### Change analysis (generated text)

- **Revenue:** "Up 393,970 (11.1%) on last year: 4000 Sales - wholesale accounts rose by 343,810; gross margin fell from 29.0% to 26.0%; receivable days rose from 34.8 days to 39.9 days."
- **Cost of sales:** "Up 397,819 (15.8%) on last year: gross margin fell from 29.0% to 26.0%; payable days rose from 35.3 days to 42.9 days."
- **Right-of-use assets:** up 45% for four refrigerated vans leased on 1 March 2026 (186,000).
- **Administrative expenses:** December postings well above the monthly average. Northwind has no prior-year monthly figures, so the analysis compares months with the year's average.

## Engine finding: presentation in thousands

The engine rounds each rebuilt line to the presentation unit and casts totals from the rounded lines. A preparer forces the totals instead. For a group the size of Meridian in £000, the rebuilt statements then did not agree by 1 in either year:

- total assets against total equity and liabilities
- closing cash on the cash flow against the balance sheet
- total equity on the statement of changes in equity against the balance sheet

Harbour in thousands happens to cast. Meridian is therefore presented in pounds; a test pins that its four statements cast and agree across statements. Rebuilt statements in thousands still need rounding that casts (for example the existing `castToUnit`, applied across statements) before a £000 group can be shown.
