// The statement of cash flows, rebuilt deterministically from the year's journal entries (ADR 0001):
//   - each entry's cash leg is attributed to the statement lines of its other legs (Dr Lease
//     liabilities 800, Dr Finance costs 200, Cr Cash 1,000 is a lease payment of 800 and interest
//     paid of 200);
//   - entries with no cash leg that move amounts between the operating lines (operating P&L and
//     working capital) and the other lines are the indirect method's non-cash items: depreciation
//     and amortisation when the other side is a depreciating or amortising asset, otherwise working
//     capital legs to leave out of the working-capital changes (e.g. an interest accrual).
// Anything else (a non-cash entry between operating P&L and, say, equity) has no caption in the
// template; it is reported as `unexplained`, so the rebuilt statement does not reconcile to cash.
import type { FlowClass } from "./catalogue";
import { round2, sum } from "./money";

/** One journal entry's effect on one statement line, debit positive. */
export type Leg = { line: string; amount: number };

export type CashFlows = {
  /** Cash attributed to the lines of a flow class over the year (inflow positive). */
  direct: (flow: FlowClass) => number;
  /** The entries whose cash for this flow class was an inflow, summed. */
  inflows: (flow: FlowClass) => number;
  /** The entries whose cash for this flow class was an outflow, summed (negative). */
  outflows: (flow: FlowClass) => number;
  /** Non-cash charges to operating P&L against depreciating assets (add-back, positive). */
  depreciation: number;
  /** Non-cash charges to operating P&L against amortising assets. */
  amortisation: number;
  /** Non-cash legs on a working-capital line whose other side is not an operating line. */
  excluded: (line: string) => number;
  /** Operating amounts moved by non-cash entries that no caption explains. */
  unexplained: number;
};

const OPERATING: FlowClass[] = ["operating", "working-capital"];

export function analyseCashFlows(entries: Leg[][], flowOf: (line: string) => FlowClass | null): CashFlows {
  const direct = new Map<FlowClass, number>();
  const inflows = new Map<FlowClass, number>();
  const outflows = new Map<FlowClass, number>();
  const excluded = new Map<string, number>();
  let depreciation = 0;
  let amortisation = 0;
  let unexplained = 0;
  const add = <K>(m: Map<K, number>, k: K, v: number) => m.set(k, round2((m.get(k) ?? 0) + v));

  for (const raw of entries) {
    // One leg per line: an entry's net effect on each line.
    const byLine = new Map<string, number>();
    for (const l of raw) byLine.set(l.line, round2((byLine.get(l.line) ?? 0) + l.amount));
    const legs = [...byLine].map(([line, amount]) => ({ line, amount, flow: flowOf(line) })).filter((l) => l.amount !== 0 && l.flow);
    const hasCash = raw.some((l) => flowOf(l.line) === "cash" && l.amount !== 0);
    const others = legs.filter((l) => l.flow !== "cash");

    if (hasCash) {
      const byFlow = new Map<FlowClass, number>();
      for (const l of others) add(byFlow, l.flow!, -l.amount);
      for (const [flow, cash] of byFlow) {
        add(direct, flow, cash);
        if (cash > 0) add(inflows, flow, cash);
        else add(outflows, flow, cash);
      }
      continue;
    }

    const operating = others.filter((l) => OPERATING.includes(l.flow!));
    const rest = others.filter((l) => !OPERATING.includes(l.flow!));
    if (!operating.length || !rest.length) continue;
    const pnl = sum(operating.filter((l) => l.flow === "operating").map((l) => l.amount));
    for (const l of operating.filter((x) => x.flow === "working-capital")) add(excluded, l.line, l.amount);
    if (pnl === 0) continue;
    const dep = -sum(rest.filter((l) => l.flow === "depreciating").map((l) => l.amount));
    const amort = -sum(rest.filter((l) => l.flow === "amortising").map((l) => l.amount));
    depreciation = round2(depreciation + dep);
    amortisation = round2(amortisation + amort);
    unexplained = round2(unexplained + pnl - dep - amort);
  }

  return {
    direct: (f) => direct.get(f) ?? 0,
    inflows: (f) => inflows.get(f) ?? 0,
    outflows: (f) => outflows.get(f) ?? 0,
    depreciation,
    amortisation,
    excluded: (line) => excluded.get(line) ?? 0,
    unexplained,
  };
}
