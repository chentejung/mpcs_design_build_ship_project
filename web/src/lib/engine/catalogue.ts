// The firm's statements template (ADR 0004): the note lines accounts map to (grouped under the face
// caption each rolls up into), the cycle each belongs to, and every caption on the four primary
// statements with how its figure is rebuilt. The primary statements are modelled on KPMG's Guide to
// annual financial statements – Illustrative disclosures (2026, IAS 1 version); the note lines follow
// the notes of KPMG's guide and of Deloitte's International GAAP Holdings Limited illustrative
// financial statements (31 December 2025), simplified to a single trading company: no OCI items, no
// non-controlling interests, no associates. Captions are the standard IAS 1 / IAS 7 ones.
import type { CashFlows } from "./cashFlows";
import { round2 } from "./money";
import type { AccountMapping, StatementName } from "./types";

/** The template a run examines against: firm-configured and versioned, never uploaded per engagement. */
export const STATEMENTS_TEMPLATE = {
  name: "IFRS single entity (IAS 1)",
  version: "FY2026 v2",
  basis:
    "Primary statements modelled on KPMG, Guide to annual financial statements – Illustrative disclosures (2026 edition, IAS 1 version); accounts map to the note lines the illustrative notes disclose (KPMG; Deloitte, International GAAP Holdings Limited, 2025), simplified to a single trading company with no OCI items, NCI or associates.",
} as const;

export const SOFP: StatementName = "Statement of financial position";
export const PL: StatementName = "Statement of profit or loss";
export const SOCE: StatementName = "Statement of changes in equity";
export const SCF: StatementName = "Statement of cash flows";
export const STATEMENT_NAMES: StatementName[] = [SOFP, PL, SOCE, SCF];

/** The titles the template presents (it has no item of other comprehensive income, so "profit or loss"). */
export const STATEMENT_TITLES: Record<StatementName, string> = {
  [SOFP]: "Statement of financial position",
  [PL]: "Statement of profit or loss",
  [SOCE]: "Statement of changes in equity",
  [SCF]: "Statement of cash flows",
};

/** Headings that introduce each statement in the client's Word document (a group's and older headings included). */
export const STATEMENT_HEADINGS: Record<StatementName, RegExp[]> = {
  [SOFP]: [/^(consolidated )?statement of financial position/i, /^(consolidated )?balance sheet/i],
  [PL]: [
    /^(consolidated )?statement of profit or loss/i,
    /^(consolidated )?statement of comprehensive income/i,
    /^(consolidated )?income statement/i,
    /^(consolidated )?profit and loss/i,
  ],
  [SOCE]: [/^(consolidated )?statement of changes in equity/i],
  [SCF]: [/^(consolidated )?statement of cash flows/i, /^(consolidated )?cash flow statement/i],
};

// ---------------------------------------------------------------------------
// Cycles
// ---------------------------------------------------------------------------
export const REVENUE_CYCLE = "Revenue cycle";
const PURCHASES = "Purchases and payables cycle";
const FIXED_ASSETS = "Fixed assets cycle";
const TREASURY = "Treasury and financing cycle";
const TAX = "Tax cycle";
const EQUITY = "Equity cycle";
const OVERHEADS = "Overheads cycle";

/** Every cycle, in presentation order. Only the revenue cycle is examined in depth. */
export const CYCLES: { name: string; deep: boolean }[] = [
  { name: REVENUE_CYCLE, deep: true },
  { name: PURCHASES, deep: false },
  { name: FIXED_ASSETS, deep: false },
  { name: TREASURY, deep: false },
  { name: TAX, deep: false },
  { name: EQUITY, deep: false },
  { name: OVERHEADS, deep: false },
];

// ---------------------------------------------------------------------------
// Note lines (what accounts map to), grouped under the face caption each rolls up into
// ---------------------------------------------------------------------------
export const TRADE_RECEIVABLES = "Trade receivables";
export const REVENUE = "Revenue";
export const IMPAIRMENT = "Impairment loss on trade receivables";
export const SHARE_CAPITAL = "Share capital";
export const RETAINED_EARNINGS = "Retained earnings";

