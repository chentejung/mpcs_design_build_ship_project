// Two synthetic engagements, generated in memory, for tests, the folder CLI and the demo seed:
//   clean ("Harbour Trading Ltd"): every check before the statements agrees; one transposed figure
//                                  (Revenue) on the client's statement of profit or loss.
//   messy ("Bayside Co"):          planted misstatements in the revenue cycle and one ledger posting
//                                  missing from the journal export, so the stop rule fires.
// The generator works forwards: a hand-set FY2023 closing position, then FY2024, FY2025 and FY2026
// posted as journal entries (FY2026 in full detail, one entry per invoice, receipt, payroll run and
// so on), so opening balances plus the year's journals equal the closing trial balance for every
// account. The statements are worked out the way a preparer would, from the trial balance and the
// cash flows the generator knows it made, never by running the engine; only their layout (which
// captions, which totals) comes from the firm's template. Expected results in the answer keys come
// from the plant definitions. Uses the `docx` dev dependency, so import it from tests and scripts only.
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import * as XLSX from "xlsx";
import { EQUITY_COLUMNS, equityKey, LAYOUT, lineByName, PL, SCF, SOCE, SOCE_CLOSING, SOCE_OPENING, SOFP, statementTitle } from "./catalogue";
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

/** How Bayside describes the entry that put INV-1103 on the customer's account with its income in suspense. */
const SUSPENSE_POSTING = "Income posted to suspense:";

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

const z = (n: number) => (n === 0 ? 0 : n);
const round2 = (n: number) => z(Math.round(n * 100) / 100);
const sum = (xs: number[]) => round2(xs.reduce((s, x) => s + x, 0));
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86400000).toISOString().slice(0, 10);
const mm = (m: number) => String(m).padStart(2, "0");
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

// ---------------------------------------------------------------------------
// Chart of accounts: number → [name, note line]
// ---------------------------------------------------------------------------
const ACCOUNTS: Record<string, [string, string]> = {
  "1000": ["Cash at bank", "Bank balances"],
  "1010": ["Petty cash", "Cash on hand"],
  "1100": ["Trade receivables control", "Trade receivables"],
  "1150": ["Loss allowance on trade receivables", "Trade receivables"],
  "1200": ["Inventory - goods for resale", "Inventories"],
  "1300": ["Prepayments", "Prepayments"],
  "1310": ["Other receivables - rent deposit", "Other receivables"],
  "1500": ["Plant and machinery - cost", "Plant and equipment"],
  "1510": ["Plant and machinery - accumulated depreciation", "Plant and equipment"],
  "1520": ["Motor vehicles - cost", "Motor vehicles"],
  "1530": ["Motor vehicles - accumulated depreciation", "Motor vehicles"],
  "1600": ["Right-of-use assets - cost", "Right-of-use assets"],
  "1610": ["Right-of-use assets - accumulated depreciation", "Right-of-use assets"],
  "1700": ["Software - cost", "Intangible assets"],
  "1710": ["Software - accumulated amortisation", "Intangible assets"],
  "2000": ["Trade payables", "Trade payables"],
  "2100": ["Accruals", "Accrued expenses"],
  "2200": ["Payroll taxes payable", "Other taxation and social security"],
  "2300": ["Bank loan - current portion", "Bank loans (current)"],
  "2350": ["Bank loan - non-current portion", "Bank loans (non-current)"],
  "2400": ["Lease liabilities - current portion", "Lease liabilities (current)"],
  "2450": ["Lease liabilities - non-current portion", "Lease liabilities (non-current)"],
  "2500": ["Corporation tax payable", "Current tax liabilities"],
  "2600": ["Deferred tax liability", "Deferred tax liabilities"],
  "2700": ["Warranty provision", "Provisions"],
  "2900": ["Suspense", "Other payables"],
  "3000": ["Share capital", "Share capital"],
  "3100": ["Retained earnings", "Retained earnings"],
  "3200": ["Dividends", "Retained earnings"],
  "4000": ["Revenue - goods", "Revenue"],
  "4100": ["Revenue - services", "Revenue"],
  "4900": ["Other income - sublet rent", "Other income"],
  "5000": ["Cost of goods sold", "Cost of sales"],
  "6000": ["Distribution salaries", "Distribution costs"],
  "6010": ["Freight and delivery", "Distribution costs"],
  "6100": ["Impairment loss on trade receivables", "Impairment loss on trade receivables"],
  "6200": ["Administrative salaries", "Administrative expenses"],
  "6210": ["Utilities and insurance", "Administrative expenses"],
  "6220": ["Professional fees", "Administrative expenses"],
  "6230": ["Depreciation expense", "Administrative expenses"],
  "6240": ["Amortisation expense", "Administrative expenses"],
  "7000": ["Interest income", "Finance income"],
  "7100": ["Bank loan interest", "Interest on bank overdrafts and loans"],
  "7110": ["Interest on lease liabilities", "Interest on lease liabilities"],
  "8000": ["Current tax expense", "Current tax expense"],
  "8100": ["Deferred tax expense", "Deferred tax expense"],
};
const accountsOf = (line: string) => Object.keys(ACCOUNTS).filter((a) => ACCOUNTS[a][1] === line);
/** The accounts presented in a face caption: the template's layout says which note lines it holds. */
const accountsOfCaption = (statement: StatementName, caption: string) =>
  Object.keys(ACCOUNTS).filter((a) => {
    const l = lineByName(ACCOUNTS[a][1])!;
    return l.statement === statement && l.caption === caption;
  });
const PNL = Object.keys(ACCOUNTS).filter((a) => a >= "4000");
const TAX = ["8000", "8100"];
const CASH_ACCOUNTS = accountsOfCaption(SOFP, "Cash and cash equivalents");

const RATES = [0.005, 0.02, 0.05, 0.15, 0.5];
const BUCKETS = ["Not yet due", "1-30 days", "31-60 days", "61-90 days", "Over 90 days"];
const bucketOf = (due: string) => {
  const dpd = Math.round((Date.parse(YE) - Date.parse(due)) / 86400000);
  return dpd <= 0 ? 0 : dpd <= 30 ? 1 : dpd <= 60 ? 2 : dpd <= 90 ? 3 : 4;
};

