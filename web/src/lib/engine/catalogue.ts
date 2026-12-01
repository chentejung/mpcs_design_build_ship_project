// The firm's statements template (ADR 0004): the statement lines accounts map to, the cycle each
// belongs to, and every caption on the four primary statements with how its figure is rebuilt.
// Modelled on the primary statements of KPMG's Guide to annual financial statements – Illustrative
// disclosures (2026, IAS 1 version), simplified to a single trading company: no OCI items, no
// non-controlling interests, no associates. Captions are the standard IAS 1 / IAS 7 ones.
import type { CashFlows } from "./cashFlows";
import { round2 } from "./money";
import type { AccountMapping, StatementName } from "./types";

/** The template a run examines against: firm-configured and versioned, never uploaded per engagement. */
export const STATEMENTS_TEMPLATE = {
  name: "IFRS single entity (IAS 1)",
  version: "FY2026 v1",
  basis:
    "Primary statements modelled on KPMG, Guide to annual financial statements – Illustrative disclosures (2026 edition, IAS 1 version), simplified to a single trading company with no OCI items, NCI or associates.",
} as const;

export const SOFP: StatementName = "Statement of financial position";
export const PL: StatementName = "Statement of profit or loss";
export const SOCE: StatementName = "Statement of changes in equity";
export const SCF: StatementName = "Statement of cash flows";
export const STATEMENT_NAMES: StatementName[] = [SOFP, PL, SOCE, SCF];

/** The full titles the template presents (the statement of profit or loss keeps its short key). */
export const STATEMENT_TITLES: Record<StatementName, string> = {
  [SOFP]: "Statement of financial position",
  [PL]: "Statement of profit or loss and other comprehensive income",
  [SOCE]: "Statement of changes in equity",
  [SCF]: "Statement of cash flows",
};

/** Headings that introduce each statement in the client's Word document (older headings included). */
export const STATEMENT_HEADINGS: Record<StatementName, RegExp[]> = {
  [SOFP]: [/^statement of financial position/i, /^balance sheet/i],
  [PL]: [/^statement of profit or loss/i, /^statement of comprehensive income/i, /^income statement/i, /^profit and loss/i],
  [SOCE]: [/^statement of changes in equity/i],
  [SCF]: [/^statement of cash flows/i, /^cash flow statement/i],
};

// ---------------------------------------------------------------------------
// Cycles
// ---------------------------------------------------------------------------
export const REVENUE_CYCLE = "Revenue cycle";

/** Every cycle, in presentation order. Only the revenue cycle is examined in depth. */
export const CYCLES: { name: string; deep: boolean }[] = [
  { name: REVENUE_CYCLE, deep: true },
  { name: "Purchases and payables cycle", deep: false },
  { name: "Fixed assets cycle", deep: false },
  { name: "Treasury and financing cycle", deep: false },
  { name: "Tax cycle", deep: false },
  { name: "Equity cycle", deep: false },
  { name: "Overheads cycle", deep: false },
];

// ---------------------------------------------------------------------------
// Statement lines (what accounts map to)
// ---------------------------------------------------------------------------
export const TRADE_RECEIVABLES = "Trade receivables";
export const REVENUE = "Revenue";
export const IMPAIRMENT = "Impairment loss on trade receivables";
export const CASH = "Cash and cash equivalents";
export const PPE = "Property, plant and equipment";
export const SHARE_CAPITAL = "Share capital";
export const RETAINED_EARNINGS = "Retained earnings";
export const INCOME_TAX = "Income tax expense";

/**
 * How a line's journal postings enter the statement of cash flows. Cash legs of an entry are
 * attributed to the lines of its other legs; the operating lines and working capital are presented
 * by the indirect method from profit before tax.
 */
export type FlowClass =
  | "cash"
  | "operating"
  | "working-capital"
  | "depreciating"
  | "amortising"
  | "interest-received"
  | "interest-paid"
  | "tax"
  | "borrowings"
  | "leases"
  | "share-capital"
  | "dividends";

