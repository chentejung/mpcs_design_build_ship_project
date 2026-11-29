// Two synthetic engagements, generated in memory, for tests and the demo seed:
//   clean ("Harbour Trading Ltd"): every check before the statements agrees; one transposed figure
//                                  (Revenue) on the client's statement of profit or loss.
//   messy ("Bayside Co"):          planted misstatements in the revenue cycle, so the stop rule fires.
// The generator works forwards (transactions → ledger → client files). Expected results in the
// answer keys come from the plant definitions, never from running the engine.
// Ported from .claude/skills/audit-start/scripts/dev/generate-fixtures.mjs, extended to all four
// statements. Uses the `docx` dev dependency, so import it from tests and scripts only.
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import * as XLSX from "xlsx";
import type {
  AccountMap,
  Classifications,
  ColumnMaps,
  EngagementFiles,
  EngagementSettings,
  PriorYear,
  StatementFigures,
  StatementName,
  UploadedFile,
} from "./types";

export type FixtureVariant = "clean" | "messy";

export type ExpectedItem = { kind: string; lineItem: string | null; movement: string | null; difference: number; why: string };
export type ExpectedStatementItem = { kind: string; statement: StatementName; lineItem: string; difference: number; why: string };

export type AnswerKey = {
  variant: FixtureVariant;
  client: string;
  outcome: "stopped" | "statements-examined";
  /** Stop-rule differences, every one of them. */
  differences: ExpectedItem[];
  /** Judgement flags (ranked, never stopping the run). */
  judgementFlags: ExpectedItem[];
  /** Statements comparison differences (only when the statements are examined). */
  statementDifferences: ExpectedStatementItem[];
  /** Journal lines the rules can't place that the ready-made classifications defer. */
  deferredLines: { id: string; description: string; amount: number }[];
  notes: string[];
};

export type Fixture = {
  variant: FixtureVariant;
  client: string;
  settings: EngagementSettings;
  /** This year's (FY2026) files by slot. */
  files: EngagementFiles;
  /** Last year's audited files, for a client's first year on the platform. */
  priorFiles: { priorYearTb: UploadedFile; priorYearStatements: UploadedFile };
  /** Last year's audited position, as a completed FY2025 engagement would publish it. */
  prior: PriorYear;
  /** Confirmed column mappings (only the messy client's journal export needs one). */
  columnMaps: ColumnMaps;
  /** Confirmed account mapping: every TB account. */
  accountMap: AccountMap;
  /** Confirmed classifications of the journal lines the rules can't place. */
  classifications: Classifications;
  answerKey: AnswerKey;
};

export const FIXTURE_CLIENTS: Record<FixtureVariant, string> = { clean: "Harbour Trading Ltd", messy: "Bayside Co" };

const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: number[]) => round2(xs.reduce((s, x) => s + x, 0));
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86400000).toISOString().slice(0, 10);
const YE = "2026-12-31";
const PY_YE = "2025-12-31";

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ACCOUNTS: Record<string, [string, string]> = {
  "1000": ["Cash at bank", "Cash and cash equivalents"],
  "1100": ["Trade receivables control", "Trade receivables"],
  "1150": ["Loss allowance on trade receivables", "Trade receivables"],
  "1200": ["Inventory", "Inventories"],
  "1500": ["Property, plant and equipment", "Property, plant and equipment"],
  "2000": ["Trade payables", "Trade and other payables"],
  "2900": ["Suspense", "Trade and other payables"],
  "3000": ["Share capital", "Share capital"],
  "3100": ["Retained earnings", "Retained earnings"],
  "4000": ["Revenue", "Revenue"],
  "5000": ["Cost of sales", "Cost of sales"],
  "6000": ["Administrative expenses", "Administrative expenses"],
  "6100": ["Impairment losses on trade receivables", "Impairment losses on trade receivables"],
};
const PNL = ["4000", "5000", "6000", "6100"];
const RATES = [0.005, 0.02, 0.05, 0.15, 0.5];
const BUCKETS = ["Not yet due", "1-30 days", "31-60 days", "61-90 days", "Over 90 days"];
const bucketOf = (due: string) => {
  const dpd = Math.round((Date.parse(YE) - Date.parse(due)) / 86400000);
  return dpd <= 0 ? 0 : dpd <= 30 ? 1 : dpd <= 60 ? 2 : dpd <= 90 ? 3 : 4;
};

