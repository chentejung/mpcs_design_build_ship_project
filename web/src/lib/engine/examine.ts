// The engine: one pure function from an engagement's files, settings, opening balances and confirmed
// preparation to a run result. It never touches storage, a database, the filesystem or a model.
import { accountSets, balanceOf, closeYear, tbBalances } from "./accounts";
import { analyse } from "./analysis";
import { analyseCashFlows } from "./cashFlows";
import { CASH, captionBalance, CYCLES, DEEP_LINE_ITEMS, lineByName, lineFigure, RETAINED_EARNINGS, REVENUE_CYCLE, SCF, SOFP, STATEMENT_LINES, type RebuildContext } from "./catalogue";
import { buildFinancialStatements, priorLineFigure } from "./financialStatements";
import { Findings } from "./findings";
import { groupByEntry } from "./ledger";
import { accountMapProblems, cycleProblems, loadFiles, settingsProblems } from "./load";
import { round2, sum } from "./money";
import { classifyLines, examineRevenueCycle, type CycleOutput } from "./revenueCycle";
import { compareStatements, rebuildStatements } from "./statementsComparison";
import type {
  CoverageEntry,
  EngagementInput,
  Fluctuation,
  LeadSchedule,
  PriorYear,
  Problem,
  RunRefused,
  RunResult,
  ShallowCheck,
  StatementsComparison,
} from "./types";