export type StatementLine = {
  /** Unique name accounts map to; equals the caption except where a caption appears twice. */
  name: string;
  /** The caption presented on the face. */
  caption: string;
  statement: StatementName;
  /** The section the caption sits under on the statement of financial position. */
  section: string | null;
  /** "debit": presented as the debit balance (assets); "credit": presented as its negative. */
  presented: "debit" | "credit";
  cycle: string;
  flow: FlowClass;
  equity?: boolean;
  /** Retained earnings: the TB is before closing entries, so the year's profit is added. */
  includesProfit?: boolean;
  /** Earlier names still accepted in account mappings carried forward. */
  aliases?: string[];
};

const NCA = "Non-current assets";
const CA = "Current assets";
const EQ = "Equity";
const NCL = "Non-current liabilities";
const CL = "Current liabilities";

type LineSpec = Omit<StatementLine, "caption" | "section"> & { caption?: string; section?: string };
const sofp = (section: string, spec: Omit<LineSpec, "statement" | "section">): StatementLine => ({ caption: spec.name, ...spec, statement: SOFP, section });
const pl = (spec: Omit<LineSpec, "statement" | "presented">): StatementLine => ({ caption: spec.name, section: null, ...spec, statement: PL, presented: "credit" });

/** Statement lines every TB account must map to, in presentation order. */
export const STATEMENT_LINES: StatementLine[] = [
  sofp(NCA, { name: PPE, presented: "debit", cycle: "Fixed assets cycle", flow: "depreciating" }),
  sofp(NCA, { name: "Right-of-use assets", presented: "debit", cycle: "Fixed assets cycle", flow: "depreciating" }),
  sofp(NCA, { name: "Intangible assets", presented: "debit", cycle: "Fixed assets cycle", flow: "amortising" }),
  sofp(CA, { name: "Inventories", presented: "debit", cycle: "Purchases and payables cycle", flow: "working-capital" }),
  sofp(CA, { name: TRADE_RECEIVABLES, presented: "debit", cycle: REVENUE_CYCLE, flow: "working-capital" }),
  sofp(CA, { name: "Prepayments and other receivables", presented: "debit", cycle: "Overheads cycle", flow: "working-capital" }),
  sofp(CA, { name: CASH, presented: "debit", cycle: "Treasury and financing cycle", flow: "cash" }),
  sofp(EQ, { name: SHARE_CAPITAL, presented: "credit", cycle: "Equity cycle", flow: "share-capital", equity: true }),
  sofp(EQ, { name: RETAINED_EARNINGS, presented: "credit", cycle: "Equity cycle", flow: "dividends", equity: true, includesProfit: true }),
  sofp(NCL, { name: "Loans and borrowings (non-current)", caption: "Loans and borrowings", presented: "credit", cycle: "Treasury and financing cycle", flow: "borrowings" }),
  sofp(NCL, { name: "Lease liabilities (non-current)", caption: "Lease liabilities", presented: "credit", cycle: "Treasury and financing cycle", flow: "leases" }),
  sofp(NCL, { name: "Deferred tax liabilities", presented: "credit", cycle: "Tax cycle", flow: "tax" }),
  sofp(CL, { name: "Trade and other payables", presented: "credit", cycle: "Purchases and payables cycle", flow: "working-capital" }),
  sofp(CL, { name: "Loans and borrowings (current)", caption: "Loans and borrowings", presented: "credit", cycle: "Treasury and financing cycle", flow: "borrowings" }),
  sofp(CL, { name: "Lease liabilities (current)", caption: "Lease liabilities", presented: "credit", cycle: "Treasury and financing cycle", flow: "leases" }),
  sofp(CL, { name: "Current tax liabilities", presented: "credit", cycle: "Tax cycle", flow: "tax" }),
  sofp(CL, { name: "Provisions", presented: "credit", cycle: "Overheads cycle", flow: "working-capital" }),
  pl({ name: REVENUE, cycle: REVENUE_CYCLE, flow: "operating" }),
  pl({ name: "Cost of sales", cycle: "Purchases and payables cycle", flow: "operating" }),
  pl({ name: "Other income", cycle: "Overheads cycle", flow: "operating" }),
  pl({ name: "Distribution costs", cycle: "Overheads cycle", flow: "operating" }),
  pl({ name: "Administrative expenses", cycle: "Overheads cycle", flow: "operating" }),
  pl({ name: IMPAIRMENT, cycle: REVENUE_CYCLE, flow: "operating", aliases: ["Impairment losses on trade receivables", "Impairment loss on trade receivables and contract assets"] }),
  pl({ name: "Finance income", cycle: "Treasury and financing cycle", flow: "interest-received" }),
  pl({ name: "Finance costs", cycle: "Treasury and financing cycle", flow: "interest-paid" }),
  pl({ name: INCOME_TAX, cycle: "Tax cycle", flow: "tax" }),
];