type Line = { entry: string; date: string; account: string; description: string; amount: number };
type Tb = Record<string, number>;
type Posting = { account: string; amount: number };
type Entry = { date: string; description: string; lines: Posting[] };

/** One year's books: the opening position, every entry, and the cash flows the preparer knows it made. */
class Books {
  readonly entries: Entry[] = [];
  readonly tb: Tb;
  /** Investing, financing, interest and tax cash flows by statement of cash flows caption (inflow positive). */
  readonly flows: Record<string, number> = {};
  readonly nonCash = { Depreciation: 0, Amortisation: 0 };

  constructor(
    readonly year: number,
    readonly opening: Tb,
  ) {
    this.tb = { ...opening };
  }

  je(date: string, description: string, lines: Posting[], flows: Record<string, number> = {}) {
    if (sum(lines.map((l) => l.amount)) !== 0) throw new Error(`Fixture entry "${description}" does not balance.`);
    this.entries.push({ date, description, lines });
    for (const l of lines) this.tb[l.account] = round2((this.tb[l.account] ?? 0) + l.amount);
    for (const [caption, v] of Object.entries(flows)) this.flows[caption] = round2((this.flows[caption] ?? 0) + v);
  }

  bal(accounts: string[]) {
    return sum(accounts.map((a) => this.tb[a] ?? 0));
  }

  profitBeforeTax() {
    return -this.bal(PNL.filter((a) => !TAX.includes(a)));
  }
}

/**
 * A year's net postings by statement line and calendar month (debit positive), as a completed
 * engagement publishes them for next year's change analysis.
 */
function monthlyOf(b: Books): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const e of b.entries) {
    for (const l of e.lines) (out[ACCOUNTS[l.account][1]] ??= Array.from({ length: 12 }, () => 0))[Number(e.date.slice(5, 7)) - 1] += l.amount;
  }
  for (const k of Object.keys(out)) out[k] = out[k].map(round2);
  return out;
}

/** Closes a pre-closing TB: profit or loss and dividends into retained earnings. */
function closeBooks(tb: Tb): Tb {
  const out: Tb = {};
  for (const a of Object.keys(ACCOUNTS)) out[a] = PNL.includes(a) || a === "3200" ? 0 : (tb[a] ?? 0);
  out["3100"] = sum([tb["3100"] ?? 0, tb["3200"] ?? 0, ...PNL.map((a) => tb[a] ?? 0)]);
  return out;
}

// ---------------------------------------------------------------------------
// Everything outside the revenue cycle: purchases, payroll, overheads, fixed assets, leases, the
// bank loan, equity and tax. The same rules every year; the plan sets the year's amounts.
// ---------------------------------------------------------------------------
type Lease = { start: string; cost: number; months: number; payment: number };
type Loan = { start: string; quarterly: number };
type Plan = {
  purchases: number[];
  inventoryIncrease: number;
  salaries: { distribution: number; admin: number };
  freight: number;
  utilities: number;
  /** Annual insurance premium, paid each 1 July for July to June. */
  premium: number;
  professionalQuarterly: number;
  auditFee: number;
  sublet: number;
  interestIncome: number;
  warrantyUse: number;
  /** The warranty provision at the year-end, as a share of goods revenue. */
  warrantyRate: number;
  capex: { date: string; account: "1500" | "1520"; amount: number; what: string }[];
  software: { date: string; amount: number }[];
  newLeases: (Lease & { what: string })[];
  newLoans: (Loan & { amount: number })[];
  shareIssue?: { date: string; amount: number };
  dividend: { date: string; amount: number };
  deferredTax: number;
};

/** Leases and loans outstanding (amounts live in the TB; this holds their terms). */
type Financing = { leases: Lease[]; loans: Loan[] };

const QUARTER_ENDS = [3, 6, 9, 12];
const leasePayments = (f: Financing, month: string) => sum(f.leases.filter((l) => l.start.slice(0, 7) < month || l.start.slice(0, 7) === month).map((l) => l.payment));
const loanRepayment = (f: Financing, month: string) => sum(f.loans.filter((l) => l.start.slice(0, 7) < month).map((l) => l.quarterly));