// Face captions (LAYOUT keys) that more than one note line rolls up into.
export const PPE = "Property, plant and equipment";
export const TRADE_AND_OTHER_RECEIVABLES = "Trade and other receivables";
export const CASH = "Cash and cash equivalents";
export const TRADE_AND_OTHER_PAYABLES = "Trade and other payables";
export const LOANS_NON_CURRENT = "Loans and borrowings (non-current)";
export const LOANS_CURRENT = "Loans and borrowings (current)";
export const FINANCE_INCOME = "Finance income";
export const FINANCE_COSTS = "Finance costs";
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

/**
 * A note line: what an account maps to (AccountMapping.lineItem), named as the illustrative notes
 * disclose it (e.g. "Prepayments" in the trade and other receivables note), rolling up into one face
 * caption. A face caption with a single note line has a line of its own name (e.g. "Inventories").
 */
export type StatementLine = {
  /** Unique name accounts map to (the note line). */
  name: string;
  /** The face caption it rolls up into: the key of a LAYOUT caption of its statement, e.g. "Trade and other receivables". */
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
  /** Earlier names still accepted in account mappings carried forward (FY2026 v1 line names included). */
  aliases?: string[];
};

const NCA = "Non-current assets";
const CA = "Current assets";
const EQ = "Equity";
const NCL = "Non-current liabilities";
const CL = "Current liabilities";

type LineSpec = Omit<StatementLine, "caption" | "section" | "statement" | "presented">;
/** A note line on the statement of financial position, under a face caption (by default one of its own name). */
const sofp = (section: string, presented: "debit" | "credit", spec: LineSpec, caption = spec.name): StatementLine => ({ ...spec, caption, statement: SOFP, section, presented });
const pl = (spec: LineSpec, caption = spec.name): StatementLine => ({ ...spec, caption, statement: PL, section: null, presented: "credit" });