type Line = { entry: string; date: string; account: string; description: string; amount: number };
type Tb = Record<string, number>;
type Invoice = {
  no: string;
  customer: string;
  date: string;
  amount: number;
  pay?: string;
  writeOff?: string;
  overpay?: number;
  opening?: boolean;
  credited: number;
  received: number;
};

function build(variant: FixtureVariant) {
  const messy = variant === "messy";
  const rand = rng(20261231);
  const entries: { date: string; description: string; lines: { account: string; amount: number }[] }[] = [];
  const je = (date: string, description: string, lines: { account: string; amount: number }[]) => entries.push({ date, description, lines });

  // Opening receivables (last year's audited closing): invoices paid or written off this year.
  const invoices: Invoice[] = [
    { no: "INV-0950", customer: "Pemberton & Sons", date: "2025-11-20", amount: 6200, pay: "2026-01-14" },
    { no: "INV-0961", customer: "Lim Trading", date: "2025-12-05", amount: 4800, pay: "2026-01-20" },
    { no: "INV-0970", customer: "Harbour Foods", date: "2025-12-15", amount: 7400, pay: "2026-02-03" },
    { no: "INV-0975", customer: "Northgate Supplies", date: "2025-12-20", amount: 3900, pay: "2026-01-22" },
    { no: "INV-0901", customer: "Orchid Retail", date: "2025-07-10", amount: 1100, writeOff: "2026-06-30" },
    { no: "INV-0980", customer: "Kestrel Stores", date: "2025-12-22", amount: 2600, pay: "2026-02-10" },
  ].map((i) => ({ ...i, opening: true, credited: 0, received: 0 }));
  const PY_AR = sum(invoices.map((i) => i.amount)); // 26,000
  const PY_ALLOWANCE = 1500;

  // This year's credit sales: monthly invoices per customer, paid after the customer's usual days.
  const customers = [
    { name: "Pemberton & Sons", days: 25 },
    { name: "Lim Trading", days: 35 },
    { name: "Harbour Foods", days: 45 },
    { name: "Northgate Supplies", days: 30 },
    { name: "Orchid Retail", days: 60 },
  ];
  let n = 1000;
  for (let m = 1; m <= 12; m++) {
    for (const c of customers) {
      const date = `2026-${String(m).padStart(2, "0")}-${String(3 + Math.floor(rand() * 20)).padStart(2, "0")}`;
      const amount = Math.round((2000 + rand() * 7000) / 10) * 10;
      invoices.push({ no: `INV-${++n}`, customer: c.name, date, amount, pay: addDays(date, c.days + Math.floor(rand() * 6)), credited: 0, received: 0 });
    }
  }
  // Kestrel Stores goes into administration: its September invoices are never paid.
  invoices.push({ no: "INV-1100", customer: "Kestrel Stores", date: "2026-09-05", amount: 3200, credited: 0, received: 0 });
  invoices.push({ no: "INV-1101", customer: "Kestrel Stores", date: "2026-09-20", amount: 2900, credited: 0, received: 0 });
  // Westbay Hotels: one invoice; in the messy client it overpays by 500 (a credit balance at year-end).
  invoices.push({ no: "INV-1102", customer: "Westbay Hotels", date: "2026-10-08", amount: 3000, pay: "2026-11-12", overpay: messy ? 500 : 0, credited: 0, received: 0 });

  for (const inv of invoices.filter((i) => !i.opening)) {
    je(inv.date, `Invoice ${inv.no} - ${inv.customer}`, [
      { account: "1100", amount: inv.amount },
      { account: "4000", amount: -inv.amount },
    ]);
  }
  // Partial credit notes.
  for (const [no, amt] of [["INV-1003", 280], ["INV-1021", 450], ["INV-1047", 320]] as const) {
    const inv = invoices.find((i) => i.no === no)!;
    inv.credited = amt;
    je(addDays(inv.date, 5), `Credit note CN-${no.slice(4)} - ${inv.customer}`, [
      { account: "4000", amount: amt },
      { account: "1100", amount: -amt },
    ]);
  }
  // Receipts and the write-off.
  for (const inv of invoices) {
    if (inv.writeOff) {
      je(inv.writeOff, `Write-off ${inv.no} - ${inv.customer}`, [
        { account: "1150", amount: inv.amount },
        { account: "1100", amount: -inv.amount },
      ]);
      inv.received = inv.amount;
      continue;
    }
    if (!inv.pay || inv.pay > YE) continue;
    const amount = round2(inv.amount - inv.credited + (inv.overpay ?? 0));
    inv.received = amount;
    je(inv.pay, `Receipt ${inv.no} - ${inv.customer}`, [
      { account: "1000", amount },
      { account: "1100", amount: -amount },
    ]);
  }
  // Messy: an invoice re-booked through suspense (no rule can place it).
  if (messy) {
    invoices.push({ no: "INV-1103", customer: "Orchid Retail", date: "2026-11-18", amount: 1250, credited: 0, received: 0 });
    je("2026-11-18", "Re-booked INV-1103 Orchid Retail - cleared from suspense", [
      { account: "1100", amount: 1250 },
      { account: "2900", amount: -1250 },
    ]);
  }
  // Other activity: cash sales (posted on the 20th, so none falls in the last week of the year),
  // purchases, supplier payments, overheads, depreciation.
  let lastPurchases = 12000;
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, "0");
    const cashSales = Math.round((1000 + rand() * 2000) / 10) * 10;
    je(`2026-${mm}-20`, `Cash sales ${mm}/2026`, [
      { account: "1000", amount: cashSales },
      { account: "4000", amount: -cashSales },
    ]);
    const purchases = Math.round((14000 + rand() * 6000) / 10) * 10;
    je(`2026-${mm}-15`, `Purchases ${mm}/2026`, [
      { account: "5000", amount: purchases },
      { account: "2000", amount: -purchases },
    ]);
    je(`2026-${mm}-10`, `Supplier payments ${mm}/2026`, [
      { account: "2000", amount: lastPurchases },
      { account: "1000", amount: -lastPurchases },
    ]);
    lastPurchases = purchases;
    je(`2026-${mm}-25`, `Overheads ${mm}/2026`, [
      { account: "6000", amount: 7000 },
      { account: "1000", amount: -7000 },
    ]);
  }
  const DEPRECIATION = 6000;
  je("2026-12-31", "Depreciation 2026", [
    { account: "6000", amount: DEPRECIATION },
    { account: "1500", amount: -DEPRECIATION },
  ]);

  // Year-end aged listing and provision matrix.
  const open = invoices
    .map((i) => ({ ...i, outstanding: round2(i.amount - i.credited - i.received) }))
    .filter((i) => i.outstanding !== 0)
    .map((i) => ({
      customer: i.customer,
      invoice: i.overpay ? "UNAPPLIED" : i.no,
      date: i.overpay ? i.pay! : i.date,
      due: i.overpay ? i.pay! : addDays(i.date, 30),
      outstanding: i.outstanding,
    }));
  const kestrel = open.filter((r) => r.customer === "Kestrel Stores");
  const KESTREL = sum(kestrel.map((r) => r.outstanding));
  const matrixRows = open.filter((r) => r.customer !== "Kestrel Stores" && r.outstanding > 0);
  const gross = BUCKETS.map((_, i) => sum(matrixRows.filter((r) => bucketOf(r.due) === i).map((r) => r.outstanding)));
  const kestrelBucket = bucketOf(kestrel[0].due);
  if (messy) gross[kestrelBucket] = round2(gross[kestrelBucket] + KESTREL); // plant: individually assessed customer also in the matrix
  const matrix = BUCKETS.map((b, i) => ({ Bucket: b, Gross: gross[i], Rate: RATES[i], Allowance: round2(gross[i] * RATES[i]) }));
  const allowanceRequired = round2(sum(matrix.map((m) => m.Allowance)) + KESTREL);
  const charge = round2(allowanceRequired - (PY_ALLOWANCE - 1100));
  je(YE, "Year-end loss allowance (provision matrix)", [
    { account: "6100", amount: charge },
    { account: "1150", amount: -charge },
  ]);

  // Number the entries by date and flatten to journal lines.
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.description.localeCompare(b.description));
  const lines: Line[] = entries.flatMap((e, i) =>
    e.lines.map((l) => ({ entry: `JE${String(i + 1).padStart(4, "0")}`, date: e.date, account: l.account, description: e.description, amount: l.amount })),
  );

  // Trial balances (before closing entries).
  const pyTb: Tb = { "1000": 40000, "1100": PY_AR, "1150": -PY_ALLOWANCE, "1200": 30000, "1500": 60000, "2000": -12000, "2900": 0, "3000": -50000, "4000": -380000, "5000": 209000, "6000": 90000, "6100": 1200 };
  pyTb["3100"] = -round2(Object.values(pyTb).reduce((s, x) => s + x, 0));
  const pyProfit = -round2(PNL.reduce((s, a) => s + pyTb[a], 0));
  // Last year's closing position after closing entries: this year's opening balances.
  const opening: Tb = {};
  for (const a of Object.keys(ACCOUNTS)) opening[a] = PNL.includes(a) ? 0 : (pyTb[a] ?? 0);
  opening["3100"] = round2(opening["3100"] - pyProfit);
  const cyTb: Tb = { ...opening };
  for (const l of lines) cyTb[l.account] = round2((cyTb[l.account] ?? 0) + l.amount);

  return { messy, lines, pyTb, cyTb, opening, open, matrix, KESTREL, kestrelBucket, PY_AR, PY_ALLOWANCE, DEPRECIATION };
}