function operations(b: Books, plan: Plan, f: Financing, plants: { lateAccrual?: number } = {}) {
  const y = b.year;
  const leaseBalance = () => -b.bal(["2400", "2450"]);
  const loanBalance = () => -b.bal(["2300", "2350"]);

  // Balances from last year settled in the year.
  b.je(`${y}-01-10`, `Supplier payments 12/${y - 1}`, [{ account: "2000", amount: -(b.opening["2000"] ?? 0) }, { account: "1000", amount: b.opening["2000"] ?? 0 }]);
  b.je(`${y}-01-12`, `Payroll taxes paid 12/${y - 1}`, [{ account: "2200", amount: -(b.opening["2200"] ?? 0) }, { account: "1000", amount: b.opening["2200"] ?? 0 }]);
  b.je(`${y}-01-15`, `Year-end accruals paid ${y - 1}`, [{ account: "2100", amount: -(b.opening["2100"] ?? 0) }, { account: "1000", amount: b.opening["2100"] ?? 0 }]);
  b.je(`${y}-09-30`, `Corporation tax paid ${y - 1}`, [{ account: "2500", amount: -(b.opening["2500"] ?? 0) }, { account: "1000", amount: b.opening["2500"] ?? 0 }], {
    "Income tax paid": b.opening["2500"] ?? 0,
  });
  for (const l of plan.newLeases) f.leases.push(l);

  const openingPrepayment = b.opening["1300"] ?? 0;
  for (let m = 1; m <= 12; m++) {
    const p = `${y}-${mm(m)}`;
    const tag = `${mm(m)}/${y}`;
    // Purchases on credit, paid the following month; cost of goods sold as the goods are sold.
    b.je(`${p}-15`, `Purchases ${tag}`, [{ account: "1200", amount: plan.purchases[m - 1] }, { account: "2000", amount: -plan.purchases[m - 1] }]);
    if (m > 1) b.je(`${p}-10`, `Supplier payments ${mm(m - 1)}/${y}`, [{ account: "2000", amount: plan.purchases[m - 2] }, { account: "1000", amount: -plan.purchases[m - 2] }]);
    const cogs = m === 12 ? plan.purchases[11] - plan.inventoryIncrease : plan.purchases[m - 1];
    b.je(`${p}-28`, `Cost of goods sold ${tag}`, [{ account: "5000", amount: cogs }, { account: "1200", amount: -cogs }]);

    // Payroll: net pay now, payroll taxes (20%) the following month.
    for (const [account, gross, who] of [["6000", plan.salaries.distribution, "warehouse and delivery"], ["6200", plan.salaries.admin, "office"]] as const) {
      const tax = round2(gross * 0.2);
      b.je(`${p}-25`, `Payroll ${tag} - ${who}`, [{ account, amount: gross }, { account: "1000", amount: -(gross - tax) }, { account: "2200", amount: -tax }]);
    }
    if (m > 1) {
      const tax = round2((plan.salaries.distribution + plan.salaries.admin) * 0.2);
      b.je(`${p}-12`, `Payroll taxes paid ${mm(m - 1)}/${y}`, [{ account: "2200", amount: tax }, { account: "1000", amount: -tax }]);
    }

    b.je(`${p}-18`, `Freight and delivery ${tag}`, [{ account: "6010", amount: plan.freight }, { account: "1000", amount: -plan.freight }]);
    if (m < 12) b.je(`${p}-12`, `Utilities ${tag}`, [{ account: "6210", amount: plan.utilities }, { account: "1000", amount: -plan.utilities }]);
    b.je(`${p}-05`, `Petty cash top-up ${tag}`, [{ account: "1010", amount: 300 }, { account: "1000", amount: -300 }]);
    b.je(`${p}-27`, `Petty cash expenses ${tag}`, [{ account: "6210", amount: 300 }, { account: "1010", amount: -300 }]);
    b.je(`${p}-28`, `Bank interest received ${tag}`, [{ account: "1000", amount: plan.interestIncome }, { account: "7000", amount: -plan.interestIncome }], { "Interest received": plan.interestIncome });

    // Insurance: the premium paid each July covers July to June.
    if (m === 7) b.je(`${p}-01`, `Insurance premium July ${y} - June ${y + 1}`, [{ account: "1300", amount: plan.premium }, { account: "1000", amount: -plan.premium }]);
    const release = m <= 6 ? round2(openingPrepayment / 6) : round2(plan.premium / 12);
    b.je(`${p}-28`, `Insurance prepayment released ${tag}`, [{ account: "6210", amount: release }, { account: "1300", amount: -release }]);

    if (QUARTER_ENDS.includes(m)) {
      b.je(`${p}-20`, `Accountancy and legal fees Q${m / 3} ${y}`, [{ account: "6220", amount: plan.professionalQuarterly }, { account: "1000", amount: -plan.professionalQuarterly }]);
      b.je(`${p}-21`, `Sublet rent received Q${m / 3} ${y}`, [{ account: "1000", amount: plan.sublet }, { account: "4900", amount: -plan.sublet }]);
    }
    b.je(`${p}-16`, `Warranty repairs ${tag}`, [{ account: "2700", amount: plan.warrantyUse }, { account: "1000", amount: -plan.warrantyUse }]);

    // Fixed assets bought for cash this month, then the month's depreciation and amortisation.
    for (const c of plan.capex.filter((x) => x.date.slice(0, 7) === p)) {
      b.je(c.date, `Purchase of ${c.what}`, [{ account: c.account, amount: c.amount }, { account: "1000", amount: -c.amount }], { "Acquisition of property, plant and equipment": -c.amount });
    }
    for (const s of plan.software.filter((x) => x.date.slice(0, 7) === p)) {
      b.je(s.date, "Purchase of warehouse management software", [{ account: "1700", amount: s.amount }, { account: "1000", amount: -s.amount }], { "Acquisition of intangible assets": -s.amount });
    }
    for (const l of plan.newLeases.filter((x) => x.start.slice(0, 7) === p)) {
      b.je(l.start, `New lease: ${l.what}`, [{ account: "1600", amount: l.cost }, { account: "2450", amount: -l.cost }]);
    }
    for (const [cost, acc, rate, what] of [["1500", "1510", 0.1, "plant and machinery"], ["1520", "1530", 0.2, "motor vehicles"]] as const) {
      const dep = Math.round(((b.tb[cost] ?? 0) * rate) / 12);
      b.je(`${p}-28`, `Depreciation ${tag} - ${what}`, [{ account: "6230", amount: dep }, { account: acc, amount: -dep }]);
      b.nonCash.Depreciation += dep;
    }
    const rouDep = sum(f.leases.filter((l) => l.start.slice(0, 7) <= p).map((l) => Math.round(l.cost / l.months)));
    b.je(`${p}-28`, `Depreciation ${tag} - right-of-use assets`, [{ account: "6230", amount: rouDep }, { account: "1610", amount: -rouDep }]);
    b.nonCash.Depreciation += rouDep;
    const amort = Math.round(((b.tb["1700"] ?? 0) * 0.2) / 12);
    b.je(`${p}-28`, `Amortisation ${tag} - software`, [{ account: "6240", amount: amort }, { account: "1710", amount: -amort }]);
    b.nonCash.Amortisation += amort;

    // Leases: one payment a month, interest at 0.5% a month on the liability.
    const payment = leasePayments(f, p);
    if (payment) {
      const interest = Math.round(leaseBalance() * 0.005);
      b.je(`${p}-01`, `Lease payments ${tag}`, [{ account: "2400", amount: payment - interest }, { account: "7110", amount: interest }, { account: "1000", amount: -payment }], {
        "Payment of lease liabilities": -(payment - interest),
        "Interest paid": -interest,
      });
    }
    // The bank loan: drawn down, then repaid quarterly with interest at 1.5% a quarter.
    for (const l of plan.newLoans.filter((x) => x.start.slice(0, 7) === p)) {
      b.je(l.start, "Bank loan drawn down (equipment loan)", [{ account: "1000", amount: l.amount }, { account: "2350", amount: -l.amount }], { "Proceeds from loans and borrowings": l.amount });
      f.loans.push(l);
    }
    if (QUARTER_ENDS.includes(m) && loanBalance() > 0) {
      const interest = Math.round(loanBalance() * 0.015);
      const principal = Math.min(loanRepayment(f, p), loanBalance());
      b.je(`${p}-28`, `Bank loan repayment Q${m / 3} ${y}`, [{ account: "2300", amount: principal }, { account: "7100", amount: interest }, { account: "1000", amount: -(principal + interest) }], {
        "Repayment of borrowings": -principal,
        "Interest paid": -interest,
      });
    }
  }

  if (plan.shareIssue) {
    b.je(plan.shareIssue.date, "Issue of 10,000 ordinary shares at par", [{ account: "1000", amount: plan.shareIssue.amount }, { account: "3000", amount: -plan.shareIssue.amount }], {
      "Proceeds from issue of share capital": plan.shareIssue.amount,
    });
  }
  b.je(plan.dividend.date, `Final dividend ${y - 1} paid`, [{ account: "3200", amount: plan.dividend.amount }, { account: "1000", amount: -plan.dividend.amount }], { "Dividends paid": -plan.dividend.amount });

  // Year-end: accruals, the warranty provision, the current portions of the loan and leases, tax.
  const ye = `${y}-12-31`;
  b.je(ye, `Accrual: utilities 12/${y}`, [{ account: "6210", amount: plan.utilities }, { account: "2100", amount: -plan.utilities }]);
  b.je(ye, `Accrual: audit fee ${y}`, [{ account: "6220", amount: plan.auditFee }, { account: "2100", amount: -plan.auditFee }]);
  if (plants.lateAccrual) {
    b.je(ye, `Accrual: legal fees 12/${y} (posted after the journal export)`, [{ account: "6220", amount: plants.lateAccrual }, { account: "2100", amount: -plants.lateAccrual }]);
  }
  const warranty = Math.round((-(b.tb["4000"] ?? 0) * plan.warrantyRate) / 100) * 100;
  const charge = round2(warranty + (b.tb["2700"] ?? 0));
  b.je(ye, `Warranty provision ${y}`, [{ account: "5000", amount: charge }, { account: "2700", amount: -charge }]);

  const loanCurrent = Math.min(loanBalance(), 4 * sum(f.loans.map((l) => l.quarterly)));
  const loanMove = round2(loanCurrent + (b.tb["2300"] ?? 0));
  b.je(ye, "Reclassify the current portion of the bank loan", [{ account: "2350", amount: loanMove }, { account: "2300", amount: -loanMove }]);
  let balance = leaseBalance();
  let leaseCurrent = 0;
  for (let m = 1; m <= 12; m++) {
    const principal = Math.min(balance, sum(f.leases.map((l) => l.payment)) - Math.round(balance * 0.005));
    leaseCurrent += principal;
    balance -= principal;
  }
  const leaseMove = round2(leaseCurrent + (b.tb["2400"] ?? 0));
  b.je(ye, "Reclassify the current portion of lease liabilities", [{ account: "2450", amount: leaseMove }, { account: "2400", amount: -leaseMove }]);

  const currentTax = Math.max(0, Math.round(b.profitBeforeTax() * 0.25) - plan.deferredTax);
  b.je(ye, `Corporation tax ${y}`, [{ account: "8000", amount: currentTax }, { account: "2500", amount: -currentTax }]);
  b.je(ye, `Deferred tax ${y}`, [{ account: "8100", amount: plan.deferredTax }, { account: "2600", amount: -plan.deferredTax }]);
}

