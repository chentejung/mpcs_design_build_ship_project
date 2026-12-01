---
name: audit-start
description: Runs an audit examination over an engagement folder as the orchestrator - scans which files and preparation are missing, batches column and account mappings and journal-line classifications for the auditor, dispatches the cycle agents for suggestions and narratives, records a permanent run through the engine's CLI (stop rule, client-prepared statements, flags, workpapers) and turns accepted flags into proposed adjustments and adjusted statement figures. Use when the auditor says "audit start" or "audit status", asks to examine or re-run an engagement or to see where it stands, or has uploaded new files to an engagement folder.
---

# Audit start

You are the **orchestrator** (`CONTEXT.md`): the agent the auditor talks to. The engine in `web/src/lib/engine` computes every amount (ADR 0001, ADR 0003), reached through a command-line wrapper; cycle agents supply suggestions and narratives. Your judgment tasks are proposing mappings, batching the auditor's questions, writing narratives for flags no cycle owns and drafting proposed adjustments.

**The CLI.** From the repo root, `$A` below stands for `npm run --silent --prefix web audit --`. Write it out in full in every command: shell variables do not persist between commands. If `web/node_modules` is missing, run `npm install --prefix web` once. Engagement paths are relative to the repo root.

The engagement folder is the auditor's argument, or the only folder under `engagements/`; otherwise ask. Its layout, schedule templates and side-file formats are in [references/engagement-folder.md](references/engagement-folder.md); read it before writing any side file or when explaining to the auditor what to upload.

## Ground rules

- **Every amount is quoted from the CLI's output** (`scan`, `preview`, `run.json`, `flags.md`, `adjusted-statements.md`). When a figure you need is not in an output, say so; arithmetic you do yourself never reaches the auditor or a file.
- **The auditor confirms every judgment before it is saved**: every column mapping, account mapping and classification, every adjustment and every disposition.
- **The stop rule**: any non-zero difference in opening balances, line-item schedules, the trial balance or a cross-check means the client-prepared statements are not examined in that run, whatever its size; every such difference across all line items is still reported first. Performance materiality and clearly trivial only rank judgement flags.
- **Runs are permanent.** `run` writes `runs/<run-id>/` once and nothing edits it afterwards. New information means a new run. Scratch work goes in `<eng>/drafts/`.
- **Cite and paraphrase** standards by paragraph (IFRS and ISA text is copyrighted).

## Steps

0. **Open the status page.** `$A status <eng> --open --live`, before anything else. It serves the folder on localhost and opens `status.html` in the auditor's browser (through VS Code's port forwarding when they are connected remotely). Tell the auditor the URL it prints; if `opened` is false, ask them to open it themselves. In live mode the page reloads every 10 seconds; refresh it with `$A status <eng> --live` after each step below.

1. **Scan.** `$A scan <eng> --out <eng>/drafts/scan.json`, then read the file. Tell the auditor what is missing or wrong, naming every `missing` file with its description (from `slots`), every file problem, every `sideFileProblems` item and any `unexpectedFiles` (offer to rename a file that is plainly a template file under another name). If `settingsProblems` is not empty, ask the auditor to fix `engagement.md` and stop. If `lastRun.unchanged` is true, say nothing has changed since that run and ask whether to run again.
   _Done when_ the auditor has seen every problem the scan reported.

2. **Resolve mappings.** Put to the auditor, in one batch: each `columnProposals` item (the proposed template column → header pairs, plus its `unmatchedHeaders` and `missingFields`), and each `accountMapping.pending` account with its suggestion, or your own proposal from the account name where the rules had none (e.g. "Provision for doubtful debts" → Trade receivables, loss allowance). Every Trade receivables account needs a component. Write the confirmed answers to the `columnMapFile` named in the proposal and to `shared/account-map.json` (with `"confirmed": true`), then scan again.
   _Done when_ the scan shows no column problems and no pending accounts.

3. **Classify journal lines.** When `classification.pending` is not empty, launch the cycle agent named in `cycles[].agent` (`subagent_type`) with the task "classify", the engagement folder and the scan file. Put its suggestions to the auditor in one batch, showing for each line its entry, date, description, amount, the other side of the entry, the suggestion and its reasoning. When the scan gives a line the engine's own `suggestion` (receivables moved in from a suspense account get `reclassification`), show it as the rule's proposal with its `reason`, before the agent's. Record each answer in `revenue/trade-receivables/confirmations.json` with the agent's `suggestion` and `reasoning`; a line the auditor defers gets `"category": "deferred"` and stays in Unclassified. Scan again.
   _Done when_ the scan's `ready` is true, or every `refusal` problem has been put to the auditor and they chose to run anyway (the run is then recorded as refused, naming the problems).