/** Note lines every TB account must map to, in presentation order (each face caption's lines together). */
export const STATEMENT_LINES: StatementLine[] = [
  // Property, plant and equipment by class (KPMG note 21), with motor vehicles as a class of its own.
  sofp(NCA, "debit", { name: "Land and buildings", cycle: FIXED_ASSETS, flow: "depreciating" }, PPE),
  sofp(NCA, "debit", { name: "Plant and equipment", cycle: FIXED_ASSETS, flow: "depreciating", aliases: [PPE, "Plant and machinery"] }, PPE),
  sofp(NCA, "debit", { name: "Fixtures and fittings", cycle: FIXED_ASSETS, flow: "depreciating" }, PPE),
  sofp(NCA, "debit", { name: "Motor vehicles", cycle: FIXED_ASSETS, flow: "depreciating" }, PPE),
  sofp(NCA, "debit", { name: "Right-of-use assets", cycle: FIXED_ASSETS, flow: "depreciating" }),
  sofp(NCA, "debit", { name: "Intangible assets", cycle: FIXED_ASSETS, flow: "amortising" }),
  sofp(CA, "debit", { name: "Inventories", cycle: PURCHASES, flow: "working-capital" }),
  // Trade and other receivables (Deloitte note 31): trade receivables, loss allowance, other receivables,
  // prepayments. Trade receivables is one line with two components, gross and the loss allowance.
  sofp(CA, "debit", { name: TRADE_RECEIVABLES, cycle: REVENUE_CYCLE, flow: "working-capital" }, TRADE_AND_OTHER_RECEIVABLES),
  sofp(CA, "debit", { name: "Other receivables", cycle: OVERHEADS, flow: "working-capital" }, TRADE_AND_OTHER_RECEIVABLES),
  sofp(CA, "debit", { name: "Prepayments", cycle: OVERHEADS, flow: "working-capital", aliases: ["Prepayments and other receivables"] }, TRADE_AND_OTHER_RECEIVABLES),
  // Cash and cash equivalents (KPMG note 19; IAS 7.6: cash on hand and demand deposits).
  sofp(CA, "debit", { name: "Bank balances", cycle: TREASURY, flow: "cash", aliases: [CASH] }, CASH),
  sofp(CA, "debit", { name: "Cash on hand", cycle: TREASURY, flow: "cash", aliases: ["Cash in hand", "Petty cash"] }, CASH),
  sofp(EQ, "credit", { name: SHARE_CAPITAL, cycle: EQUITY, flow: "share-capital", equity: true }),
  sofp(EQ, "credit", { name: RETAINED_EARNINGS, cycle: EQUITY, flow: "dividends", equity: true, includesProfit: true }),
  // Loans and borrowings (KPMG note 28, Deloitte note 32): bank loans and overdrafts.
  sofp(NCL, "credit", { name: "Bank loans (non-current)", cycle: TREASURY, flow: "borrowings", aliases: [LOANS_NON_CURRENT] }, LOANS_NON_CURRENT),
  sofp(NCL, "credit", { name: "Lease liabilities (non-current)", cycle: TREASURY, flow: "leases" }),
  sofp(NCL, "credit", { name: "Deferred tax liabilities", cycle: TAX, flow: "tax" }),
  // Trade and other payables (KPMG note 29, Deloitte note 37).
  sofp(CL, "credit", { name: "Trade payables", cycle: PURCHASES, flow: "working-capital", aliases: [TRADE_AND_OTHER_PAYABLES] }, TRADE_AND_OTHER_PAYABLES),
  sofp(CL, "credit", { name: "Accrued expenses", cycle: PURCHASES, flow: "working-capital", aliases: ["Accruals"] }, TRADE_AND_OTHER_PAYABLES),
  sofp(CL, "credit", { name: "Other taxation and social security", cycle: PURCHASES, flow: "working-capital" }, TRADE_AND_OTHER_PAYABLES),
  sofp(CL, "credit", { name: "Other payables", cycle: PURCHASES, flow: "working-capital" }, TRADE_AND_OTHER_PAYABLES),
  sofp(CL, "credit", { name: "Bank loans (current)", cycle: TREASURY, flow: "borrowings", aliases: [LOANS_CURRENT] }, LOANS_CURRENT),
  sofp(CL, "credit", { name: "Bank overdrafts", cycle: TREASURY, flow: "borrowings" }, LOANS_CURRENT),
  sofp(CL, "credit", { name: "Lease liabilities (current)", cycle: TREASURY, flow: "leases" }),
  sofp(CL, "credit", { name: "Current tax liabilities", cycle: TAX, flow: "tax" }),
  sofp(CL, "credit", { name: "Provisions", cycle: OVERHEADS, flow: "working-capital" }),
  pl({ name: REVENUE, cycle: REVENUE_CYCLE, flow: "operating" }),
  pl({ name: "Cost of sales", cycle: PURCHASES, flow: "operating" }),
  pl({ name: "Other income", cycle: OVERHEADS, flow: "operating" }),
  pl({ name: "Distribution costs", cycle: OVERHEADS, flow: "operating" }),
  pl({ name: "Administrative expenses", cycle: OVERHEADS, flow: "operating" }),
  pl({ name: IMPAIRMENT, cycle: REVENUE_CYCLE, flow: "operating", aliases: ["Impairment losses on trade receivables", "Impairment loss on trade receivables and contract assets"] }),
  pl({ name: FINANCE_INCOME, cycle: TREASURY, flow: "interest-received" }),
  // Finance costs (Deloitte note 11): interest on bank overdrafts and loans, interest on lease liabilities.
  pl({ name: "Interest on bank overdrafts and loans", cycle: TREASURY, flow: "interest-paid", aliases: [FINANCE_COSTS] }, FINANCE_COSTS),
  pl({ name: "Interest on lease liabilities", cycle: TREASURY, flow: "interest-paid" }, FINANCE_COSTS),
  // Income tax expense (KPMG note 14): current tax expense and deferred tax expense.
  pl({ name: "Current tax expense", cycle: TAX, flow: "tax", aliases: [INCOME_TAX] }, INCOME_TAX),
  pl({ name: "Deferred tax expense", cycle: TAX, flow: "tax" }, INCOME_TAX),
];