/**
 * FY2024 and FY2025 sales, summarised by month, ending at a given trade receivables position.
 * `seasonal` moves credit sales from one month to another (multiples of 10, so the services share
 * and the receipts move by exact amounts): the year's totals and closing position are unchanged.
 */
function summarySales(
  b: Books,
  rand: () => number,
  scale: number,
  target: { gross: number; allowance: number; writeOff: number },
  seasonal?: { from: number; to: number; amount: number },
) {
  const y = b.year;
  const sales: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const tag = `${mm(m)}/${y}`;
    const shift = !seasonal ? 0 : m === seasonal.to ? seasonal.amount : m === seasonal.from ? -seasonal.amount : 0;
    const credit = Math.round((22000 + rand() * 5000) * scale / 10) * 10 + shift;
    const services = Math.round(credit * 0.3);
    sales.push(credit);
    b.je(`${y}-${mm(m)}-27`, `Credit sales ${tag}`, [{ account: "1100", amount: credit }, { account: "4000", amount: -(credit - services) }, { account: "4100", amount: -services }]);
    const cash = Math.round((1000 + rand() * 1500) * scale / 10) * 10;
    b.je(`${y}-${mm(m)}-20`, `Cash sales ${tag}`, [{ account: "1000", amount: cash }, { account: "4000", amount: -cash }]);
  }
  b.je(`${y}-06-30`, `Write-offs ${y}`, [{ account: "1150", amount: target.writeOff }, { account: "1100", amount: -target.writeOff }]);
  const owed = round2((b.tb["1100"] ?? 0) - target.gross);
  for (let m = 1; m <= 12; m++) {
    const receipt = m < 12 ? Math.round(sales[m - 1] * 0.9) : round2(owed - sum(sales.slice(0, 11).map((s) => Math.round(s * 0.9))));
    b.je(`${y}-${mm(m)}-28`, `Receipts from customers ${mm(m)}/${y}`, [{ account: "1000", amount: receipt }, { account: "1100", amount: -receipt }]);
  }
  const charge = round2(target.allowance + (b.tb["1150"] ?? 0));
  b.je(`${y}-12-31`, `Loss allowance ${y}`, [{ account: "6100", amount: charge }, { account: "1150", amount: -charge }]);
}