/** Line items the revenue cycle examines in depth. */
export const DEEP_LINE_ITEMS = new Set([TRADE_RECEIVABLES, REVENUE, IMPAIRMENT]);

const key = (s: string) => s.trim().toLowerCase();
const BY_NAME = new Map(STATEMENT_LINES.flatMap((l) => [l.name, ...(l.aliases ?? [])].map((n) => [key(n), l] as const)));

/** The statement line of a name or one of its earlier names. */
export const lineByName = (name: string) => BY_NAME.get(key(name));

/** The SOCE columns of the template, left to right before the total. */
export const EQUITY_COLUMNS = [SHARE_CAPITAL, RETAINED_EARNINGS] as const;
export const SOCE_OPENING = "Balance at 1 January";
export const SOCE_CLOSING = "Balance at 31 December";

// ---------------------------------------------------------------------------
// Captions and how each is rebuilt
// ---------------------------------------------------------------------------

/** Balances the rebuild works from, by statement line, debit positive. */
export type RebuildContext = {
  closing: (line: string) => number;
  opening: (line: string) => number;
  /** The year's journal entries, as legs by statement line, analysed for the statement of cash flows. */
  flows: CashFlows;
};

type CaptionPlace = {
  /** Unique within its statement: the figure's key in StatementFigures and the run's rows. */
  key: string;
  /** The caption as presented on the face. */
  caption: string;
  section?: string;
  /** SOCE only: the equity column ("Share capital", "Retained earnings"); absent for the total column. */
  column?: string;
  /** Older presented captions still recognised. */
  aliases?: string[];
};

export type Caption = CaptionPlace &
  (
    | { kind: "line"; rebuild: (c: RebuildContext) => number }
    /** A figure carried from another statement (rebuilt and compared as that figure). */
    | { kind: "carried"; from: [StatementName, string] }
    /** A total of earlier captions; `alsoOf` is a second way it must cast (the SOCE total column down). */
    | { kind: "total"; of: string[]; alsoOf?: string[] }
  );

const plLines = STATEMENT_LINES.filter((l) => l.statement === PL);
/** Profit for the year from a pre-closing TB (debit-positive P&L balances, so the sum's negative). */
export const profitOf = (c: Pick<RebuildContext, "closing">) => -round2(plLines.reduce((s, l) => s + c.closing(l.name), 0));

export const lineFigure = (l: StatementLine) => (c: RebuildContext) => {
  const v = l.presented === "debit" ? c.closing(l.name) : -c.closing(l.name);
  return l.includesProfit ? round2(v + profitOf(c)) : v;
};

/** Increase in a credit balance (equity) over the year, before closing entries. */
const creditIncrease = (line: string) => (c: RebuildContext) => -round2(c.closing(line) - c.opening(line));
/** Working-capital change as the cash flow statement presents it: an increase in an asset is negative. */
const workingCapital = (line: string) => (c: RebuildContext) => -round2(c.closing(line) - c.opening(line) - c.flows.excluded(line));

const line = (name: string, extra: Partial<CaptionPlace> = {}): Caption => {
  const l = lineByName(name)!;
  return { key: l.name, caption: l.caption, ...(l.section ? { section: l.section } : {}), ...extra, kind: "line", rebuild: lineFigure(l) };
};
const total = (caption: string, of: string[], extra: Partial<CaptionPlace> & { alsoOf?: string[] } = {}): Caption => ({ key: caption, caption, ...extra, kind: "total", of });
const figure = (caption: string, rebuild: (c: RebuildContext) => number, extra: Partial<CaptionPlace> = {}): Caption => ({ key: caption, caption, ...extra, kind: "line", rebuild });