/** Line items the revenue cycle examines in depth. */
export const DEEP_LINE_ITEMS = new Set([TRADE_RECEIVABLES, REVENUE, IMPAIRMENT]);

const key = (s: string) => s.trim().toLowerCase();
const BY_NAME = new Map(STATEMENT_LINES.flatMap((l) => [l.name, ...(l.aliases ?? [])].map((n) => [key(n), l] as const)));

/**
 * The note line of a name or one of its earlier names. A face caption's name resolves to the note
 * line that took it over (e.g. "Trade and other payables" → "Trade payables"), so never use it to
 * look up a caption: use linesOf.
 */
export const lineByName = (name: string) => BY_NAME.get(key(name));

/** The note lines a face caption rolls up into, in presentation order. */
export const linesOf = (statement: StatementName, caption: string) => STATEMENT_LINES.filter((l) => l.statement === statement && l.caption === caption);

/** A face caption's balance from a balance by note line (debit positive). */
export const captionBalance = (balance: (line: string) => number, statement: StatementName, caption: string) =>
  round2(linesOf(statement, caption).reduce((s, l) => s + balance(l.name), 0));

/** The SOCE columns of the template, left to right before the total. */
export const EQUITY_COLUMNS = [SHARE_CAPITAL, RETAINED_EARNINGS] as const;
export const SOCE_OPENING = "Balance at 1 January";
export const SOCE_CLOSING = "Balance at 31 December";

// ---------------------------------------------------------------------------
// Captions and how each is rebuilt
// ---------------------------------------------------------------------------

/** Balances the rebuild works from, by note line, debit positive. */
export type RebuildContext = {
  closing: (line: string) => number;
  opening: (line: string) => number;
  /** The year's journal entries, as legs by note line, analysed for the statement of cash flows. */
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
  /**
   * Earlier template keys (and presented captions) this caption replaces by their sum, e.g. "Trade
   * receivables" and "Prepayments and other receivables" for "Trade and other receivables": last
   * year's figures recorded under them still give the comparative, and a client's statements that
   * still present them separately are read as this caption.
   */
  formerly?: string[];
  /**
   * Recognised on older layouts only (other comprehensive income): not part of the template's
   * statements, examined only when the client presents it.
   */
  legacy?: boolean;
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

/** A note line's figure as presented (assets positive, liabilities, equity and income positive, expenses negative). */
export const lineFigure = (l: StatementLine) => (c: RebuildContext) => {
  const v = round2(l.presented === "debit" ? c.closing(l.name) : -c.closing(l.name));
  return l.includesProfit ? round2(v + profitOf(c)) : v;
};

/** Increase in a credit balance (equity) over the year, before closing entries. */
const creditIncrease = (line: string) => (c: RebuildContext) => -round2(c.closing(line) - c.opening(line));
/** Working-capital change of a face caption as the cash flow statement presents it: an increase in an asset is negative. */
const workingCapital = (caption: string) => (c: RebuildContext) =>
  -round2(linesOf(SOFP, caption).reduce((s, l) => s + c.closing(l.name) - c.opening(l.name) - c.flows.excluded(l.name), 0));

/** A face caption on the statement of financial position or of profit or loss: the sum of its note lines. */
const face = (statement: StatementName, key: string, extra: Partial<CaptionPlace> = {}): Caption => {
  const lines = linesOf(statement, key);
  if (!lines.length) throw new Error(`No note line rolls up into ${key}.`);
  const section = lines[0].section;
  return {
    key,
    caption: key,
    ...(section ? { section } : {}),
    ...extra,
    kind: "line",
    rebuild: (c) => round2(lines.reduce((s, l) => s + lineFigure(l)(c), 0)),
  };
};
const sofpFace = (k: string, extra: Partial<CaptionPlace> = {}) => face(SOFP, k, extra);
const plFace = (k: string, extra: Partial<CaptionPlace> = {}) => face(PL, k, extra);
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
  "Change in trade and other receivables",
  "Change in trade and other payables",
  "Change in provisions",
];

