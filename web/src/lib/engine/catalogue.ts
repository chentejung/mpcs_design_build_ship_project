// The fixed statements template: the statement lines accounts map to, the cycle each belongs to,
// and every caption on the four primary statements with how its figure is rebuilt.
import { round2 } from "./money";
import type { StatementName } from "./types";

export const SOFP: StatementName = "Statement of financial position";
export const PL: StatementName = "Statement of profit or loss";
export const SOCE: StatementName = "Statement of changes in equity";
export const SCF: StatementName = "Statement of cash flows";
export const STATEMENT_NAMES: StatementName[] = [SOFP, PL, SOCE, SCF];

/** Headings that introduce each statement in the client's Word document. */
export const STATEMENT_HEADINGS: Record<StatementName, RegExp[]> = {
  [SOFP]: [/^statement of financial position/i, /^balance sheet/i],
  [PL]: [/^statement of profit or loss/i, /^income statement/i],
  [SOCE]: [/^statement of changes in equity/i],
  [SCF]: [/^statement of cash flows/i, /^cash flow statement/i],
};

export const TRADE_RECEIVABLES = "Trade receivables";
export const REVENUE = "Revenue";
export const IMPAIRMENT = "Impairment losses on trade receivables";
export const CASH = "Cash and cash equivalents";
export const PPE = "Property, plant and equipment";
export const RETAINED_EARNINGS = "Retained earnings";

export type StatementLine = {
  name: string;
  statement: StatementName;
  /** "debit": presented as the debit balance (assets); "credit": presented as its negative. */
  presented: "debit" | "credit";
  cycle: string;
  equity?: boolean;
  /** Retained earnings: the TB is before closing entries, so the year's profit is added. */
  includesProfit?: boolean;
};

/** Statement lines every TB account must map to. */
export const STATEMENT_LINES: StatementLine[] = [
  { name: PPE, statement: SOFP, presented: "debit", cycle: "Fixed assets cycle" },
  { name: "Inventories", statement: SOFP, presented: "debit", cycle: "Purchases cycle" },
  { name: TRADE_RECEIVABLES, statement: SOFP, presented: "debit", cycle: "Revenue cycle" },
  { name: CASH, statement: SOFP, presented: "debit", cycle: "Treasury cycle" },
  { name: "Share capital", statement: SOFP, presented: "credit", cycle: "Equity cycle", equity: true },
  { name: RETAINED_EARNINGS, statement: SOFP, presented: "credit", cycle: "Equity cycle", equity: true, includesProfit: true },
  { name: "Trade and other payables", statement: SOFP, presented: "credit", cycle: "Purchases cycle" },
  { name: REVENUE, statement: PL, presented: "credit", cycle: "Revenue cycle" },
  { name: "Cost of sales", statement: PL, presented: "credit", cycle: "Purchases cycle" },
  { name: "Administrative expenses", statement: PL, presented: "credit", cycle: "Overheads cycle" },
  { name: IMPAIRMENT, statement: PL, presented: "credit", cycle: "Revenue cycle" },
];

/** Line items the revenue cycle examines in depth. */
export const DEEP_LINE_ITEMS = new Set([TRADE_RECEIVABLES, REVENUE, IMPAIRMENT]);

export const lineByName = (name: string) => STATEMENT_LINES.find((l) => l.name.toLowerCase() === name.trim().toLowerCase());

/** Balances the rebuild works from, by statement line, debit positive. */
export type RebuildContext = {
  closing: (line: string) => number;
  opening: (line: string) => number;
  /** Debits and credits posted in the year to the accounts of a line (credits as a positive number). */
  posted: (line: string) => { debits: number; credits: number };
};

export type Caption =
  | { caption: string; kind: "line"; rebuild: (c: RebuildContext) => number }
  /** A figure carried from another statement (rebuilt and compared as that figure). */
  | { caption: string; kind: "carried"; from: [StatementName, string] }
  | { caption: string; kind: "total"; of: string[] };

export const lineFigure = (l: StatementLine) => (c: RebuildContext) => {
  const v = l.presented === "debit" ? c.closing(l.name) : -c.closing(l.name);
  return l.includesProfit ? round2(v + profit(c)) : v;
};

