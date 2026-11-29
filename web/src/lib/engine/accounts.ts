// Account sets by statement line, from the confirmed account mapping.
import { CASH, IMPAIRMENT, REVENUE, TRADE_RECEIVABLES } from "./catalogue";
import type { JournalLine, TbRow } from "./ledger";
import { round2 } from "./money";
import type { AccountMap, TradeReceivablesComponent } from "./types";

export type AccountSets = {
  of: (lineItem: string) => Set<string>;
  gross: Set<string>;
  allowance: Set<string>;
  revenue: Set<string>;
  cash: Set<string>;
  impairment: Set<string>;
  tax: Set<string>;
  fx: Set<string>;
  componentOf: (account: string) => TradeReceivablesComponent | null;
};

export function accountSets(accountMap: AccountMap, tb: TbRow[]): AccountSets {
  const entries = Object.entries(accountMap);
  const where = (pred: (lineItem: string, component?: TradeReceivablesComponent) => boolean) =>
    new Set(entries.filter(([, m]) => pred(m.lineItem.trim().toLowerCase(), m.component)).map(([a]) => a));
  const is = (name: string) => (li: string) => li === name.toLowerCase();
  const names = new Map(tb.map((r) => [r.account, r.name]));
  const byName = (re: RegExp) => new Set(entries.filter(([a, m]) => re.test(`${m.lineItem} ${names.get(a) ?? ""}`)).map(([a]) => a));
  return {
    of: (lineItem) => where(is(lineItem)),
    gross: where((li, c) => li === TRADE_RECEIVABLES.toLowerCase() && c === "gross"),
    allowance: where((li, c) => li === TRADE_RECEIVABLES.toLowerCase() && c === "loss-allowance"),
    revenue: where(is(REVENUE)),
    cash: where(is(CASH)),
    impairment: where(is(IMPAIRMENT)),
    tax: byName(/\b(vat|gst|sales tax|output tax)\b/i),
    fx: byName(/exchange/i),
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
