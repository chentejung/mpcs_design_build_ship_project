---
status: accepted
---

# The statements template is IAS 1 for a single entity, firm-configured and versioned

The engine compares the client-prepared statements with one fixed **statements template**: the note lines accounts map to and the face caption each rolls up into, the cycle each line belongs to, and every caption of the four primary statements with how its figure is rebuilt (`web/src/lib/engine/catalogue.ts`). Version FY2026 v1, "IFRS single entity (IAS 1)", replaced the eleven-line toy template; version FY2026 v2 maps accounts to note lines (below).

**Basis.** The primary statements are modelled on KPMG, *Guide to annual financial statements – Illustrative disclosures* (IFRS Accounting Standards, March 2026 edition, the IAS 1 version), https://assets.kpmg.com/content/dam/kpmgsites/xx/pdf/ifrg/2026/isg-2026-ifs.pdf. We take its structure: a classified statement of financial position, profit or loss by function, a columnar statement of changes in equity and an indirect statement of cash flows. We take the same cash flow classifications: interest paid (including the interest on lease liabilities) in operating, interest received in investing, dividends paid in financing. The captions are the standard IAS 1 and IAS 7 ones. No KPMG text is copied, and the publication is never bundled with the tool.

**Note lines (FY2026 v2).** An account maps to the line its note discloses it in, not to the face caption: the auditor classifies what the client has the way the statements ask for it, and each run presents every caption's note with the accounts behind each line. The note lines follow two illustrative sets:
- KPMG, as above: note 10 (net finance costs), 14 (income tax: current tax expense, deferred tax expense), 19 (cash and cash equivalents: bank balances, demand deposits), 21 (property, plant and equipment by class: land and buildings, plant and equipment, fixtures and fittings), 28 (loans and borrowings: secured bank loans, non-current and current) and 29 (trade and other payables: trade payables, accrued expenses, other payables).
- Deloitte, *International GAAP Holdings Limited – Illustrative financial statements for the year ended 31 December 2025* (IAS Plus, https://www.iasplus.com): note 11 (finance costs: interest on bank overdrafts and loans, interest on lease liabilities), 31 (trade and other receivables: trade receivables, loss allowance, deferred consideration, other receivables, prepayments), 32 (borrowings: bank overdrafts, bank loans) and 37 (trade and other payables: trade payables, other taxation and social security, other payables, accruals).

For a single trading company the template keeps the lines these notes share and that a trading company's chart has:

| Face caption | Note lines |
|---|---|
| Property, plant and equipment | Land and buildings; Plant and equipment; Fixtures and fittings; Motor vehicles |
| Trade and other receivables | Trade receivables (gross and loss allowance); Other receivables; Prepayments |
| Cash and cash equivalents | Bank balances; Cash on hand |
| Loans and borrowings (non-current) | Bank loans (non-current) |
| Loans and borrowings (current) | Bank loans (current); Bank overdrafts |
| Trade and other payables | Trade payables; Accrued expenses; Other taxation and social security; Other payables |
| Finance costs | Interest on bank overdrafts and loans; Interest on lease liabilities |
| Income tax expense | Current tax expense; Deferred tax expense |

Every other caption is its own single note line (Inventories, Revenue, and so on). Trade and other receivables replaces v1's separate face captions Trade receivables and Prepayments and other receivables. Trade receivables stays one note line with two components, gross and the loss allowance, because the database stores a mapping as a line name plus that component and the revenue cycle's checks key on it; the note shows the two as "Trade receivables" and "Loss allowance". Motor vehicles is a class of our own (KPMG has none); deferred consideration and supplier finance lines are left out (no trading company in scope has them). A note is presented for every caption with more than one note line, and the two Loans and borrowings captions and the two Lease liabilities captions each share one note.

Earlier names still work. A v1 line name maps to the note line that took it over (Prepayments and other receivables → Prepayments, Trade and other payables → Trade payables, Cash and cash equivalents → Bank balances, Property, plant and equipment → Plant and equipment, Loans and borrowings (current) → Bank loans (current), Finance costs → Interest on bank overdrafts and loans, Income tax expense → Current tax expense); the face figures are unchanged, and the account-mapping suggestion moves such an account to the note line its name points to within the same caption. Last year's figures recorded under v1's captions give the comparatives of the caption that replaced them (their sum), and a client's statements that still present them separately are read as their sum.

**Titles.** The template presents no item of other comprehensive income, so its second statement is the "Statement of profit or loss", and it no longer presents "Other comprehensive income" or "Total comprehensive income" (they are still read, and examined, when a client presents them). Titles carry the year-end ("Statement of financial position as at 31 December 2026", "… for the year ended 31 December 2026"); a group's read "Consolidated statement of …". A group only changes the titles: the client provides a consolidated trial balance, and the tool does no consolidation.

**Framework.** FY2026 periods use IAS 1. IFRS 18 applies to periods beginning on or after 1 January 2027 and needs its own template version later (operating, investing and financing categories in profit or loss, and management-defined performance measures). It does not replace this one in place: earlier runs keep the version they were examined against.

## Simplifications for a single trading company

- No consolidation: a group's statements come from its consolidated trial balance, with no non-controlling interests, no associates or equity-accounted investees, no discontinued operations, no earnings per share.
- No item of other comprehensive income (see Titles).
- Statement of changes in equity: two components (Share capital, Retained earnings) plus the total. The only movements are profit for the year, dividends and issue of share capital. Every change in retained earnings other than profit counts as dividends, because the dividends account maps to Retained earnings and is closed into it at the year-end. The reader also accepts a statement with two year columns that holds the total only. In that case the component columns are not examined.
- Statement of cash flows: the indirect method, starting from profit before tax (the IAS 7 appendix example), with net finance costs added back and interest and tax paid shown separately. KPMG starts from profit for the year, which follows IAS 7 itself. A later version may follow KPMG. The impairment loss on trade receivables stays inside the change in trade and other receivables, which is presented net of the loss allowance. Disposals of fixed assets have no caption of their own: their proceeds are netted in the acquisition lines.
- Captions that appear twice (Loans and borrowings and Lease liabilities, under both non-current and current liabilities) are separate captions with their own note lines, named "(non-current)" and "(current)". The Word reader matches them by the section heading above them, and by their order in the template when there are no headings.

## How the statement of cash flows is rebuilt (ADR 0001)

Code computes every figure. The cash leg of each journal entry is attributed to the statement lines of its other legs. For example, Dr Lease liabilities 800, Dr Finance costs 200, Cr Cash 1,000 is a lease payment of 800 and interest paid of 200. An entry with no cash leg that moves an amount between operating profit or loss and a depreciating or amortising asset is depreciation or amortisation. A non-cash working-capital leg whose other side is not operating, such as an interest accrual, is left out of the working-capital change.

A non-cash entry that has no caption breaks the reconciliation to cash. An example is a share-based payment, Dr staff costs and Cr share capital. The run then adds a note and does not invent a balancing figure. Purchases of fixed assets on credit reconcile, but they show as working capital when paid, not as investing.

## The template is firm-configured, not uploaded

The firm configures the template and versions it. It is not uploaded with each engagement, unlike the client's files. For now, the version is the exported `STATEMENTS_TEMPLATE` constant, and every statements comparison records `{ name, version }` (`RunResult.statements.template`). Later, the engagement will record the version it was opened with, and the firm will choose and maintain versions.

## Considered options

- **Upload the template with each engagement**: rejected. Every engagement would need preparation that belongs to the firm. Runs of the same client could also be compared against different layouts.
- **Map accounts to face captions and keep the notes outside the template** (v1): replaced in v2. The auditor could not show which accounts make up each line of a note, and a misclassification between, say, trade receivables and prepayments was invisible because both sat in one caption.
- **Store a note-line field beside the face caption in each mapping**: rejected for now. It needs a database change for no gain while every note line rolls up into exactly one caption; the trade receivables components already use the one extra field the mapping has.
- **Read any client layout**: deferred. Exact matching needs a known caption set, and mapping arbitrary layouts is a separate problem (PLAN.md, "arbitrary client layouts").