/** SOCE key of a figure in an equity column ("Dividends (Retained earnings)"); the total column keeps the caption. */
export const equityKey = (caption: string, column?: string) => (column ? `${caption} (${column})` : caption);
const inColumn = (caption: string, column: (typeof EQUITY_COLUMNS)[number], rebuild: (c: RebuildContext) => number): Caption => ({
  key: equityKey(caption, column),
  caption,
  column,
  kind: "line",
  rebuild,
});

const OPS = "Cash flows from operating activities";
const INV = "Cash flows from investing activities";
const FIN = "Cash flows from financing activities";

const OPERATING_ADJUSTMENTS = [
  "Profit before tax",
  "Depreciation",
  "Amortisation",
  "Net finance costs",
  "Change in inventories",
  "Change in trade receivables",
  "Change in prepayments and other receivables",
  "Change in trade and other payables",
  "Change in provisions",
];

/** Every caption of the four statements, in presentation order. */
export const LAYOUT: Record<StatementName, Caption[]> = {
  [SOFP]: [
    line(PPE),
    line("Right-of-use assets"),
    line("Intangible assets"),
    total("Total non-current assets", [PPE, "Right-of-use assets", "Intangible assets"], { section: NCA }),
    line("Inventories"),
    line(TRADE_RECEIVABLES),
    line("Prepayments and other receivables"),
    line(CASH),
    total("Total current assets", ["Inventories", TRADE_RECEIVABLES, "Prepayments and other receivables", CASH], { section: CA }),
    total("Total assets", ["Total non-current assets", "Total current assets"]),
    line(SHARE_CAPITAL),
    line(RETAINED_EARNINGS),
    total("Total equity", [SHARE_CAPITAL, RETAINED_EARNINGS], { section: EQ }),
    line("Loans and borrowings (non-current)"),
    line("Lease liabilities (non-current)"),
    line("Deferred tax liabilities"),
    total("Total non-current liabilities", ["Loans and borrowings (non-current)", "Lease liabilities (non-current)", "Deferred tax liabilities"], { section: NCL }),
    line("Trade and other payables"),
    line("Loans and borrowings (current)"),
    line("Lease liabilities (current)"),
    line("Current tax liabilities"),
    line("Provisions"),
    total("Total current liabilities", ["Trade and other payables", "Loans and borrowings (current)", "Lease liabilities (current)", "Current tax liabilities", "Provisions"], { section: CL }),
    total("Total liabilities", ["Total non-current liabilities", "Total current liabilities"]),
    total("Total equity and liabilities", ["Total equity", "Total liabilities"]),
  ],
  [PL]: [
    line(REVENUE),
    line("Cost of sales"),
    total("Gross profit", [REVENUE, "Cost of sales"]),
    line("Other income"),
    line("Distribution costs"),
    line("Administrative expenses"),
    line(IMPAIRMENT, { aliases: ["Impairment losses on trade receivables", "Impairment loss on trade receivables and contract assets"] }),
    total("Operating profit", ["Gross profit", "Other income", "Distribution costs", "Administrative expenses", IMPAIRMENT], { aliases: ["Results from operating activities"] }),
    line("Finance income"),
    line("Finance costs"),
    total("Net finance costs", ["Finance income", "Finance costs"]),
    total("Profit before tax", ["Operating profit", "Net finance costs"]),
    line(INCOME_TAX),
    total("Profit for the year", ["Profit before tax", INCOME_TAX], { aliases: ["Profit"] }),
    // No item of other comprehensive income is in the template: the caption is always nil.
    figure("Other comprehensive income", () => 0),
    total("Total comprehensive income for the year", ["Profit for the year", "Other comprehensive income"], { aliases: ["Total comprehensive income"] }),
  ],
  [SOCE]: [
    inColumn(SOCE_OPENING, SHARE_CAPITAL, (c) => -c.opening(SHARE_CAPITAL)),
    inColumn(SOCE_OPENING, RETAINED_EARNINGS, (c) => -c.opening(RETAINED_EARNINGS)),
    total(SOCE_OPENING, [equityKey(SOCE_OPENING, SHARE_CAPITAL), equityKey(SOCE_OPENING, RETAINED_EARNINGS)]),
    { key: equityKey("Profit for the year", RETAINED_EARNINGS), caption: "Profit for the year", column: RETAINED_EARNINGS, kind: "carried", from: [PL, "Profit for the year"] },
    total("Profit for the year", [equityKey("Profit for the year", RETAINED_EARNINGS)]),
    // Every other change in retained earnings in the year (the dividends account is mapped there).
    inColumn("Dividends", RETAINED_EARNINGS, creditIncrease(RETAINED_EARNINGS)),
    total("Dividends", [equityKey("Dividends", RETAINED_EARNINGS)]),
    inColumn("Issue of share capital", SHARE_CAPITAL, creditIncrease(SHARE_CAPITAL)),
    total("Issue of share capital", [equityKey("Issue of share capital", SHARE_CAPITAL)], { aliases: ["Issue of ordinary shares"] }),
    {
      key: equityKey(SOCE_CLOSING, SHARE_CAPITAL),
      caption: SOCE_CLOSING,
      column: SHARE_CAPITAL,
      kind: "total",
      of: [equityKey(SOCE_OPENING, SHARE_CAPITAL), equityKey("Issue of share capital", SHARE_CAPITAL)],
    },
    {
      key: equityKey(SOCE_CLOSING, RETAINED_EARNINGS),
      caption: SOCE_CLOSING,
      column: RETAINED_EARNINGS,
      kind: "total",
      of: [equityKey(SOCE_OPENING, RETAINED_EARNINGS), equityKey("Profit for the year", RETAINED_EARNINGS), equityKey("Dividends", RETAINED_EARNINGS)],
    },
    total(SOCE_CLOSING, [equityKey(SOCE_CLOSING, SHARE_CAPITAL), equityKey(SOCE_CLOSING, RETAINED_EARNINGS)], {
      alsoOf: [SOCE_OPENING, "Profit for the year", "Dividends", "Issue of share capital"],
    }),
  ],
  [SCF]: [
    { key: "Profit before tax", caption: "Profit before tax", section: OPS, kind: "carried", from: [PL, "Profit before tax"] },
    figure("Depreciation", (c) => c.flows.depreciation, { section: OPS }),
    figure("Amortisation", (c) => c.flows.amortisation, { section: OPS }),
    figure("Net finance costs", (c) => round2(c.closing("Finance income") + c.closing("Finance costs")), { section: OPS }),
    figure("Change in inventories", workingCapital("Inventories"), { section: OPS }),
    figure("Change in trade receivables", workingCapital(TRADE_RECEIVABLES), { section: OPS }),
    figure("Change in prepayments and other receivables", workingCapital("Prepayments and other receivables"), { section: OPS }),
    figure("Change in trade and other payables", workingCapital("Trade and other payables"), { section: OPS }),
    figure("Change in provisions", workingCapital("Provisions"), { section: OPS }),
    total("Cash generated from operating activities", OPERATING_ADJUSTMENTS, { section: OPS }),
    figure("Interest paid", (c) => c.flows.direct("interest-paid"), { section: OPS }),
    figure("Income tax paid", (c) => c.flows.direct("tax"), { section: OPS }),
    total("Net cash from operating activities", ["Cash generated from operating activities", "Interest paid", "Income tax paid"], { section: OPS }),
    figure("Interest received", (c) => c.flows.direct("interest-received"), { section: INV }),
    figure("Acquisition of property, plant and equipment", (c) => c.flows.direct("depreciating"), { section: INV }),
    figure("Acquisition of intangible assets", (c) => c.flows.direct("amortising"), { section: INV }),
    total("Net cash used in investing activities", ["Interest received", "Acquisition of property, plant and equipment", "Acquisition of intangible assets"], { section: INV }),
    figure("Proceeds from issue of share capital", (c) => c.flows.direct("share-capital"), { section: FIN }),
    figure("Proceeds from loans and borrowings", (c) => c.flows.inflows("borrowings"), { section: FIN }),
    figure("Repayment of borrowings", (c) => c.flows.outflows("borrowings"), { section: FIN }),
    figure("Payment of lease liabilities", (c) => c.flows.direct("leases"), { section: FIN }),
    figure("Dividends paid", (c) => c.flows.direct("dividends"), { section: FIN }),
    total(
      "Net cash from (used in) financing activities",
      ["Proceeds from issue of share capital", "Proceeds from loans and borrowings", "Repayment of borrowings", "Payment of lease liabilities", "Dividends paid"],
      { section: FIN, aliases: ["Net cash from financing activities", "Net cash used in financing activities"] },
    ),
    total("Net increase (decrease) in cash and cash equivalents", ["Net cash from operating activities", "Net cash used in investing activities", "Net cash from (used in) financing activities"], {
      aliases: ["Net increase in cash and cash equivalents", "Net decrease in cash and cash equivalents"],
    }),
    figure("Cash and cash equivalents at 1 January", (c) => c.opening(CASH)),
    total("Cash and cash equivalents at 31 December", ["Net increase (decrease) in cash and cash equivalents", "Cash and cash equivalents at 1 January"]),
  ],
};