const profit = (c: RebuildContext) => -round2(STATEMENT_LINES.filter((l) => l.statement === PL).reduce((s, l) => s + c.closing(l.name), 0));
const equityLines = STATEMENT_LINES.filter((l) => l.equity);
const openingEquity = (c: RebuildContext) => -round2(equityLines.reduce((s, l) => s + c.opening(l.name), 0));
/** Changes in equity other than profit (TB before closing entries, so retained earnings excludes the year's profit). */
const ownerChanges = (c: RebuildContext) => round2(-equityLines.reduce((s, l) => s + c.closing(l.name), 0) - openingEquity(c));
const decrease = (line: string) => (c: RebuildContext) => -round2(c.closing(line) - c.opening(line));
const line = (name: string): Caption => ({ caption: name, kind: "line", rebuild: lineFigure(lineByName(name)!) });

/** Every caption of the four statements, in presentation order. */
export const LAYOUT: Record<StatementName, Caption[]> = {
  [SOFP]: [
    line(PPE),
    line("Inventories"),
    line(TRADE_RECEIVABLES),
    line(CASH),
    { caption: "Total assets", kind: "total", of: [PPE, "Inventories", TRADE_RECEIVABLES, CASH] },
    line("Share capital"),
    line(RETAINED_EARNINGS),
    { caption: "Total equity", kind: "total", of: ["Share capital", RETAINED_EARNINGS] },
    line("Trade and other payables"),
    { caption: "Total equity and liabilities", kind: "total", of: ["Total equity", "Trade and other payables"] },
  ],
  [PL]: [
    line(REVENUE),
    line("Cost of sales"),
    { caption: "Gross profit", kind: "total", of: [REVENUE, "Cost of sales"] },
    line("Administrative expenses"),
    line(IMPAIRMENT),
    { caption: "Profit for the year", kind: "total", of: ["Gross profit", "Administrative expenses", IMPAIRMENT] },
  ],
  [SOCE]: [
    { caption: "Total equity at 1 January", kind: "line", rebuild: openingEquity },
    { caption: "Profit for the year", kind: "carried", from: [PL, "Profit for the year"] },
    { caption: "Transactions with owners", kind: "line", rebuild: ownerChanges },
    { caption: "Total equity at 31 December", kind: "total", of: ["Total equity at 1 January", "Profit for the year", "Transactions with owners"] },
  ],
  [SCF]: [
    { caption: "Profit for the year", kind: "carried", from: [PL, "Profit for the year"] },
    { caption: "Depreciation", kind: "line", rebuild: (c) => c.posted(PPE).credits },
    { caption: "(Increase)/decrease in inventories", kind: "line", rebuild: decrease("Inventories") },
    { caption: "(Increase)/decrease in trade receivables", kind: "line", rebuild: decrease(TRADE_RECEIVABLES) },
    { caption: "Increase/(decrease) in trade and other payables", kind: "line", rebuild: decrease("Trade and other payables") },
    {
      caption: "Net cash from operating activities",
      kind: "total",
      of: [
        "Profit for the year",
        "Depreciation",
        "(Increase)/decrease in inventories",
        "(Increase)/decrease in trade receivables",
        "Increase/(decrease) in trade and other payables",
      ],
    },
    { caption: "Purchase of property, plant and equipment", kind: "line", rebuild: (c) => -c.posted(PPE).debits },
    { caption: "Net cash used in investing activities", kind: "total", of: ["Purchase of property, plant and equipment"] },
    { caption: "Cash flows from transactions with owners", kind: "line", rebuild: ownerChanges },
    { caption: "Net cash from financing activities", kind: "total", of: ["Cash flows from transactions with owners"] },
    {
      caption: "Net increase in cash and cash equivalents",
      kind: "total",
      of: ["Net cash from operating activities", "Net cash used in investing activities", "Net cash from financing activities"],
    },
    { caption: "Cash and cash equivalents at 1 January", kind: "line", rebuild: (c) => c.opening(CASH) },
    { caption: "Cash and cash equivalents at 31 December", kind: "total", of: ["Net increase in cash and cash equivalents", "Cash and cash equivalents at 1 January"] },
  ],
};

/** Figures that must agree across statements (check c). */
export const CROSS_STATEMENT: { name: string; a: [StatementName, string]; b: [StatementName, string] }[] = [
  { name: "Profit for the year", a: [PL, "Profit for the year"], b: [SOCE, "Profit for the year"] },
  { name: "Closing cash", a: [SOFP, CASH], b: [SCF, "Cash and cash equivalents at 31 December"] },
  { name: "Total equity", a: [SOFP, "Total equity"], b: [SOCE, "Total equity at 31 December"] },
];
