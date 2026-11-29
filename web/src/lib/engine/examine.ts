// The engine: one pure function from an engagement's files, settings, opening balances and confirmed
// preparation to a run result. It never touches storage, a database, the filesystem or a model.
import { accountSets, balanceOf, tbBalances } from "./accounts";
import { DEEP_LINE_ITEMS, lineByName, lineFigure, PL, RETAINED_EARNINGS, STATEMENT_LINES, type RebuildContext } from "./catalogue";
import { Findings } from "./findings";
import { groupByEntry } from "./ledger";
import { accountMapProblems, loadFiles, settingsProblems } from "./load";
import { round2, sum } from "./money";
import { classifyLines, examineRevenueCycle } from "./revenueCycle";
import { compareStatements } from "./statementsComparison";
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
  const early: Problem[] = [...settingsProblems(settings)];
  if (!prior) early.push({ code: "opening-balances-pending", message: "Opening balances are pending: complete last year's engagement or upload last year's audited trial balance and statements." });
  if (early.length) return { outcome: "refused", problems: early };
  const read = await loadFiles(input.files, input.columnMaps, settings);
  if (!read.loaded) return { outcome: "refused", problems: read.problems };
  const data = read.loaded;
  const mapping = accountMapProblems(data.tb, prior, accountMap);
  if (mapping.length) return { outcome: "refused", problems: mapping };
  const sets = accountSets(accountMap, data.tb);
  const { unplaced } = classifyLines(data.journals, sets, classifications);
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

  // The revenue cycle, in depth.
  const cycle = examineRevenueCycle(
    {
      settings,
      opening,
      tb,
      tbFile: data.tbFile,
      journals: data.journals,
      sets,
      classifications,
      listing: data.listing,
      arSchedule: data.arSchedule,
      revenueSchedule: data.revenueSchedule,
      matrix: data.matrix,
    },
    findings,
  );

  // Every other line: last year's audited closing + the year's journal lines = the client's TB.
  const shallowChecks: ShallowCheck[] = [];
  for (const line of STATEMENT_LINES) {
    if (DEEP_LINE_ITEMS.has(line.name)) continue;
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

  const stopped = findings.differences.length > 0;

  // -------------------------------------------------------------------------
  // Rebuilt statements and, when nothing differs, the client-prepared statements
  // -------------------------------------------------------------------------
  const lineBalance = (balances: Record<string, number>) => (name: string) => balanceOf(balances, sets.of(name));
  const ctx: RebuildContext = {
    closing: lineBalance(tb),
    opening: lineBalance(opening),
    posted: (name) => {
      const ls = data.journals.filter((l) => sets.of(name).has(l.account));
      return { debits: sum(ls.filter((l) => l.amount > 0).map((l) => l.amount)), credits: round2(-sum(ls.filter((l) => l.amount < 0).map((l) => l.amount))) };
    },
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
      }
    : { examined: true, reason: null, presentationUnit: comparison.presentationUnit, rows: comparison.rows, differences: comparison.differences, unrecognisedCaptions: comparison.unrecognisedCaptions };

  // -------------------------------------------------------------------------
  // Fluctuations against last year's audited figures (never a difference)
  // -------------------------------------------------------------------------
  const fluctuations: Fluctuation[] = STATEMENT_LINES.map((line) => {
    const currentYear = lineFigure(line)(ctx);
    const priorYear = prior!.statements[line.statement]?.[line.name] ?? 0;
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
    depth: !sets.of(line.name).size ? "not examined" : DEEP_LINE_ITEMS.has(line.name) ? "deep" : "shallow",
  }));
  const names = new Map(data.tb.map((r) => [r.account, r.name]));
  const leadSchedules: LeadSchedule[] = [...DEEP_LINE_ITEMS].map((lineItem) => {
    const accounts = [...sets.of(lineItem)].sort().map((account) => {
      const priorYear = prior!.trialBalance[account] ?? 0;
      const currentYear = tb[account] ?? 0;
      return { account, name: names.get(account) ?? "", component: sets.componentOf(account), priorYear, currentYear, change: round2(currentYear - priorYear) };
    });
    return { lineItem, accounts, totalPriorYear: sum(accounts.map((a) => a.priorYear)), totalCurrentYear: sum(accounts.map((a) => a.currentYear)) };
  });

  // -------------------------------------------------------------------------
  // What a completed engagement publishes as next year's prior
  // -------------------------------------------------------------------------
  const notes = [...cycle.notes];
  let closingBalances: PriorYear | null = null;
  if (!stopped) {
    const reAccount = [...sets.of(RETAINED_EARNINGS)].sort()[0];
    if (reAccount) {
      const profitAccounts = new Set(STATEMENT_LINES.filter((l) => l.statement === PL).flatMap((l) => [...sets.of(l.name)]));
      const balances: Record<string, number> = {};
      for (const [a, v] of Object.entries(tb)) if (!profitAccounts.has(a) && v !== 0) balances[a] = v;
      balances[reAccount] = round2((tb[reAccount] ?? 0) + sum([...profitAccounts].map((a) => tb[a] ?? 0)));
      closingBalances = { yearEnd: settings.yearEnd, balances, trialBalance: { ...tb }, statements: comparison.rebuilt };
    } else {
      notes.push(`No account is mapped to ${lineByName(RETAINED_EARNINGS)!.name}, so the closing balances cannot be closed for next year.`);
    }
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
    rollforwards: cycle.rollforwards,
    leadSchedules,
    shallowChecks,
    coverage,
    statements,
    classifications: cycle.classifications,
    provisionMatrix: cycle.provisionMatrix,
    closingBalances,
    notes,
  };
}
