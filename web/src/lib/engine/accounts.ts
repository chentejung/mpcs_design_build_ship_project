// Account sets by note line (statement line), from the confirmed account mapping.
import { IMPAIRMENT, lineByName, PL, RETAINED_EARNINGS, REVENUE, STATEMENT_LINES, TRADE_RECEIVABLES } from "./catalogue";
import type { JournalLine, TbRow } from "./ledger";
import { round2, sum } from "./money";
import type { AccountMap, TradeReceivablesComponent } from "./types";

const CASH_LINES = new Set(STATEMENT_LINES.filter((l) => l.flow === "cash").map((l) => l.name.toLowerCase()));

export type AccountSets = {
  of: (lineItem: string) => Set<string>;
  /** The statement line an account maps to (its current name, even when mapped by an earlier one). */
  lineOf: (account: string) => string | null;
  gross: Set<string>;
  allowance: Set<string>;
  revenue: Set<string>;
  cash: Set<string>;
  impairment: Set<string>;
  tax: Set<string>;
  fx: Set<string>;
  /** Suspense accounts, by their name on the trial balance: holding accounts that should be nil at year-end. */
  suspense: Set<string>;
  componentOf: (account: string) => TradeReceivablesComponent | null;
};

export function accountSets(accountMap: AccountMap, tb: TbRow[]): AccountSets {
  // Mappings carried forward under a line's earlier name count as the line's current name.
  const entries = Object.entries(accountMap).map(([a, m]) => [a, { ...m, lineItem: lineByName(m.lineItem)?.name ?? m.lineItem }] as const);
  const canonical = new Map(entries.map(([a, m]) => [a, m.lineItem]));
  const where = (pred: (lineItem: string, component?: TradeReceivablesComponent) => boolean) =>
    new Set(entries.filter(([, m]) => pred(m.lineItem.trim().toLowerCase(), m.component)).map(([a]) => a));
  const is = (name: string) => (li: string) => li === (lineByName(name)?.name ?? name).toLowerCase();
  const names = new Map(tb.map((r) => [r.account, r.name]));
  const byName = (re: RegExp) => new Set(entries.filter(([a, m]) => re.test(`${m.lineItem} ${names.get(a) ?? ""}`)).map(([a]) => a));
  const memo = new Map<string, Set<string>>();
  return {
    of: (lineItem) => {
      if (!memo.has(lineItem)) memo.set(lineItem, where(is(lineItem)));
      return memo.get(lineItem)!;
    },
    lineOf: (account) => canonical.get(account) ?? null,
    gross: where((li, c) => li === TRADE_RECEIVABLES.toLowerCase() && c === "gross"),
    allowance: where((li, c) => li === TRADE_RECEIVABLES.toLowerCase() && c === "loss-allowance"),
    revenue: where(is(REVENUE)),
    // Every note line of cash and cash equivalents (bank balances, cash on hand).
    cash: where((li) => CASH_LINES.has(li)),
    impairment: where(is(IMPAIRMENT)),
    tax: byName(/\b(vat|gst|sales tax|output tax)\b/i),
    fx: byName(/exchange/i),
    suspense: new Set(tb.filter((r) => /\bsuspense\b/i.test(r.name)).map((r) => r.account)),
    componentOf: (a) => accountMap[a]?.component ?? null,
  };
}

export const balanceOf = (balances: Record<string, number>, accounts: Set<string>) =>
  round2([...accounts].reduce((s, a) => s + (balances[a] ?? 0), 0));

export const tbBalances = (tb: TbRow[]) => {
  const out: Record<string, number> = {};
  for (const r of tb) out[r.account] = round2((out[r.account] ?? 0) + r.balance);
  return out;
};

export const postedTo = (journals: JournalLine[], accounts: Set<string>) => journals.filter((l) => accounts.has(l.account));

/**
 * Closes a pre-closing TB for next year's opening balances: every profit or loss account, and every
 * other account mapped to Retained earnings (such as dividends), into the retained earnings account
 * (the one named "retained", else the lowest-numbered). Null when no account maps to Retained earnings.
 */
export function closeYear(tb: Record<string, number>, sets: AccountSets, names: Map<string, string>): Record<string, number> | null {
  const re = [...sets.of(RETAINED_EARNINGS)].filter((a) => a in tb).sort();
  const reAccount = re.find((a) => /retained|accumulated/i.test(names.get(a) ?? "")) ?? re[0];
  if (!reAccount) return null;
  const closed = new Set([...STATEMENT_LINES.filter((l) => l.statement === PL).flatMap((l) => [...sets.of(l.name)]), ...re]);
  const balances: Record<string, number> = {};
  for (const [a, v] of Object.entries(tb)) if (!closed.has(a) && v !== 0) balances[a] = v;
  balances[reAccount] = sum([...closed].map((a) => tb[a] ?? 0));
  return balances;
}