export async function examineEngagement(input: EngagementInput): Promise<RunResult | RunRefused> {
  const { settings, prior, accountMap, classifications } = input;

  // -------------------------------------------------------------------------
  // Preparation must be complete before any check runs.
  // -------------------------------------------------------------------------
  const early: Problem[] = [...settingsProblems(settings), ...cycleProblems(input.cycles)];
  if (!prior) early.push({ code: "opening-balances-pending", message: "Opening balances are pending: complete last year's engagement or upload last year's audited trial balance and statements." });
  if (early.length) return { outcome: "refused", problems: early };
  // The cycles the auditor chose (absent: every cycle). Only the revenue cycle has in-depth checks;
  // every other line, and the revenue cycle's when it is not chosen, gets the trial-balance check.
  const chosen = new Set(input.cycles ?? CYCLES.map((c) => c.name));
  const deep = chosen.has(REVENUE_CYCLE);
  const isDeep = (lineItem: string) => deep && DEEP_LINE_ITEMS.has(lineItem);
  const read = await loadFiles(input.files, input.columnMaps, settings, chosen);
  if (!read.loaded) return { outcome: "refused", problems: read.problems };
  const data = read.loaded;
  const mapping = accountMapProblems(data.tb, prior, accountMap);
  if (mapping.length) return { outcome: "refused", problems: mapping };
  const sets = accountSets(accountMap, data.tb);
  const { unplaced } = deep ? classifyLines(data.journals, sets, classifications) : { unplaced: [] };
  const open = unplaced.filter((l) => !classifications[l.id]);
  if (open.length) {
    return {
      outcome: "refused",
      problems: open.map((l) => ({
        slot: "journals",
        file: l.file,
        code: "unclassified-line",
        message: `Journal line ${l.id} (${l.date}, ${l.description}) has no confirmed classification; confirm a category or defer it.`,
      })),
    };
  }

  // -------------------------------------------------------------------------
  // Checks
  // -------------------------------------------------------------------------
  const findings = new Findings();
  const tb = tbBalances(data.tb);
  const opening = prior!.balances;
  const TB_SRC = { slot: "currentTb" as const, file: data.tbFile };

  // The trial balance and every journal entry must balance.
  findings.difference({
    kind: "trial-balance-out-of-balance",
    description: "The trial balance does not balance: total debits do not equal total credits.",
    expected: 0,
    actual: sum(Object.values(tb)),
    sources: [TB_SRC],
  });
  for (const [entry, ls] of groupByEntry(data.journals)) {
    const debits = sum(ls.filter((l) => l.amount > 0).map((l) => l.amount));
    const credits = round2(-sum(ls.filter((l) => l.amount < 0).map((l) => l.amount)));
    findings.difference({
      kind: "unbalanced-entry",
      keySuffix: entry,
      description: `Journal entry ${entry} does not balance: debits ${debits}, credits ${credits}.`,
      expected: debits,
      actual: credits,
      sources: ls.map((l) => ({ slot: l.slot, file: l.file, sheet: "Journal lines", row: l.row, entry })),
    });
  }

  // The revenue cycle, in depth, when it is chosen.
  const cycle: CycleOutput = deep
    ? examineRevenueCycle(
        {
          settings,
          opening,
          tb,
          tbFile: data.tbFile,
          journals: data.journals,
          sets,
          classifications,
          listing: data.listing!,
          arSchedule: data.arSchedule,
          revenueSchedule: data.revenueSchedule,
          matrix: data.matrix,
        },
        findings,
      )
    : { rollforwards: [], classifications: [], provisionMatrix: null, notes: [] };

  // Every other line: last year's audited closing + the year's journal lines = the client's TB.
  const shallowChecks: ShallowCheck[] = [];
  for (const line of STATEMENT_LINES) {
    if (isDeep(line.name)) continue;
    const accs = sets.of(line.name);
    if (!accs.size) continue;
    const openingBalance = balanceOf(opening, accs);
    const movements = sum(data.journals.filter((l) => accs.has(l.account)).map((l) => l.amount));
    const rebuiltClosing = round2(openingBalance + movements);
    const tbClosing = balanceOf(tb, accs);
    shallowChecks.push({ lineItem: line.name, accounts: [...accs].sort(), opening: openingBalance, movements, rebuiltClosing, tbClosing, difference: round2(tbClosing - rebuiltClosing) });
    findings.difference({
      kind: "shallow-rebuilt-vs-tb",
      lineItem: line.name,
      description: `${line.name} on the trial balance does not equal last year's audited closing plus the year's journal lines.`,
      expected: rebuiltClosing,
      actual: tbClosing,
      sources: [TB_SRC, { slot: "journals" }, { slot: "prior" }],
    });
  }

  // A suspense account is a holding account: any balance left at year-end is unexplained.
  for (const account of [...sets.suspense].sort()) {
    const balance = tb[account] ?? 0;
    const name = data.tb.find((r) => r.account === account)?.name ?? account;
    findings.judgement({
      kind: "suspense-balance",
      lineItem: sets.lineOf(account),
      keySuffix: account,
      description: `Suspense account ${account} (${name}) is not cleared at the year-end: ${balance > 0 ? "debit" : "credit"} balance of ${Math.abs(balance)}. Find out what it represents and clear it to the right accounts before the statements are finalised; it is presented within ${sets.lineOf(account) ?? "an unmapped line"} only because every account must be mapped.`,
      expected: 0,
      actual: balance,
      sources: [TB_SRC],
    });
  }

  const stopped = findings.differences.length > 0;

  // -------------------------------------------------------------------------
  // Rebuilt statements and, when nothing differs, the client-prepared statements
  // -------------------------------------------------------------------------
  const lineBalance = (balances: Record<string, number>) => (name: string) => balanceOf(balances, sets.of(name));
  const entries = [...groupByEntry(data.journals).values()].map((ls) => ls.map((l) => ({ line: sets.lineOf(l.account) ?? "", amount: l.amount })));
  const ctx: RebuildContext = {
    closing: lineBalance(tb),
    opening: lineBalance(opening),
    flows: analyseCashFlows(entries, (name) => lineByName(name)?.flow ?? null),
  };
  const comparison = compareStatements({ presented: data.statements, ctx, audited: prior!.statements, unit: settings.presentationUnit, file: input.files.clientStatements!.name });
  const statements: StatementsComparison = stopped
    ? {
        examined: false,
        reason: `Stopped: ${findings.differences.length} difference(s) must be fixed before the client-prepared statements are examined.`,
        presentationUnit: settings.presentationUnit,
        rows: [],
        differences: [],
        unrecognisedCaptions: [],
        template: comparison.template,
      }
    : {
        examined: true,
        reason: null,
        presentationUnit: comparison.presentationUnit,
        rows: comparison.rows,
        differences: comparison.differences,
        unrecognisedCaptions: comparison.unrecognisedCaptions,
        template: comparison.template,
      };

  // -------------------------------------------------------------------------
  // Fluctuations against last year's audited figures (never a difference)
  // -------------------------------------------------------------------------
  const fluctuations: Fluctuation[] = STATEMENT_LINES.map((line) => {
    const currentYear = lineFigure(line)(ctx);
    const priorYear = priorLineFigure(line, prior!, sets);
    const change = round2(currentYear - priorYear);
    const changePercent = priorYear === 0 ? null : round2((change / Math.abs(priorYear)) * 100);
    const exceedsPercent = changePercent == null ? change !== 0 : Math.abs(changePercent) > settings.fluctuationPercent;
    return {
      key: `fluctuation|${line.name}`,
      statement: line.statement,
      lineItem: line.name,
      priorYear,
      currentYear,
      change,
      changePercent,
      needsExplanation: Math.abs(change) > settings.fluctuationAmount && exceedsPercent,
    };
  });

  // -------------------------------------------------------------------------
  // Coverage and lead schedules
  // -------------------------------------------------------------------------
  const coverage: CoverageEntry[] = STATEMENT_LINES.map((line) => ({
    lineItem: line.name,
    statement: line.statement,
    cycle: line.cycle,
    depth: !sets.of(line.name).size ? "not examined" : isDeep(line.name) ? "deep" : "shallow",
  }));
  const names = new Map(data.tb.map((r) => [r.account, r.name]));
  const leadSchedules: LeadSchedule[] = [...DEEP_LINE_ITEMS].filter(isDeep).map((lineItem) => {
    const accounts = [...sets.of(lineItem)].sort().map((account) => {
      const priorYear = prior!.trialBalance[account] ?? 0;
      const currentYear = tb[account] ?? 0;
      return { account, name: names.get(account) ?? "", component: sets.componentOf(account), priorYear, currentYear, change: round2(currentYear - priorYear) };
    });
    return { lineItem, accounts, totalPriorYear: sum(accounts.map((a) => a.priorYear)), totalCurrentYear: sum(accounts.map((a) => a.currentYear)) };
  });

  // -------------------------------------------------------------------------
  // The change analysis and key ratios (an initial analytical review; never a difference)
  // -------------------------------------------------------------------------
  const analysis = analyse({ settings, prior: prior!, tb, journals: data.journals, sets, names, ctx, fluctuations, rollforwards: cycle.rollforwards });

  // -------------------------------------------------------------------------
  // What a completed engagement publishes as next year's prior
  // -------------------------------------------------------------------------
  const notes = [...cycle.notes];
  if (!deep) {
    notes.push(
      `The ${REVENUE_CYCLE.toLowerCase()} was not chosen for this run: its lines got the trial-balance check only, and its files and journal-line classifications were not used.`,
    );
  }
  // The rebuilt statement of cash flows reconciles to cash unless a non-cash entry has no caption.
  const unrounded = rebuildStatements(ctx, null);
  const unreconciled = round2(unrounded[SCF]["Cash and cash equivalents at 31 December"] - captionBalance(ctx.closing, SOFP, CASH));
  if (unreconciled !== 0) {
    notes.push(
      `The rebuilt statement of cash flows does not reconcile to cash and cash equivalents by ${unreconciled}: some non-cash journal entries move operating amounts against lines the template has no cash flow caption for, so the rebuilt cash flow figures are an expectation only.`,
    );
  }
  let closingBalances: PriorYear | null = null;
  if (!stopped) {
    const balances = closeYear(tb, sets, names);
    if (balances) closingBalances = { yearEnd: settings.yearEnd, balances, trialBalance: { ...tb }, statements: comparison.rebuilt, monthly: analysis.monthly };
    else notes.push(`No account is mapped to ${RETAINED_EARNINGS}, so the closing balances cannot be closed for next year.`);
  }
  if (statements.unrecognisedCaptions.length) {
    notes.push(`Captions on the client's statements that are not in the template were not examined: ${statements.unrecognisedCaptions.map((c) => `${c.statement}: ${c.caption}`).join("; ")}.`);
  }

  return {
    outcome: stopped ? "stopped" : "statements-examined",
    settings,
    differences: findings.differences,
    judgementFlags: findings.ranked(settings),
    fluctuations,
    changeAnalysis: analysis.changeAnalysis,
    ratios: analysis.ratios,
    rollforwards: cycle.rollforwards,
    leadSchedules,
    shallowChecks,
    coverage,
    statements,
    classifications: cycle.classifications,
    provisionMatrix: cycle.provisionMatrix,
    closingBalances,
    // The four statements and their notes, audited once the stop rule passed, otherwise a draft.
    financialStatements: buildFinancialStatements({ settings, prior: prior!, rebuilt: comparison.rebuilt, sets, tb, names, differences: findings.differences.length }),
    notes,
  };
}