/** Every caption of the four statements, in presentation order. */
export const LAYOUT: Record<StatementName, Caption[]> = {
  [SOFP]: [
    sofpFace(PPE),
    sofpFace("Right-of-use assets"),
    sofpFace("Intangible assets"),
    total("Total non-current assets", [PPE, "Right-of-use assets", "Intangible assets"], { section: NCA }),
    sofpFace("Inventories"),
    sofpFace(TRADE_AND_OTHER_RECEIVABLES, { formerly: [TRADE_RECEIVABLES, "Prepayments and other receivables"] }),
    sofpFace(CASH),
    total("Total current assets", ["Inventories", TRADE_AND_OTHER_RECEIVABLES, CASH], { section: CA }),
    total("Total assets", ["Total non-current assets", "Total current assets"]),
    sofpFace(SHARE_CAPITAL),
    sofpFace(RETAINED_EARNINGS),
    total("Total equity", [SHARE_CAPITAL, RETAINED_EARNINGS], { section: EQ }),
    sofpFace(LOANS_NON_CURRENT, { caption: "Loans and borrowings" }),
    sofpFace("Lease liabilities (non-current)", { caption: "Lease liabilities" }),
    sofpFace("Deferred tax liabilities"),
    total("Total non-current liabilities", [LOANS_NON_CURRENT, "Lease liabilities (non-current)", "Deferred tax liabilities"], { section: NCL }),
    sofpFace(TRADE_AND_OTHER_PAYABLES),
    sofpFace(LOANS_CURRENT, { caption: "Loans and borrowings" }),
    sofpFace("Lease liabilities (current)", { caption: "Lease liabilities" }),
    sofpFace("Current tax liabilities"),
    sofpFace("Provisions"),
    total("Total current liabilities", [TRADE_AND_OTHER_PAYABLES, LOANS_CURRENT, "Lease liabilities (current)", "Current tax liabilities", "Provisions"], { section: CL }),
    total("Total liabilities", ["Total non-current liabilities", "Total current liabilities"]),
    total("Total equity and liabilities", ["Total equity", "Total liabilities"]),
  ],
  [PL]: [
    plFace(REVENUE),
    plFace("Cost of sales"),
    total("Gross profit", [REVENUE, "Cost of sales"]),
    plFace("Other income"),
    plFace("Distribution costs"),
    plFace("Administrative expenses"),
    plFace(IMPAIRMENT, { aliases: ["Impairment losses on trade receivables", "Impairment loss on trade receivables and contract assets"] }),
    total("Operating profit", ["Gross profit", "Other income", "Distribution costs", "Administrative expenses", IMPAIRMENT], { aliases: ["Results from operating activities"] }),
    plFace(FINANCE_INCOME),
    plFace(FINANCE_COSTS),
    total("Net finance costs", [FINANCE_INCOME, FINANCE_COSTS]),
    total("Profit before tax", ["Operating profit", "Net finance costs"]),
    plFace(INCOME_TAX),
    total("Profit for the year", ["Profit before tax", INCOME_TAX], { aliases: ["Profit"] }),
    // No item of other comprehensive income is in the template: recognised on older layouts only.
    figure("Other comprehensive income", () => 0, { legacy: true }),
    total("Total comprehensive income for the year", ["Profit for the year", "Other comprehensive income"], { aliases: ["Total comprehensive income"], legacy: true }),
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
    figure("Net finance costs", (c) => round2(captionBalance(c.closing, PL, FINANCE_INCOME) + captionBalance(c.closing, PL, FINANCE_COSTS)), { section: OPS }),
    figure("Change in inventories", workingCapital("Inventories"), { section: OPS }),
    figure("Change in trade and other receivables", workingCapital(TRADE_AND_OTHER_RECEIVABLES), {
      section: OPS,
      formerly: ["Change in trade receivables", "Change in prepayments and other receivables"],
    }),
    figure("Change in trade and other payables", workingCapital(TRADE_AND_OTHER_PAYABLES), { section: OPS }),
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
    figure("Cash and cash equivalents at 1 January", (c) => captionBalance(c.opening, SOFP, CASH)),
    total("Cash and cash equivalents at 31 December", ["Net increase (decrease) in cash and cash equivalents", "Cash and cash equivalents at 1 January"]),
  ],
};