/** Last year's closing position from which the generator starts (FY2023, after closing entries). */
function closing2023(): { tb: Tb; financing: Financing } {
  const financing: Financing = { leases: [{ start: "2023-01-01", cost: 60000, months: 60, payment: 1160 }], loans: [{ start: "2022-01-01", quarterly: 2500 }] };
  // The warehouse lease after its first year's twelve payments, then the next twelve months' principal.
  let lease = 60000;
  for (let m = 1; m <= 12; m++) lease -= 1160 - Math.round(lease * 0.005);
  let next = lease;
  let leaseCurrent = 0;
  for (let m = 1; m <= 12; m++) {
    const p = 1160 - Math.round(next * 0.005);
    leaseCurrent += p;
    next -= p;
  }
  const tb: Tb = {
    "1000": 35000,
    "1010": 500,
    "1100": 22000,
    "1150": -1200,
    "1200": 26000,
    "1300": 2400,
    "1310": 2000,
    "1500": 60000,
    "1510": -18000,
    "1520": 18000,
    "1530": -5400,
    "1600": 60000,
    "1610": -12000,
    "1700": 10000,
    "1710": -2000,
    "2000": -11000,
    "2100": -2900,
    "2200": -1100,
    "2300": -10000,
    "2350": -50000,
    "2400": -leaseCurrent,
    "2450": -(lease - leaseCurrent),
    "2500": -5000,
    "2600": -3000,
    "2700": -2800,
    "3000": -50000,
  };
  tb["3100"] = -sum(Object.values(tb));
  return { tb, financing };
}

const purchasesOf = (rand: () => number, low: number, scale: number) => Array.from({ length: 12 }, () => Math.round((low + rand() * 4500) * scale / 10) * 10);

function priorYears(variant: FixtureVariant) {
  const start = closing2023();
  const f = start.financing;
  const fy2024 = new Books(2024, start.tb);
  const r24 = rng(2024);
  summarySales(fy2024, r24, 0.92, { gross: 24000, allowance: 1300, writeOff: 900 });
  operations(fy2024, plan(2024, purchasesOf(r24, 11800, 0.95)), f);

  const fy2025 = new Books(2025, closeBooks(fy2024.tb));
  const r25 = rng(2025);
  // Bayside billed some of its December 2025 orders in November 2025 (a pre-Christmas promotion), so
  // its December 2025 sales were flat; the change analysis sets December 2026 against it.
  summarySales(fy2025, r25, 1.02, { gross: 26000, allowance: 1500, writeOff: 1000 }, variant === "messy" ? { from: 12, to: 11, amount: 4000 } : undefined);
  operations(fy2025, plan(2025, purchasesOf(r25, 12000, 1)), f);
  return { fy2024, fy2025, financing: f };
}

function plan(year: number, purchases: number[]): Plan {
  const base: Plan = {
    purchases,
    inventoryIncrease: 2000,
    salaries: { distribution: 2300, admin: 3200 },
    freight: 550,
    utilities: 520,
    premium: 4800,
    professionalQuarterly: 900,
    auditFee: 2400,
    sublet: 1500,
    interestIncome: 25,
    warrantyUse: 140,
    warrantyRate: 0.01,
    capex: [],
    software: [],
    newLeases: [],
    newLoans: [],
    dividend: { date: `${year}-05-15`, amount: 5000 },
    deferredTax: 500,
  };
  if (year === 2025) {
    return { ...base, salaries: { distribution: 2400, admin: 3300 }, freight: 580, utilities: 540, premium: 5040, auditFee: 2600, capex: [{ date: "2025-06-12", account: "1500", amount: 8000, what: "a pallet racking system" }], dividend: { date: "2025-05-15", amount: 6000 }, deferredTax: 600 };
  }
  if (year === 2026) {
    return {
      ...base,
      inventoryIncrease: 4000,
      salaries: { distribution: 2500, admin: 3500 },
      freight: 600,
      utilities: 560,
      premium: 5280,
      professionalQuarterly: 1000,
      auditFee: 2800,
      interestIncome: 30,
      warrantyUse: 150,
      warrantyRate: 0.012,
      capex: [
        { date: "2026-03-09", account: "1520", amount: 12000, what: "a delivery van" },
        { date: "2026-07-14", account: "1500", amount: 18000, what: "a packing line" },
      ],
      software: [{ date: "2026-10-06", amount: 5000 }],
      newLeases: [{ start: "2026-04-01", cost: 9000, months: 36, payment: 275, what: "forklift truck (36 months)" }],
      newLoans: [{ start: "2026-07-01", amount: 20000, quarterly: 1000 }],
      shareIssue: { date: "2026-06-30", amount: 10000 },
      dividend: { date: "2026-05-15", amount: 8000 },
      deferredTax: 800,
    };
  }
  return base;
}

// ---------------------------------------------------------------------------
// FY2026: the revenue cycle in full (one entry per invoice, credit note and receipt), then the rest.
// ---------------------------------------------------------------------------
type Invoice = {
  no: string;
  customer: string;
  date: string;
  amount: number;
  account: "4000" | "4100";
  pay?: string;
  writeOff?: string;
  overpay?: number;
  opening?: boolean;
  credited: number;
  received: number;
};