// ---------------------------------------------------------------------------
// Statement figures (currency units, unrounded), worked out the way a preparer would
// ---------------------------------------------------------------------------
const SOFP = "Statement of financial position" as const;
const PL = "Statement of profit or loss" as const;
const SOCE = "Statement of changes in equity" as const;
const SCF = "Statement of cash flows" as const;

type Layout = { caption: string; total?: string[]; carried?: [StatementName, string] }[];
const LAYOUTS: Record<StatementName, Layout> = {
  [SOFP]: [
    { caption: "Property, plant and equipment" },
    { caption: "Inventories" },
    { caption: "Trade receivables" },
    { caption: "Cash and cash equivalents" },
    { caption: "Total assets", total: ["Property, plant and equipment", "Inventories", "Trade receivables", "Cash and cash equivalents"] },
    { caption: "Share capital" },
    { caption: "Retained earnings" },
    { caption: "Total equity", total: ["Share capital", "Retained earnings"] },
    { caption: "Trade and other payables" },
    { caption: "Total equity and liabilities", total: ["Total equity", "Trade and other payables"] },
  ],
  [PL]: [
    { caption: "Revenue" },
    { caption: "Cost of sales" },
    { caption: "Gross profit", total: ["Revenue", "Cost of sales"] },
    { caption: "Administrative expenses" },
    { caption: "Impairment losses on trade receivables" },
    { caption: "Profit for the year", total: ["Gross profit", "Administrative expenses", "Impairment losses on trade receivables"] },
  ],
  [SOCE]: [
    { caption: "Total equity at 1 January" },
    { caption: "Profit for the year", carried: [PL, "Profit for the year"] },
    { caption: "Transactions with owners" },
    { caption: "Total equity at 31 December", total: ["Total equity at 1 January", "Profit for the year", "Transactions with owners"] },
  ],
  [SCF]: [
    { caption: "Profit for the year", carried: [PL, "Profit for the year"] },
    { caption: "Depreciation" },
    { caption: "(Increase)/decrease in inventories" },
    { caption: "(Increase)/decrease in trade receivables" },
    { caption: "Increase/(decrease) in trade and other payables" },
    {
      caption: "Net cash from operating activities",
      total: ["Profit for the year", "Depreciation", "(Increase)/decrease in inventories", "(Increase)/decrease in trade receivables", "Increase/(decrease) in trade and other payables"],
    },
    { caption: "Purchase of property, plant and equipment" },
    { caption: "Net cash used in investing activities", total: ["Purchase of property, plant and equipment"] },
    { caption: "Cash flows from transactions with owners" },
    { caption: "Net cash from financing activities", total: ["Cash flows from transactions with owners"] },
    { caption: "Net increase in cash and cash equivalents", total: ["Net cash from operating activities", "Net cash used in investing activities", "Net cash from financing activities"] },
    { caption: "Cash and cash equivalents at 1 January" },
    { caption: "Cash and cash equivalents at 31 December", total: ["Net increase in cash and cash equivalents", "Cash and cash equivalents at 1 January"] },
  ],
};

