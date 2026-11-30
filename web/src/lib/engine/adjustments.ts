// Adjusted statements: the client-prepared statements of an examined run with the auditor's proposed
// adjustments (balanced journal entries) and accepted presentation corrections applied.
// Pure: the effect of each entry on every caption is rebuilt with the same template as the run.
import { analyseCashFlows } from "./cashFlows";
import { lineByName, type RebuildContext } from "./catalogue";
import { sum } from "./money";
import { rebuildStatements } from "./statementsComparison";
import type { AccountMap, RunResult, StatementDifference, StatementName } from "./types";

/** One line of a proposed adjustment: debit positive, credit negative. */
export type AdjustmentLine = { account: string; amount: number };

export type AdjustedRow = {
  statement: StatementName;
  caption: string;
  kind: "line" | "total";
  clientPrepared: number | null;
  /** Effect of the proposed adjustments, in currency units rounded to the presentation unit. */
  adjustments: number;
  /** Accepted corrections of a figure presented wrongly (no journal entry fixes these). */
  corrections: number;
  adjusted: number | null;
  comparative: number | null;
  comparativeCorrection: number;
};

export function adjustStatements(input: {
  result: RunResult;
  accountMap: AccountMap;
  lines: AdjustmentLine[];
  /** Statement differences of this run the auditor accepted. */
  accepted: StatementDifference[];
}): AdjustedRow[] {
  const { result, accountMap, lines, accepted } = input;
  if (!result.statements.examined) throw new Error("The client-prepared statements were not examined in this run, so there is nothing to adjust.");
  const lineOf = (account: string) => {
    const m = accountMap[account];
    if (!m) throw new Error(`Account ${account} is not in the run's account mapping.`);
    return lineByName(m.lineItem)!.name;
  };
  const byLine = (name: string) => lines.filter((l) => lineOf(l.account) === name);
  // The adjustments as a trial balance of their own, with nil opening balances and one journal entry:
  // every rebuild is linear.
  const delta: RebuildContext = {
    closing: (name) => sum(byLine(name).map((l) => l.amount)),
    opening: () => 0,
    flows: analyseCashFlows([lines.map((l) => ({ line: lineOf(l.account), amount: l.amount }))], (name) => lineByName(name)?.flow ?? null),
  };
  const effect = rebuildStatements(delta, result.statements.presentationUnit);
  const correction = (kinds: StatementDifference["kind"][], statement: StatementName, caption: string) =>
    sum(accepted.filter((d) => kinds.includes(d.kind) && d.statement === statement && d.lineItem === caption).map((d) => -d.difference));

  return result.statements.rows.map((r) => {
    const adjustments = effect[r.statement]?.[r.caption] ?? 0;
    const corrections = correction(["statement-amount", "statement-casting"], r.statement, r.caption);
    const comparativeCorrection = correction(["statement-comparative"], r.statement, r.caption);
    return {
      statement: r.statement,
      caption: r.caption,
      kind: r.kind,
      clientPrepared: r.presented,
      adjustments,
      corrections,
      adjusted: r.presented == null ? null : sum([r.presented, adjustments, corrections]),
      comparative: r.comparative == null ? null : sum([r.comparative, comparativeCorrection]),
      comparativeCorrection,
    };
  });
}