function build(variant: FixtureVariant) {
  const messy = variant === "messy";
  const { fy2024, fy2025, financing } = priorYears(variant);
  const opening = closeBooks(fy2025.tb);
  const b = new Books(2026, opening);
  const rand = rng(20261231);

  // Opening receivables (last year's audited closing): invoices paid or written off this year.
  const invoices: Invoice[] = (
    [
      { no: "INV-0950", customer: "Pemberton & Sons", date: "2025-11-20", amount: 6200, pay: "2026-01-14" },
      { no: "INV-0961", customer: "Lim Trading", date: "2025-12-05", amount: 4800, pay: "2026-01-20" },
      { no: "INV-0970", customer: "Harbour Foods", date: "2025-12-15", amount: 7400, pay: "2026-02-03" },
      { no: "INV-0975", customer: "Northgate Supplies", date: "2025-12-20", amount: 3900, pay: "2026-01-22" },
      { no: "INV-0901", customer: "Orchid Retail", date: "2025-07-10", amount: 1100, writeOff: "2026-06-30" },
      { no: "INV-0980", customer: "Kestrel Stores", date: "2025-12-22", amount: 2600, pay: "2026-02-10" },
    ] as const
  ).map((i) => ({ ...i, account: "4000" as const, opening: true, credited: 0, received: 0 }));
  const PY_AR = sum(invoices.map((i) => i.amount)); // 26,000
  const PY_ALLOWANCE = 1500;
  if (opening["1100"] !== PY_AR || opening["1150"] !== -PY_ALLOWANCE) throw new Error("FY2025 closing receivables do not match the opening invoices.");

  // This year's credit sales: monthly invoices per customer, paid after the customer's usual days.
  // Harbour Foods and Northgate Supplies buy services (installation and maintenance contracts).
  const customers = [
    { name: "Pemberton & Sons", days: 25, account: "4000" as const },
    { name: "Lim Trading", days: 35, account: "4000" as const },
    { name: "Harbour Foods", days: 45, account: "4100" as const },
    { name: "Northgate Supplies", days: 30, account: "4100" as const },
    { name: "Orchid Retail", days: 60, account: "4000" as const },
  ];
  let n = 1000;
  for (let m = 1; m <= 12; m++) {
    for (const c of customers) {
      const date = `2026-${mm(m)}-${mm(3 + Math.floor(rand() * 20))}`;
      const amount = Math.round((2000 + rand() * 7000) / 10) * 10;
      invoices.push({ no: `INV-${++n}`, customer: c.name, date, amount, account: c.account, pay: addDays(date, c.days + Math.floor(rand() * 6)), credited: 0, received: 0 });
    }
  }
  // Kestrel Stores goes into administration: its September invoices are never paid.
  invoices.push({ no: "INV-1100", customer: "Kestrel Stores", date: "2026-09-05", amount: 3200, account: "4000", credited: 0, received: 0 });
  invoices.push({ no: "INV-1101", customer: "Kestrel Stores", date: "2026-09-20", amount: 2900, account: "4000", credited: 0, received: 0 });
  // Westbay Hotels: one invoice; in the messy client it overpays by 500 (a credit balance at year-end).
  invoices.push({ no: "INV-1102", customer: "Westbay Hotels", date: "2026-10-08", amount: 3000, account: "4000", pay: "2026-11-12", overpay: messy ? 500 : 0, credited: 0, received: 0 });

  for (const inv of invoices.filter((i) => !i.opening)) {
    b.je(inv.date, `Invoice ${inv.no} - ${inv.customer}`, [
      { account: "1100", amount: inv.amount },
      { account: inv.account, amount: -inv.amount },
    ]);
  }
  // Partial credit notes.
  for (const [no, amt] of [["INV-1003", 280], ["INV-1021", 450], ["INV-1047", 320]] as const) {
    const inv = invoices.find((i) => i.no === no)!;
    inv.credited = amt;
    b.je(addDays(inv.date, 5), `Credit note CN-${no.slice(4)} - ${inv.customer}`, [
      { account: inv.account, amount: amt },
      { account: "1100", amount: -amt },
    ]);
  }
  // Receipts and the write-off.
  for (const inv of invoices) {
    if (inv.writeOff) {
      b.je(inv.writeOff, `Write-off ${inv.no} - ${inv.customer}`, [
        { account: "1150", amount: inv.amount },
        { account: "1100", amount: -inv.amount },
      ]);
      inv.received = inv.amount;
      continue;
    }
    if (!inv.pay || inv.pay > YE) continue;
    const amount = round2(inv.amount - inv.credited + (inv.overpay ?? 0));
    inv.received = amount;
    b.je(inv.pay, `Receipt ${inv.no} - ${inv.customer}`, [
      { account: "1000", amount },
      { account: "1100", amount: -amount },
    ]);
  }
  // Messy: invoice INV-1103 was put on the customer's account with its income posted to suspense
  // instead of revenue, so the ledger shows Dr receivables / Cr suspense and no sale (no rule places it).
  if (messy) {
    invoices.push({ no: "INV-1103", customer: "Orchid Retail", date: "2026-11-18", amount: 1250, account: "4000", credited: 0, received: 0 });
    b.je("2026-11-18", `${SUSPENSE_POSTING} INV-1103 Orchid Retail`, [
      { account: "1100", amount: 1250 },
      { account: "2900", amount: -1250 },
    ]);
  }
  // Cash sales (posted on the 20th, so none falls in the last week of the year). The month's
  // purchases are drawn in the same loop, keeping the sequence of draws of earlier versions.
  const purchases: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const cashSales = Math.round((1000 + rand() * 2000) / 10) * 10;
    b.je(`2026-${mm(m)}-20`, `Cash sales ${mm(m)}/2026`, [
      { account: "1000", amount: cashSales },
      { account: "4000", amount: -cashSales },
    ]);
    purchases.push(Math.round((12500 + rand() * 5000) / 10) * 10);
  }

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
  const matrix = BUCKETS.map((bk, i) => ({ Bucket: bk, Gross: gross[i], Rate: RATES[i], Allowance: round2(gross[i] * RATES[i]) }));
  const allowanceRequired = round2(sum(matrix.map((m) => m.Allowance)) + KESTREL);
  const charge = round2(allowanceRequired - (PY_ALLOWANCE - 1100));
  b.je(YE, "Year-end loss allowance (provision matrix)", [
    { account: "6100", amount: charge },
    { account: "1150", amount: -charge },
  ]);

  // Everything else; the messy client posts one accrual to the ledger after exporting its journals.
  const LATE_ACCRUAL = 1850;
  operations(b, plan(2026, purchases), financing, messy ? { lateAccrual: LATE_ACCRUAL } : {});
  const late = messy ? b.entries.find((e) => e.description.includes("posted after the journal export")) : undefined;

  // Number the entries by date and flatten to journal lines (the export leaves out the late accrual).
  const sorted = b.entries.filter((e) => e !== late).sort((x, y) => x.date.localeCompare(y.date) || x.description.localeCompare(y.description));
  const lines: Line[] = sorted.flatMap((e, i) =>
    e.lines.map((l) => ({ entry: `JE${String(i + 1).padStart(4, "0")}`, date: e.date, account: l.account, description: e.description, amount: l.amount })),
  );

  return { messy, lines, books: { fy2024, fy2025, fy2026: b }, opening, open, matrix, KESTREL, kestrelBucket, PY_AR, PY_ALLOWANCE, LATE_ACCRUAL };
}

// ---------------------------------------------------------------------------
// Statement figures (currency units, unrounded), worked out the way a preparer would
// ---------------------------------------------------------------------------
const ASSETS = new Set(["Property, plant and equipment", "Right-of-use assets", "Intangible assets", "Inventories", "Trade and other receivables", "Cash and cash equivalents"]);
const WORKING_CAPITAL: [string, string][] = [
  ["Change in inventories", "Inventories"],
  ["Change in trade and other receivables", "Trade and other receivables"],
  ["Change in trade and other payables", "Trade and other payables"],
  ["Change in provisions", "Provisions"],
];
const SCF_FLOWS = [
  "Interest paid",
  "Income tax paid",
  "Interest received",
  "Acquisition of property, plant and equipment",
  "Acquisition of intangible assets",
  "Proceeds from issue of share capital",
  "Proceeds from loans and borrowings",
  "Repayment of borrowings",
  "Payment of lease liabilities",
  "Dividends paid",
];