/** Line figures (no totals) from a pre-closing TB, the opening balances and the year's PPE postings. */
function lineFigures(tb: Tb, opening: Tb, ppe: { additions: number; depreciation: number }): Record<StatementName, Record<string, number>> {
  const bal = (t: Tb, accs: string[]) => round2(accs.reduce((s, a) => s + (t[a] ?? 0), 0));
  const profit = -bal(tb, PNL);
  const equity = (t: Tb) => -bal(t, ["3000", "3100"]);
  const owners = round2(equity(tb) - equity(opening));
  return {
    [SOFP]: {
      "Property, plant and equipment": bal(tb, ["1500"]),
      Inventories: bal(tb, ["1200"]),
      "Trade receivables": bal(tb, ["1100", "1150"]),
      "Cash and cash equivalents": bal(tb, ["1000"]),
      "Share capital": -bal(tb, ["3000"]),
      "Retained earnings": round2(-bal(tb, ["3100"]) + profit),
      "Trade and other payables": -bal(tb, ["2000", "2900"]),
    },
    [PL]: {
      Revenue: -bal(tb, ["4000"]),
      "Cost of sales": -bal(tb, ["5000"]),
      "Administrative expenses": -bal(tb, ["6000"]),
      "Impairment losses on trade receivables": -bal(tb, ["6100"]),
    },
    [SOCE]: { "Total equity at 1 January": equity(opening), "Transactions with owners": owners },
    [SCF]: {
      Depreciation: ppe.depreciation,
      "(Increase)/decrease in inventories": -round2(bal(tb, ["1200"]) - bal(opening, ["1200"])),
      "(Increase)/decrease in trade receivables": -round2(bal(tb, ["1100", "1150"]) - bal(opening, ["1100", "1150"])),
      "Increase/(decrease) in trade and other payables": -round2(bal(tb, ["2000", "2900"]) - bal(opening, ["2000", "2900"])),
      "Purchase of property, plant and equipment": -ppe.additions,
      "Cash flows from transactions with owners": owners,
      "Cash and cash equivalents at 1 January": bal(opening, ["1000"]),
    },
  };
}