/** Section headings each statement may carry (rows with a caption and no amounts). */
export const SECTIONS: Record<StatementName, string[]> = {
  [SOFP]: ["Assets", NCA, CA, "Equity and liabilities", EQ, "Liabilities", NCL, CL],
  [PL]: [],
  [SOCE]: [],
  [SCF]: [OPS, "Adjustments for:", "Changes in:", INV, FIN],
};

/** Figures that must agree across statements (check c). */
export const CROSS_STATEMENT: { name: string; a: [StatementName, string]; b: [StatementName, string] }[] = [
  { name: "Profit for the year", a: [PL, "Profit for the year"], b: [SOCE, "Profit for the year"] },
  { name: "Closing cash", a: [SOFP, CASH], b: [SCF, "Cash and cash equivalents at 31 December"] },
  { name: "Total equity", a: [SOFP, "Total equity"], b: [SOCE, SOCE_CLOSING] },
];

// ---------------------------------------------------------------------------
// Account-mapping targets (note lines) and statement titles
// ---------------------------------------------------------------------------

/**
 * One choice an account can map to: a note line as the disclosure notes present it (e.g. "Loss
 * allowance" under "Trade and other receivables"), grouped under its face caption.
 */
export type AccountTarget = {
  /** What the auditor picks and the mapping table shows, unique, e.g. "Trade receivables – loss allowance". */
  target: string;
  /** The face caption (and disclosure note) it is presented in, e.g. "Trade and other receivables": the group heading. */
  note: string;
  statement: StatementName;
  /** Section on the statement of financial position, or null. */
  section: string | null;
  cycle: string;
  mapping: AccountMapping;
};