/** Line figures (no totals) of one year, from its pre-closing TB, its opening position and its known cash flows. */
function lineFigures(b: Books): Record<StatementName, Record<string, number>> {
  const tb = (accs: string[]) => sum(accs.map((a) => b.tb[a] ?? 0));
  const open = (accs: string[]) => sum(accs.map((a) => b.opening[a] ?? 0));
  const profit = -tb(PNL);
  const sofp: Record<string, number> = {};
  for (const c of LAYOUT[SOFP].filter((x) => x.kind === "line")) {
    const v = tb(accountsOfCaption(SOFP, c.key));
    sofp[c.key] = ASSETS.has(c.key) ? v : -v;
  }
  sofp["Retained earnings"] = round2(sofp["Retained earnings"] + profit);
  const pl: Record<string, number> = {};
  for (const c of LAYOUT[PL].filter((x) => x.kind === "line" && !x.legacy)) pl[c.key] = -tb(accountsOfCaption(PL, c.key));

  const scf: Record<string, number> = {
    Depreciation: b.nonCash.Depreciation,
    Amortisation: b.nonCash.Amortisation,
    "Net finance costs": tb(["7000", "7100", "7110"]),
    "Cash and cash equivalents at 1 January": open(CASH_ACCOUNTS),
  };
  for (const [caption, line] of WORKING_CAPITAL) scf[caption] = -round2(tb(accountsOfCaption(SOFP, line)) - open(accountsOfCaption(SOFP, line)));
  for (const caption of SCF_FLOWS) scf[caption] = b.flows[caption] ?? 0;

  // The preparer's own check: the indirect method reconciles to the change in cash.
  const operating = sum([b.profitBeforeTax(), ...["Depreciation", "Amortisation", "Net finance costs", ...WORKING_CAPITAL.map(([c]) => c)].map((c) => scf[c])]);
  const change = round2(tb(CASH_ACCOUNTS) - open(CASH_ACCOUNTS));
  if (round2(operating + sum(SCF_FLOWS.map((c) => scf[c])) - change) !== 0) throw new Error(`Fixture ${b.year}: the cash flow statement does not reconcile to cash.`);

  return {
    [SOFP]: sofp,
    [PL]: pl,
    [SOCE]: {
      [equityKey(SOCE_OPENING, "Share capital")]: -open(["3000"]),
      [equityKey(SOCE_OPENING, "Retained earnings")]: -open(["3100", "3200"]),
      [equityKey("Dividends", "Retained earnings")]: -tb(["3200"]),
      [equityKey("Issue of share capital", "Share capital")]: -round2(tb(["3000"]) - open(["3000"])),
    },
    [SCF]: scf,
  } as Record<StatementName, Record<string, number>>;
}

const unitRound = (n: number, unit: number) => z(Math.sign(n) * Math.round(Math.abs(n) / unit));