const unitRound = (n: number, unit: number) => {
  const r = Math.sign(n) * Math.round(Math.abs(n) / unit);
  return r === 0 ? 0 : r;
};

/** Presented figures in the presentation unit: lines rounded, totals cast from the presented lines. */
function present(lines: Record<StatementName, Record<string, number>>, unit: number): StatementFigures {
  const out = {} as StatementFigures;
  for (const name of [PL, SOFP, SOCE, SCF]) {
    out[name] = {};
    for (const row of LAYOUTS[name]) {
      if (row.total) out[name][row.caption] = row.total.reduce((s, c) => s + (out[name][c] ?? 0), 0);
      else if (row.carried) out[name][row.caption] = out[row.carried[0]][row.carried[1]];
      else out[name][row.caption] = unitRound(lines[name][row.caption] ?? 0, unit);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Writers
// ---------------------------------------------------------------------------
const JOURNAL_HEADERS = ["Entry number", "Date", "Account", "Account name", "Description", "Debit", "Credit"];
/** The messy client's own journal export headers (needs a column mapping). */
const MESSY_JOURNAL_HEADERS = ["Doc No.", "Date", "Account", "Account name", "Narrative", "Dr", "Cr"];

const tbSheet = (tb: Tb) => [
  ["Account", "Account name", "Line item", "Debit", "Credit"],
  ...Object.entries(tb).map(([a, b]) => [a, ACCOUNTS[a][0], ACCOUNTS[a][1], b > 0 ? b : null, b < 0 ? -b : null]),
];
const journalRows = (ls: Line[], headers = JOURNAL_HEADERS) => [
  headers,
  ...ls.map((l) => [l.entry, l.date, l.account, ACCOUNTS[l.account][0], l.description, l.amount > 0 ? l.amount : null, l.amount < 0 ? -l.amount : null]),
];

type SheetSpec = [name: string, aoa: unknown[][], edit?: (ws: XLSX.WorkSheet) => void];
function book(name: string, sheets: SheetSpec[]): UploadedFile {
  const wb = XLSX.utils.book_new();
  for (const [sheet, aoa, edit] of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    if (edit) edit(ws);
    XLSX.utils.book_append_sheet(wb, ws, sheet);
  }
  return { name, data: new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer) };
}

const HEADINGS: Record<StatementName, (year: string) => string> = {
  [SOFP]: (y) => `Statement of financial position as at 31 December ${y}`,
  [PL]: (y) => `Statement of profit or loss for the year ended 31 December ${y}`,
  [SOCE]: (y) => `Statement of changes in equity for the year ended 31 December ${y}`,
  [SCF]: (y) => `Statement of cash flows for the year ended 31 December ${y}`,
};

async function statementsDocx(name: string, title: string, years: [string, string], current: StatementFigures, comparative: StatementFigures, unitNote: string): Promise<UploadedFile> {
  const fmt = (v: number) => (v < 0 ? `(${Math.abs(v).toLocaleString("en-GB")})` : v.toLocaleString("en-GB"));
  const cell = (t: string, right = false, bold = false) =>
    new TableCell({
      width: { size: right ? 2000 : 5000, type: WidthType.DXA },
      children: [new Paragraph({ alignment: right ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: t, bold })] })],
    });
  const table = (s: StatementName) =>
    new Table({
      rows: [
        new TableRow({ children: [cell(""), cell(years[0], true, true), cell(years[1], true, true)] }),
        ...LAYOUTS[s]
          .filter((r) => (current[s][r.caption] ?? 0) !== 0 || (comparative[s][r.caption] ?? 0) !== 0)
          .map((r) => new TableRow({ children: [cell(r.caption, false, Boolean(r.total)), cell(fmt(current[s][r.caption] ?? 0), true), cell(fmt(comparative[s][r.caption] ?? 0), true)] })),
      ],
    });
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title)] }),
          new Paragraph({ children: [new TextRun(unitNote)] }),
          ...[SOFP, PL, SOCE, SCF].flatMap((s) => [new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(HEADINGS[s](years[0]))] }), table(s)]),
        ],
      },
    ],
  });
  return { name, data: new Uint8Array(await Packer.toBuffer(doc)) };
}

