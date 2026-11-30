---
status: accepted
---

# The statements template is IAS 1 for a single entity, firm-configured and versioned

The engine compares the client-prepared statements with one fixed **statements template**: the statement lines accounts map to, the cycle each line belongs to, and every caption of the four primary statements with how its figure is rebuilt (`web/src/lib/engine/catalogue.ts`). Version FY2026 v1, "IFRS single entity (IAS 1)", replaces the eleven-line toy template.

**Basis.** The primary statements are modelled on KPMG, *Guide to annual financial statements – Illustrative disclosures* (IFRS Accounting Standards, March 2026 edition, the IAS 1 version), https://assets.kpmg.com/content/dam/kpmgsites/xx/pdf/ifrg/2026/isg-2026-ifs.pdf. We take its structure: a classified statement of financial position, profit or loss by function, a columnar statement of changes in equity and an indirect statement of cash flows. We take the same cash flow classifications: interest paid (including the interest on lease liabilities) in operating, interest received in investing, dividends paid in financing. The captions are the standard IAS 1 and IAS 7 ones. No KPMG text is copied, and the publication is never bundled with the tool.

**Framework.** FY2026 periods use IAS 1. IFRS 18 applies to periods beginning on or after 1 January 2027 and needs its own template version later (operating, investing and financing categories in profit or loss, and management-defined performance measures). It does not replace this one in place: earlier runs keep the version they were examined against.

## Simplifications for a single trading company

- No group: no consolidation, no non-controlling interests, no associates or equity-accounted investees, no discontinued operations, no earnings per share.
- No item of other comprehensive income. The caption "Other comprehensive income" is always nil, so total comprehensive income equals profit for the year.
- Statement of changes in equity: two components (Share capital, Retained earnings) plus the total. The only movements are profit for the year, dividends and issue of share capital. Every change in retained earnings other than profit counts as dividends, because the dividends account maps to Retained earnings and is closed into it at the year-end. The reader also accepts a statement with two year columns that holds the total only. In that case the component columns are not examined.
- Statement of cash flows: the indirect method, starting from profit before tax (the IAS 7 appendix example), with net finance costs added back and interest and tax paid shown separately. KPMG starts from profit for the year, which follows IAS 7 itself. A later version may follow KPMG. The impairment loss on trade receivables stays inside the change in trade receivables, which is presented net of the loss allowance. Disposals of fixed assets have no caption of their own: their proceeds are netted in the acquisition lines.
- Captions that appear twice (Loans and borrowings and Lease liabilities, under both non-current and current liabilities) are separate statement lines, named "(non-current)" and "(current)". The Word reader matches them by the section heading above them, and by their order in the template when there are no headings.

## How the statement of cash flows is rebuilt (ADR 0001)

Code computes every figure. The cash leg of each journal entry is attributed to the statement lines of its other legs. For example, Dr Lease liabilities 800, Dr Finance costs 200, Cr Cash 1,000 is a lease payment of 800 and interest paid of 200. An entry with no cash leg that moves an amount between operating profit or loss and a depreciating or amortising asset is depreciation or amortisation. A non-cash working-capital leg whose other side is not operating, such as an interest accrual, is left out of the working-capital change.

A non-cash entry that has no caption breaks the reconciliation to cash. An example is a share-based payment, Dr staff costs and Cr share capital. The run then adds a note and does not invent a balancing figure. Purchases of fixed assets on credit reconcile, but they show as working capital when paid, not as investing.

## The template is firm-configured, not uploaded

The firm configures the template and versions it. It is not uploaded with each engagement, unlike the client's files. For now, the version is the exported `STATEMENTS_TEMPLATE` constant, and every statements comparison records `{ name, version }` (`RunResult.statements.template`). Later, the engagement will record the version it was opened with, and the firm will choose and maintain versions.

## Considered options

- **Upload the template with each engagement**: rejected. Every engagement would need preparation that belongs to the firm. Runs of the same client could also be compared against different layouts.
- **Read any client layout**: deferred. Exact matching needs a known caption set, and mapping arbitrary layouts is a separate problem (PLAN.md, "arbitrary client layouts").