/** The presented label of a note line's face caption, e.g. "Loans and borrowings" for "Bank loans (current)". */
export const captionLabel = (l: StatementLine) => LAYOUT[l.statement].find((c) => c.key === l.caption)?.caption ?? l.caption;

/** Last year's audited figure of a caption, from the figures recorded under its key or, before that, under its earlier keys. */
export function auditedFigure(audited: Partial<Record<StatementName, Record<string, number>>>, statement: StatementName, c: Caption): number {
  const figures = audited[statement] ?? {};
  if (c.key in figures) return figures[c.key];
  return round2((c.formerly ?? []).reduce((s, k) => s + (figures[k] ?? 0), 0));
}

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
 * One choice an account can map to: a note line as the disclosure notes present it (e.g. "Trade
 * receivables – loss allowance" under "Trade and other receivables"), grouped under its face caption.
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

export const TRADE_RECEIVABLES_GROSS = "Trade receivables – gross";
export const TRADE_RECEIVABLES_ALLOWANCE = "Trade receivables – loss allowance";
/** Target labels of earlier versions, still understood. */
const FORMER_TARGETS: Record<string, AccountMapping> = {
  "trade receivables (gross)": { lineItem: TRADE_RECEIVABLES, component: "gross" },
  "trade receivables (loss allowance)": { lineItem: TRADE_RECEIVABLES, component: "loss-allowance" },
  "loss allowance": { lineItem: TRADE_RECEIVABLES, component: "loss-allowance" },
};

/** Every account-mapping target, in presentation order. */
export function accountTargets(): AccountTarget[] {
  return STATEMENT_LINES.flatMap((l): AccountTarget[] => {
    const base = { note: captionLabel(l), statement: l.statement, section: l.section, cycle: l.cycle };
    if (l.name !== TRADE_RECEIVABLES) return [{ ...base, target: l.name, mapping: { lineItem: l.name } }];
    return [
      { ...base, target: TRADE_RECEIVABLES_GROSS, mapping: { lineItem: l.name, component: "gross" } },
      { ...base, target: TRADE_RECEIVABLES_ALLOWANCE, mapping: { lineItem: l.name, component: "loss-allowance" } },
    ];
  });
}

/** The target an account mapping corresponds to (earlier line names included), or null. */
export function targetOfMapping(m: AccountMapping): string | null {
  const l = lineByName(m.lineItem);
  if (!l) return null;
  if (l.name === TRADE_RECEIVABLES) return m.component === "loss-allowance" ? TRADE_RECEIVABLES_ALLOWANCE : TRADE_RECEIVABLES_GROSS;
  return l.name;
}

/** The account mapping a target stands for (earlier target labels and line names included), or null for an unknown target. */
export function mappingOfTarget(target: string): AccountMapping | null {
  const exact = accountTargets().find((t) => t.target === target)?.mapping;
  if (exact) return exact;
  const former = FORMER_TARGETS[key(target)];
  if (former) return former;
  const l = lineByName(target);
  return l && l.name !== TRADE_RECEIVABLES ? { lineItem: l.name } : null;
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
