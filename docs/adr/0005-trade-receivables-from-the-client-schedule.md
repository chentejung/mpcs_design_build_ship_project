---
status: accepted
---

# Trade receivables come from the client's schedule, and the journal export explains differences

Until now the run rebuilt gross trade receivables and the loss allowance from last year's audited closing plus every journal line of the year, sorting each line into a movement (credit sale, receipt, credit note, write-off, …). Lines no rule could place had to be classified by the auditor in a Classification step before a run. The client's trade receivables schedule was then compared with that rebuild, movement by movement.

**Decision.** The closing balance of each trade receivables component (gross, e.g. account 1100; loss allowance, e.g. 1150) is worked out from the client's **trade receivables schedule**: last year's audited closing plus the debits less the credits on the schedule's "Journal lines" sheet. It is agreed to the trial balance (`schedule-vs-tb`, a stop-rule difference). When it differs, the run compares the schedule's lines with the journal export's lines on the same accounts and records, with the difference, the lines only in the export, the lines only on the schedule, and the lines whose amount differs, with how much of the difference they explain. A difference no line explains means the trial balance holds an amount neither file carries (a top-side adjustment, or a posting after the export).

**Consequences.**
- The web app has no Classification step: account mapping leads straight to the run, and the run is never refused for an unclassified line.
- The schedule template is the "Journal lines" sheet only; its Rollforward and Allowance rollforward sheets are no longer read. The opening balance is always last year's audited closing, never a figure typed on the schedule.
- The revenue cycle's cross-checks (credit sales against revenue, receipts against cash, the impairment loss against the allowance charge) still use the journal lines the rules place by the other side of their entry; lines no rule places are left out of them.
- The command-line flow (ADR 0002, 0003) may still pass classifications; they show in the run's classified lines and a confirmed AI suggestion is still flagged, but they no longer move any balance.
- The revenue line-item schedule is unchanged.