// ---------------------------------------------------------------------------
// The fixture
// ---------------------------------------------------------------------------
export type FixtureOptions = {
  presentationUnit?: 1 | 1000;
  /**
   * Edits the client-prepared statement figures (in the presentation unit) before the Word file is
   * written, as if the client had prepared them that way. Not recorded in the answer key.
   */
  editClientStatements?: (figures: { current: StatementFigures; comparative: StatementFigures }) => void;
};

export async function buildFixture(variant: FixtureVariant, options: FixtureOptions = {}): Promise<Fixture> {
  const unit = options.presentationUnit ?? 1;
  const d = build(variant);
  const client = FIXTURE_CLIENTS[variant];
  const key: AnswerKey = { variant, client, outcome: d.messy ? "stopped" : "statements-examined", differences: [], judgementFlags: [], statementDifferences: [], deferredLines: [], notes: [] };
  const settings: EngagementSettings = {
    periodStart: "2026-01-01",
    yearEnd: YE,
    presentationUnit: unit,
    performanceMateriality: 15000,
    clearlyTrivial: 750,
    fluctuationPercent: 10,
    fluctuationAmount: 10000,
  };

  // Statements: last year's audited (2025 vs 2024, whole units), the client's (2026 vs 2025).
  // 2024 balances are only needed for last year's own comparative column and cash flows.
  const tb2024: Tb = Object.fromEntries(Object.entries(d.opening).map(([a, v]) => [a, a === "3100" ? 0 : round2(v * 0.92)]));
  tb2024["3100"] = -round2(Object.values(tb2024).reduce((s, x) => s + x, 0));
  const pyLines = lineFigures(d.pyTb, tb2024, { additions: round2(d.pyTb["1500"] - tb2024["1500"] + 6000), depreciation: 6000 });
  const audited = present(pyLines, 1);
  const audited2024 = present(lineFigures(tb2024, tb2024, { additions: 0, depreciation: 0 }), 1);
  const priorYearStatements = await statementsDocx(
    "prior-year-statements.docx",
    `${client}: audited financial statements 2025`,
    ["2025", "2024"],
    audited,
    audited2024,
    "All amounts in currency units.",
  );

  const cyLines = lineFigures(d.cyTb, d.opening, { additions: 0, depreciation: d.DEPRECIATION });
  const presented = present(cyLines, unit);
  if (!d.messy) {
    // Plant (clean): two digits of revenue transposed on the face of the statement; totals are right.
    const s = String(presented[PL].Revenue);
    const typo = Number(s.slice(0, 1) + s[2] + s[1] + s.slice(3));
    key.statementDifferences.push({
      kind: "statement-amount",
      statement: PL,
      lineItem: "Revenue",
      difference: (typo - presented[PL].Revenue) * unit,
      why: "Revenue digits transposed on the client's statement of profit or loss",
    });
    presented[PL] = { ...presented[PL], Revenue: typo };
  }
  const comparative = present(pyLines, unit);
  options.editClientStatements?.({ current: presented, comparative });
  const clientStatements = await statementsDocx(
    "client-statements.docx",
    `${client}: financial statements 2026 (client-prepared)`,
    ["2026", "2025"],
    presented,
    comparative,
    unit === 1000 ? "All amounts in thousands of currency units." : "All amounts in currency units.",
  );

  // Trade receivables schedule.
  const ar = d.lines.filter((l) => l.account === "1100" || l.account === "1150");
  let schedLines = ar;
  const cls = (l: Line) => {
    if (l.account === "1150") return l.description.startsWith("Write-off") ? "wou" : "charge";
    if (l.description.startsWith("Invoice") || l.description.startsWith("Re-booked")) return "sale";
    if (l.description.startsWith("Receipt")) return "receipt";
    if (l.description.startsWith("Credit note")) return "cn";
    if (l.description.startsWith("Write-off")) return "wo";
    return "other";
  };
  let omitted: Line | undefined;
  if (d.messy) {
    // Plant (messy): a Harbour Foods receipt is missing from the schedule's journal lines.
    omitted = ar.find((l) => l.description.startsWith("Receipt") && l.description.includes("Harbour Foods") && l.date >= "2026-09-01");
    schedLines = ar.filter((l) => l !== omitted);
  }
  const total = (c: string) => sum(schedLines.filter((l) => cls(l) === c).map((l) => Math.abs(l.amount)));
  const openingTyped = d.messy ? d.PY_AR + 90 : d.PY_AR; // plant (messy): opening typed with two digits transposed (26,000 → 26,090)
  const grossRf = [
    ["Movement", "Amount"],
    ["Opening balance", openingTyped],
    ["Credit sales", total("sale")],
    ["Cash receipts", total("receipt")],
    ["Credit notes", total("cn")],
    ["Write-offs", total("wo")],
    ["Foreign exchange", 0],
    ["Reclassifications", 0],
    ["Closing balance", null],
  ];
  const allowRf = [
    ["Movement", "Amount"],
    ["Opening balance", d.PY_ALLOWANCE],
    ["Impairment charge", total("charge")],
    ["Reversals", 0],
    ["Write-offs used", total("wou")],
    ["Foreign exchange", 0],
    ["Closing balance", null],
  ];
  const grossClose = round2(openingTyped + total("sale") - total("receipt") - total("cn") - total("wo"));
  const allowClose = round2(d.PY_ALLOWANCE + total("charge") - total("wou"));
  const arSchedule = book("trade-receivables-schedule.xlsx", [
    ["Journal lines", journalRows(schedLines)],
    ["Rollforward", grossRf, (ws) => (ws.B9 = { t: "n", v: grossClose, f: "B2+B3-B4-B5-B6+B7+B8" })],
    ["Allowance rollforward", allowRf, (ws) => (ws.B7 = { t: "n", v: allowClose, f: "B2+B3-B4-B5+B6" })],
  ]);

  // Aged listing.
  const listing = d.open.map((r) => ({ ...r, bucket: BUCKETS[bucketOf(r.due)] }));
  let misaged: (typeof listing)[number] | undefined;
  if (d.messy) {
    // Plant (messy): one invoice placed a bucket too young.
    misaged = listing.find((r) => bucketOf(r.due) === 1 && r.customer !== "Kestrel Stores" && r.outstanding > 0);
    if (misaged) misaged.bucket = BUCKETS[0];
  }
  const agedListing = book("aged-listing.xlsx", [
    ["Aged listing", [["Customer", "Invoice number", "Invoice date", "Due date", "Outstanding", "Bucket"], ...listing.map((r) => [r.customer, r.invoice, r.date, r.due, r.outstanding, r.bucket])]],
  ]);

  // Provision matrix.
  const provisionMatrix = book("provision-matrix.xlsx", [
    ["Provision matrix", [["Bucket", "Gross", "Rate", "Allowance"], ...d.matrix.map((m) => [m.Bucket, m.Gross, m.Rate, m.Allowance])]],
    ["Individually assessed", [["Customer", "Gross", "Allowance"], ["Kestrel Stores", d.KESTREL, d.KESTREL]]],
  ]);

  // Revenue schedule.
  const rev = d.lines.filter((l) => l.account === "4000");
  const revOf = (pred: (l: Line) => boolean) => sum(rev.filter(pred).map((l) => -l.amount));
  const creditSales = revOf((l) => l.description.startsWith("Invoice"));
  const cashSales = revOf((l) => l.description.startsWith("Cash sales"));
  const creditNotes = -revOf((l) => l.description.startsWith("Credit note"));
  const revenueSchedule = book("revenue-schedule.xlsx", [
    ["Journal lines", journalRows(rev)],
    [
      "Rollforward",
      [["Movement", "Amount"], ["Opening balance", 0], ["Credit sales", creditSales], ["Cash sales", cashSales], ["Credit notes", creditNotes], ["Other", 0], ["Closing balance", null]],
      (ws) => (ws.B7 = { t: "n", v: round2(creditSales + cashSales - creditNotes), f: "B2+B3+B4-B5+B6" }),
    ],
  ]);

  // Journal export: one workbook (clean) or one per month with the client's own headers (messy).
  const journals = d.messy
    ? Array.from({ length: 12 }, (_, i) => {
        const mm = String(i + 1).padStart(2, "0");
        return book(`journals-2026-${mm}.xlsx`, [["Journal lines", journalRows(d.lines.filter((l) => l.date.slice(5, 7) === mm), MESSY_JOURNAL_HEADERS)]]);
      })
    : [book("journals-2026.xlsx", [["Journal lines", journalRows(d.lines)]])];
  const columnMaps: ColumnMaps = d.messy ? { journals: { "Doc No.": "Entry number", Narrative: "Description", Dr: "Debit", Cr: "Credit" } } : {};

  const accountMap: AccountMap = Object.fromEntries(
    Object.entries(ACCOUNTS).map(([a, [, lineItem]]) => [a, a === "1100" ? { lineItem, component: "gross" } : a === "1150" ? { lineItem, component: "loss-allowance" } : { lineItem }]),
  );

  const classifications: Classifications = {};
  if (d.messy) {
    const suspense = d.lines.find((l) => l.account === "1100" && l.description.startsWith("Re-booked"))!;
    const id = `${suspense.entry}|1100|${suspense.amount.toFixed(2)}`;
    classifications[id] = { category: "deferred" };
    key.deferredLines.push({ id, description: suspense.description, amount: suspense.amount });

    const R = Math.abs(omitted!.amount);
    const rate = RATES[d.kestrelBucket];
    const TR = "Trade receivables";
    key.differences.push(
      { kind: "opening-balance", lineItem: TR, movement: "Gross trade receivables", difference: 90, why: "Opening typed 26,090 instead of the audited 26,000 (transposition)" },
      { kind: "schedule-movement", lineItem: TR, movement: "Gross trade receivables: Cash receipts", difference: -R, why: `Receipt ${omitted!.entry} (${omitted!.description}) missing from the schedule` },
      {
        kind: "schedule-movement",
        lineItem: TR,
        movement: "Gross trade receivables: Credit sales",
        difference: 1250,
        why: "Client counted the suspense re-booking as a credit sale; the auditor deferred it, so it stays unclassified",
      },
      { kind: "rebuilt-vs-schedule", lineItem: TR, movement: "Gross trade receivables", difference: round2(90 + R), why: "Opening typo + missing receipt" },
      { kind: "schedule-vs-tb", lineItem: TR, movement: "Gross trade receivables", difference: round2(90 + R), why: "Opening typo + missing receipt" },
    );
    key.judgementFlags.push(
      { kind: "unclassified-lines", lineItem: TR, movement: "Gross trade receivables", difference: 1250, why: "Dr receivables / Cr suspense: no rule places it and the auditor deferred it" },
      { kind: "credit-balances", lineItem: TR, movement: null, difference: -500, why: "Westbay Hotels overpaid by 500" },
      { kind: "matrix-bucket-gross", lineItem: TR, movement: BUCKETS[d.kestrelBucket], difference: d.KESTREL, why: "Kestrel Stores (individually assessed) also counted in the matrix" },
      { kind: "allowance-vs-matrix", lineItem: TR, movement: "Loss allowance", difference: round2(d.KESTREL * rate), why: "Allowance double counts Kestrel Stores at the bucket rate" },
    );
    if (misaged) {
      key.judgementFlags.push({ kind: "ageing-accuracy", lineItem: TR, movement: null, difference: misaged.outstanding, why: `${misaged.invoice} labelled "${BUCKETS[0]}" but is ${BUCKETS[1]}` });
    }
    key.notes.push("The stop rule fires, so the client-prepared statements are not examined.");
  } else {
    key.notes.push("Every check before the statements agrees; the statements are examined and only Revenue differs.");
  }

  const prior: PriorYear = {
    yearEnd: PY_YE,
    balances: Object.fromEntries(Object.entries(d.opening).filter(([, v]) => v !== 0)),
    trialBalance: { ...d.pyTb },
    statements: audited,
  };

  return {
    variant,
    client,
    settings,
    files: { currentTb: book("current-tb.xlsx", [["Trial balance", tbSheet(d.cyTb)]]), journals, agedListing, clientStatements, arSchedule, revenueSchedule, provisionMatrix },
    priorFiles: { priorYearTb: book("prior-year-tb.xlsx", [["Trial balance", tbSheet(d.pyTb)]]), priorYearStatements },
    prior,
    columnMaps,
    accountMap,
    classifications,
    answerKey: key,
  };
}