/** Every account-mapping target, in presentation order. */
export function accountTargets(): AccountTarget[] {
  return STATEMENT_LINES.flatMap((l): AccountTarget[] => {
    const base = { note: l.caption, statement: l.statement, section: l.section, cycle: l.cycle };
    if (l.name !== TRADE_RECEIVABLES) return [{ ...base, target: l.name, mapping: { lineItem: l.name } }];
    return [
      { ...base, target: "Trade receivables (gross)", mapping: { lineItem: l.name, component: "gross" } },
      { ...base, target: "Trade receivables (loss allowance)", mapping: { lineItem: l.name, component: "loss-allowance" } },
    ];
  });
}

/** The target an account mapping corresponds to (earlier line names included), or null. */
export function targetOfMapping(m: AccountMapping): string | null {
  const l = lineByName(m.lineItem);
  if (!l) return null;
  const t = accountTargets().find((t) => t.mapping.lineItem === l.name && (t.mapping.component ?? null) === (l.name === TRADE_RECEIVABLES ? (m.component ?? "gross") : null));
  return t?.target ?? null;
}

/** The account mapping a target stands for, or null for an unknown target. */
export function mappingOfTarget(target: string): AccountMapping | null {
  return accountTargets().find((t) => t.target === target)?.mapping ?? null;
}

const LONG_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/**
 * A statement's full title for a year-end, e.g. "Statement of profit or loss for the year ended
 * 31 December 2026"; a group's reads "Consolidated statement of …".
 */
export function statementTitle(statement: StatementName, opts: { yearEnd: string; group?: boolean }): string {
  const date = LONG_DATE.format(new Date(`${opts.yearEnd}T00:00:00Z`));
  const base = STATEMENT_TITLES[statement];
  const when = statement === SOFP ? `as at ${date}` : `for the year ended ${date}`;
  const name = opts.group ? `Consolidated ${base.charAt(0).toLowerCase()}${base.slice(1)}` : base;
  return `${name} ${when}`;
}