/** Presented figures in the presentation unit: lines rounded, totals cast from the presented lines. */
function present(lines: Record<StatementName, Record<string, number>>, unit: number): StatementFigures {
  const out = {} as StatementFigures;
  for (const name of [PL, SOFP, SOCE, SCF]) {
    out[name] = {};
    // The template has no item of other comprehensive income, so its captions are not presented.
    for (const c of LAYOUT[name].filter((x) => !x.legacy)) {
      if (c.kind === "total") out[name][c.key] = z(c.of.reduce((s, p) => s + (out[name][p] ?? 0), 0));
      else if (c.kind === "carried") out[name][c.key] = out[c.from[0]][c.from[1]];
      else out[name][c.key] = unitRound(lines[name][c.key] ?? 0, unit);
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

/** The accounts a TB lists: every account with a balance, and the suspense account even when clear. */
const listed = (tb: Tb) => Object.keys(ACCOUNTS).filter((a) => (tb[a] ?? 0) !== 0 || a === "2900");
const tbSheet = (tb: Tb) => [
  ["Account", "Account name", "Line item", "Debit", "Credit"],
  ...listed(tb).map((a) => [a, ACCOUNTS[a][0], ACCOUNTS[a][1], tb[a] > 0 ? tb[a] : null, tb[a] < 0 ? -tb[a] : null]),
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

const HEADINGS = Object.fromEntries([SOFP, PL, SOCE, SCF].map((s) => [s, (y: string) => statementTitle(s, { yearEnd: `${y}-12-31` })])) as Record<
  StatementName,
  (year: string) => string
>;

async function statementsDocx(
  name: string,
  title: string,
  years: [string, string],
  current: StatementFigures,
  comparative: StatementFigures,
  unitNote: string,
  equityLayout: "columns" | "years" = "columns",
): Promise<UploadedFile> {
  const fmt = (v: number) => (v === 0 ? "-" : v < 0 ? `(${Math.abs(v).toLocaleString("en-GB")})` : v.toLocaleString("en-GB"));
  const cell = (t: string, right = false, bold = false, width = 2000) =>
    new TableCell({
      width: { size: right ? width : 5000, type: WidthType.DXA },
      children: [new Paragraph({ alignment: right ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: t, bold })] })],
    });
  const heading = (t: string, columns: number) => new TableRow({ children: [cell(t, false, true), ...Array.from({ length: columns }, () => cell("", true))] });

  // Statement of financial position, profit or loss and cash flows: one column per year, section headings above their captions.
  const yearTable = (s: StatementName) => {
    const rows = [new TableRow({ children: [cell(""), cell(years[0], true, true), cell(years[1], true, true)] })];
    let section: string | undefined;
    for (const c of LAYOUT[s].filter((x) => !x.column && !x.legacy)) {
      const a = current[s][c.key] ?? 0;
      const b = comparative[s][c.key] ?? 0;
      if (a === 0 && b === 0) continue;
      if (c.section && c.section !== section && (s === SOFP || s === SCF)) rows.push(heading(c.section, 2));
      section = c.section ?? section;
      rows.push(new TableRow({ children: [cell(c.caption, false, c.kind === "total"), cell(fmt(a), true, c.kind === "total"), cell(fmt(b), true, c.kind === "total")] }));
    }
    return new Table({ rows });
  };

  // Statement of changes in equity: columns per component, one block of rows per year.
  const equityTable = () => {
    const columns = [...EQUITY_COLUMNS, undefined];
    const rows = [new TableRow({ children: [cell(""), ...EQUITY_COLUMNS.map((c) => cell(c, true, true, 1600)), cell("Total equity", true, true, 1600)] })];
    const captions = [SOCE_OPENING, "Profit for the year", "Dividends", "Issue of share capital", SOCE_CLOSING];
    for (const [year, figures] of [[years[1], comparative], [years[0], current]] as const) {
      for (const caption of captions) {
        const values = columns.map((col) => figures[SOCE][equityKey(caption, col)] ?? 0);
        const balance = caption === SOCE_OPENING || caption === SOCE_CLOSING;
        if (!balance && values.every((v) => v === 0)) continue;
        rows.push(new TableRow({ children: [cell(balance ? `${caption} ${year}` : caption, false, balance), ...values.map((v) => cell(fmt(v), true, balance, 1600))] }));
      }
    }
    return new Table({ rows });
  };

  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title)] }),
          new Paragraph({ children: [new TextRun(unitNote)] }),
          ...[SOFP, PL, SOCE, SCF].flatMap((s) => [new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(HEADINGS[s](years[0]))] }), s === SOCE && equityLayout === "columns" ? equityTable() : yearTable(s)]),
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
  /** The client's statement of changes in equity: columns per component (the template), or the total only in two year columns. */
  equityLayout?: "columns" | "years";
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
  const { fy2024, fy2025, fy2026 } = d.books;
  const pyTb = fy2025.tb;
  const cyTb = fy2026.tb;

  // Statements: last year's audited (2025 vs 2024, whole units), the client's (2026 vs 2025).
  const pyLines = lineFigures(fy2025);
  const audited = present(pyLines, 1);
  const audited2024 = present(lineFigures(fy2024), 1);
  const priorYearStatements = await statementsDocx(
    "prior-year-statements.docx",
    `${client}: audited financial statements 2025`,
    ["2025", "2024"],
    audited,
    audited2024,
    "All amounts in currency units.",
  );

  const presented = present(lineFigures(fy2026), unit);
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
    options.equityLayout,
  );

  // Trade receivables schedule.
  const ar = d.lines.filter((l) => l.account === "1100" || l.account === "1150");
  let schedLines = ar;
  const cls = (l: Line) => {
    if (l.account === "1150") return l.description.startsWith("Write-off") ? "wou" : "charge";
    if (l.description.startsWith("Invoice") || l.description.startsWith(SUSPENSE_POSTING)) return "sale";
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

  // Revenue schedule (goods and services).
  const revenueAccounts = accountsOf("Revenue");
  const rev = d.lines.filter((l) => revenueAccounts.includes(l.account));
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
        const month = mm(i + 1);
        return book(`journals-2026-${month}.xlsx`, [["Journal lines", journalRows(d.lines.filter((l) => l.date.slice(5, 7) === month), MESSY_JOURNAL_HEADERS)]]);
      })
    : [book("journals-2026.xlsx", [["Journal lines", journalRows(d.lines)]])];
  const columnMaps: ColumnMaps = d.messy ? { journals: { "Doc No.": "Entry number", Narrative: "Description", Dr: "Debit", Cr: "Credit" } } : {};

  const accountMap: AccountMap = Object.fromEntries(
    Object.entries(ACCOUNTS).map(([a, [, lineItem]]) => [a, a === "1100" ? { lineItem, component: "gross" } : a === "1150" ? { lineItem, component: "loss-allowance" } : { lineItem }]),
  );

  const classifications: Classifications = {};
  if (d.messy) {
    const suspense = d.lines.find((l) => l.account === "1100" && l.description.startsWith(SUSPENSE_POSTING))!;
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
        why: "The client's schedule counts the suspense posting as a credit sale; the auditor deferred it, so it stays unclassified",
      },
      { kind: "rebuilt-vs-schedule", lineItem: TR, movement: "Gross trade receivables", difference: round2(90 + R), why: "Opening typo + missing receipt" },
      { kind: "schedule-vs-tb", lineItem: TR, movement: "Gross trade receivables", difference: round2(90 + R), why: "Opening typo + missing receipt" },
      {
        kind: "shallow-rebuilt-vs-tb",
        lineItem: "Accrued expenses",
        movement: null,
        difference: -d.LATE_ACCRUAL,
        why: "A December legal fees accrual was posted to the ledger after the journal export was run, so the TB holds a credit the journals do not",
      },
      { kind: "shallow-rebuilt-vs-tb", lineItem: "Administrative expenses", movement: null, difference: d.LATE_ACCRUAL, why: "The other side of the accrual missing from the journal export" },
    );
    key.judgementFlags.push(
      { kind: "unclassified-lines", lineItem: TR, movement: "Gross trade receivables", difference: 1250, why: "Dr receivables / Cr suspense: no rule places it and the auditor deferred it" },
      { kind: "suspense-balance", lineItem: "Other payables", movement: null, difference: -1250, why: "INV-1103's income sits in suspense (credit 1,250) instead of revenue, so suspense is not cleared at the year-end" },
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
    trialBalance: Object.fromEntries(listed(pyTb).map((a) => [a, pyTb[a] ?? 0])),
    statements: audited,
    // FY2025's postings by line and month (its summarised books), for the change analysis.
    monthly: monthlyOf(fy2025),
  };

  return {
    variant,
    client,
    settings,
    files: { currentTb: book("current-tb.xlsx", [["Trial balance", tbSheet(cyTb)]]), journals, agedListing, clientStatements, arSchedule, revenueSchedule, provisionMatrix },
    priorFiles: { priorYearTb: book("prior-year-tb.xlsx", [["Trial balance", tbSheet(pyTb)]]), priorYearStatements },
    prior,
    columnMaps,
    accountMap,
    classifications,
    answerKey: key,
  };
}
