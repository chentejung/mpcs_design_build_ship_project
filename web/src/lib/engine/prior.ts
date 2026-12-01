// Last year's audited position from uploaded files, for a client's first year on the platform.
// (A completed engagement publishes the same shape as RunResult.closingBalances.)
import { accountSets, closeYear, tbBalances } from "./accounts";
import { RETAINED_EARNINGS } from "./catalogue";
import { readTrialBalance } from "./ledger";
import { accountMapProblems, slotProblems, yearOf } from "./load";
import { presentedFigures } from "./statementsComparison";
import { readStatements } from "./statementsReader";
import type { AccountMap, PriorYear, Problem, UploadedFile } from "./types";

export async function buildPriorFromFiles(input: {
  priorYearTb: UploadedFile;
  priorYearStatements: UploadedFile;
  /** Last year's year-end, e.g. "2025-12-31". */
  yearEnd: string;
  /** The confirmed account mapping (it must cover every account on last year's TB). */
  accountMap: AccountMap;
  columnMap?: Record<string, string>;
  /** The unit last year's statements were presented in. */
  presentationUnit?: 1 | 1000;
}): Promise<{ prior: PriorYear; problems: [] } | { prior: null; problems: Problem[] }> {
  const unit = input.presentationUnit ?? 1;
  const year = yearOf(input.yearEnd);
  const problems = [
    ...(await slotProblems("priorYearTb", input.priorYearTb, input.columnMap ?? {})),
    // Prior-year statements are checked for columns headed `year` and `year - 1`, relative to the
    // engagement that follows them.
    ...(await slotProblems("priorYearStatements", input.priorYearStatements, {}, { periodStart: `${year + 1}-01-01`, yearEnd: `${year + 1}-12-31` })),
  ];
  if (problems.length) return { prior: null, problems };
  const tbRows = readTrialBalance("priorYearTb", input.priorYearTb, input.columnMap ?? {});
  const mapping = accountMapProblems(tbRows, null, input.accountMap).map((p) => ({ ...p, slot: "priorYearTb" as const }));
  if (mapping.length) return { prior: null, problems: mapping };

  const trialBalance = tbBalances(tbRows);
  const sets = accountSets(input.accountMap, tbRows);
  // Close profit or loss (and dividends) into retained earnings: this year's opening balances.
  const balances = closeYear(trialBalance, sets, new Map(tbRows.map((r) => [r.account, r.name])));
  if (!balances) {
    return { prior: null, problems: [{ slot: "priorYearTb", code: "unmapped-account", message: `No account on last year's trial balance is mapped to ${RETAINED_EARNINGS}, so last year's profit cannot be closed.` }] };
  }

  const read = await readStatements(input.priorYearStatements, { current: year, comparative: year - 1 });
  const statements = presentedFigures(read.statements!, "current", unit);
  return { prior: { yearEnd: input.yearEnd, balances, trialBalance, statements }, problems: [] };
}