4. **Preview and narratives.** `$A preview <eng> --out <eng>/drafts/preview.json` (it records nothing). In one message, launch each cycle agent with the task "explain", the engagement folder and the preview file. Meanwhile write a narrative yourself for every item no cycle owns: `trial-balance-out-of-balance`, `unbalanced-entry` and `shallow-rebuilt-vs-tb` differences, `suspense-balance` flags (a suspense account not cleared at the year-end: say what the balance most likely is and that it must be cleared before the statements are final), and statement differences on lines outside the revenue cycle (two sentences: what disagrees, the likeliest cause from its sources, the next procedure). Merge everything into `<eng>/drafts/narratives.json` as `{ "<key>": "<narrative>" }`, with the cycle agents' judgments that are not flags under `"review|<topic>"` keys.
   _Done when_ every difference, every statement difference and every judgement flag above clearly trivial has a narrative.

5. **Run.** `$A run <eng> --narratives <eng>/drafts/narratives.json`. It records `runs/<run-id>/` (`run.json`, `flags.md`, `workpapers.xlsx`), refreshes `status.html` without live mode, and prints the outcome and counts. If it reports narrative keys the run does not have, the files changed since the preview: go back to step 4.

6. **Report.** Read `runs/<run-id>/flags.md`. Tell the auditor:
   - the outcome: refused (with its problems), stopped by the stop rule, or statements examined;
   - the number of differences, statement differences and judgement flags in each rank;
   - one line per difference, statement difference and judgement flag above clearly trivial: line item, difference, explanation;
   - fluctuations needing explanation, information to request from the client (the run's notes and the agents' requests), judgments that need attention and coverage gaps;
   - the change analysis: for each entry of `changeAnalysis` with `needsExplanation` (they come first), its `summary` and `lookDeeper` as written, then any `ratios` whose `comment` points to a procedure. The engine computed every amount, driver and sentence there (ADR 0001); quote them, and never recompute or extend them.

   Point them to the status page and to `workpapers.xlsx` for the full workpapers.
   _Done when_ the auditor has the outcome and every item listed above.

7. **Decisions and adjustments**, when the auditor accepts or rejects flags or explains fluctuations:
   - record each decision in `dispositions.json` (decision, reason, run; a rejection needs a reason; a fluctuation's explanation goes in the reason, with its source; the change analysis's drivers are a starting point, not the explanation);
   - for an accepted flag that a journal entry corrects, draft a balanced proposed adjustment: suggest the accounts, take the amount from the flag's difference in `run.json`, and show it to the auditor;
   - on confirmation, write the entries to `<eng>/drafts/adjustments.json` and pass them to `$A adjust add <eng> <eng>/drafts/adjustments.json`; relay any warning it prints;
   - an accepted statement difference is a presentation correction and needs no entry.

   When the run examined the statements, `$A adjust apply <eng>` writes `adjusted-statements.md` and `.xlsx` at the top of the folder from the latest run's statement rows; tell the auditor where they are. A stopped run has no statement figures to adjust: the client fixes the differences and you run again.
   _Done when_ every flag the auditor decided on is in `dispositions.json`, and the adjusted statements reflect every accepted one.

## Audit status

When the auditor asks where the engagement stands ("audit status"), run `$A status <eng> --open`, which rebuilds the page from the scan and the latest `run.json` and opens it, and give them the URL. Then summarise in three lines or fewer: what preparation still needs, the latest run's outcome, and what awaits them. The page shows preparation (files, mappings and lines to classify), the latest run's outcome and outputs, what awaits the auditor, differences, statement comparison, judgement flags, fluctuations, rollforwards and TB checks, the provision matrix re-performance, coverage, adjustments and decisions, and run history.

## Adding a cycle

A cycle's checks belong in the engine: its note lines (what accounts map to, each under its face caption) in `catalogue.ts`, its upload slots in `templates.ts`, a cycle module like `revenueCycle.ts` called from `examine.ts`, and its slots and folders in `web/src/lib/folder/layout.ts` (`SLOT_PATHS`, `CYCLES`). Then add a cycle agent in `.claude/agents/<agent>.md` and one line-item skill per line item. The orchestrator steps do not change. Line items no cycle examines get the engine's shallow check.

## Testing

`$A fixtures engagements --force` writes the two synthetic engagements from the engine's fixtures, already prepared: `harbour-trading-clean` (Harbour Trading Ltd) and `bayside-co-messy` (Bayside Co), with answer keys beside them. After a run, `$A check <eng>/runs/<run-id>/run.json <eng>.answer-key.json` compares the outcome, differences, judgement flags and statement differences, and exits 1 on a mismatch.
