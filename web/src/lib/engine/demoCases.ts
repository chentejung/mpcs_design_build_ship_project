// Two richer synthetic engagements for the fair demo, built the same way as Harbour and Bayside
// (fixtures.ts): a hand-set FY2023 closing position, FY2024 and FY2025 posted month by month, FY2026
// in full detail (one entry per invoice, credit note and receipt), so opening balances plus the
// year's journals equal the closing trial balance for every account. Statements are worked out the
// way a preparer would, from the trial balance and the cash flows the generator knows it made, never
// by running the engine; the answer keys come from the plant definitions.
//
//   group ("Meridian Group plc"):   a packaging distribution group reporting from a consolidated TB
//                                   (in pounds), its shape and proportions modelled on Macfarlane Group
//                                   PLC's 2023 consolidated statements (docs/demo-cases.md). A rich
//                                   chart, monthly journal files and a realistic mix of problems:
//                                   an FX revaluation in the TB but not the journals and a post-year-end
//                                   credit note in the aged listing stop the run; cut-off, duplicate
//                                   invoice, round-sum revenue accrual, outdated provision-matrix rate,
//                                   suspense, credit balance and an AI-classified contra are flags.
//   first-year ("Northwind Foods Ltd"): a food wholesaler in its first year on the platform (opening
//                                   balances and comparatives from last year's uploaded audited files).
//                                   Its books reconcile exactly, so its statements are examined, and the
//                                   statements comparison finds the client's presentation errors.
import { FINANCE_COSTS, FINANCE_INCOME, LAYOUT, lineByName, PL, SCF, SOCE, SOFP, equityKey, SOCE_OPENING } from "./catalogue";
import {
  addDays,
  book,
  JOURNAL_HEADERS,
  mm,
  present,
  rng,
  round2,
  statementsDocx,
  sum,
  type AnswerKey,
  type Fixture,
  type FixtureOptions,
} from "./fixtureKit";
import type { AccountMap, Classifications, EngagementSettings, PriorYear, StatementFigures, StatementName, UploadedFile } from "./types";

export const MERIDIAN = "Meridian Group plc";
export const NORTHWIND = "Northwind Foods Ltd";

const YE = "2026-12-31";
const PY_YE = "2025-12-31";

type Chart = Record<string, [name: string, line: string]>;
type Tb = Record<string, number>;
type Posting = { account: string; amount: number };
/** tag: what the line is on the revenue cycle's schedules (sale, receipt, cn, wo, wou, charge, reclass). */
type Entry = { date: string; description: string; lines: Posting[]; tag?: string; omit?: boolean };
type Line = { entry: string; date: string; account: string; description: string; amount: number; tag?: string };

// ---------------------------------------------------------------------------
// Charts of accounts (one numbering; Northwind uses a subset with its own names)
// ---------------------------------------------------------------------------
const MERIDIAN_CHART: Chart = {
  "1000": ["Bank - GBP current account", "Bank balances"],
  "1005": ["Bank - EUR current account", "Bank balances"],
  "1008": ["Bank - treasury deposit account", "Bank balances"],
  "1010": ["Petty cash", "Cash on hand"],
  "1100": ["Trade receivables control", "Trade receivables"],
  "1150": ["Loss allowance on trade receivables", "Trade receivables"],
  "1200": ["Inventory - packaging for resale", "Inventories"],
  "1210": ["Inventory - goods in transit", "Inventories"],
  "1300": ["Prepayments", "Prepayments"],
  "1310": ["Other receivables - rent and utility deposits", "Other receivables"],
  "1350": ["Accrued income", "Other receivables"],
  "1400": ["Land and buildings - cost", "Land and buildings"],
  "1410": ["Land and buildings - accumulated depreciation", "Land and buildings"],
  "1500": ["Plant and machinery - cost", "Plant and equipment"],
  "1510": ["Plant and machinery - accumulated depreciation", "Plant and equipment"],
  "1520": ["Motor vehicles - cost", "Motor vehicles"],
  "1530": ["Motor vehicles - accumulated depreciation", "Motor vehicles"],
  "1540": ["Fixtures and fittings - cost", "Fixtures and fittings"],
  "1550": ["Fixtures and fittings - accumulated depreciation", "Fixtures and fittings"],
  "1600": ["Right-of-use assets - property - cost", "Right-of-use assets"],
  "1610": ["Right-of-use assets - property - accumulated depreciation", "Right-of-use assets"],
  "1620": ["Right-of-use assets - vehicles - cost", "Right-of-use assets"],
  "1630": ["Right-of-use assets - vehicles - accumulated depreciation", "Right-of-use assets"],
  "1700": ["Goodwill", "Intangible assets"],
  "1710": ["Customer relationships - cost", "Intangible assets"],
  "1720": ["Customer relationships - accumulated amortisation", "Intangible assets"],
  "1730": ["Software - cost", "Intangible assets"],
  "1740": ["Software - accumulated amortisation", "Intangible assets"],
  "2000": ["Trade payables", "Trade payables"],
  "2100": ["Accruals", "Accrued expenses"],
  "2110": ["Deferred income - sublet rent received in advance", "Accrued expenses"],
  "2200": ["PAYE and national insurance payable", "Other taxation and social security"],
  "2220": ["Other payables - pension and employee deductions", "Other payables"],
  "2250": ["Deferred contingent consideration", "Other payables"],
  "2300": ["Bank loan - current portion", "Bank loans (current)"],
  "2350": ["Bank loan - non-current portion", "Bank loans (non-current)"],
  "2380": ["Bank overdraft", "Bank overdrafts"],
  "2400": ["Lease liabilities - current portion", "Lease liabilities (current)"],
  "2450": ["Lease liabilities - non-current portion", "Lease liabilities (non-current)"],
  "2500": ["Corporation tax payable", "Current tax liabilities"],
  "2600": ["Deferred tax liability", "Deferred tax liabilities"],
  "2700": ["Dilapidations provision", "Provisions"],
  "2900": ["Suspense", "Other payables"],
  "3000": ["Share capital", "Share capital"],
  "3100": ["Retained earnings", "Retained earnings"],
  "3200": ["Dividends", "Retained earnings"],
  "4000": ["Revenue - packaging distribution", "Revenue"],
  "4100": ["Revenue - manufactured packaging", "Revenue"],
  "4900": ["Other income - sublet rent", "Other income"],
  "4950": ["Foreign exchange gains and losses", "Other income"],
  "5000": ["Cost of goods sold", "Cost of sales"],
  "5100": ["Inbound freight and duty", "Cost of sales"],
  "6000": ["Delivery fleet running costs", "Distribution costs"],
  "6010": ["Third-party carriage", "Distribution costs"],
  "6100": ["Impairment loss on trade receivables", "Impairment loss on trade receivables"],
  "6200": ["Salaries and wages", "Administrative expenses"],
  "6210": ["Rent, rates and utilities", "Administrative expenses"],
  "6220": ["Insurance", "Administrative expenses"],
  "6230": ["IT and telecoms", "Administrative expenses"],
  "6240": ["Audit, legal and professional fees", "Administrative expenses"],
  "6250": ["Depreciation - property, plant and equipment", "Administrative expenses"],
  "6255": ["Depreciation - right-of-use assets", "Administrative expenses"],
  "6260": ["Amortisation of intangible assets", "Administrative expenses"],
  "6270": ["Travel and marketing", "Administrative expenses"],
  "7000": ["Interest income", "Finance income"],
  "7100": ["Interest on bank loan and overdraft", "Interest on bank overdrafts and loans"],
  "7110": ["Interest on lease liabilities", "Interest on lease liabilities"],
  "8000": ["Current tax expense", "Current tax expense"],
  "8100": ["Deferred tax expense", "Deferred tax expense"],
};

const NORTHWIND_CHART: Chart = {
  "1000": ["Bank - current account", "Bank balances"],
  "1008": ["Bank - deposit account", "Bank balances"],
  "1010": ["Petty cash", "Cash on hand"],
  "1100": ["Trade debtors", "Trade receivables"],
  "1150": ["Provision for doubtful debts", "Trade receivables"],
  "1200": ["Stock - chilled and ambient", "Inventories"],
  "1300": ["Prepayments", "Prepayments"],
  "1310": ["Other debtors", "Other receivables"],
  "1500": ["Cold store equipment - cost", "Plant and equipment"],
  "1510": ["Cold store equipment - depreciation", "Plant and equipment"],
  "1520": ["Delivery vans - cost", "Motor vehicles"],
  "1530": ["Delivery vans - depreciation", "Motor vehicles"],
  "1540": ["Office fixtures - cost", "Fixtures and fittings"],
  "1550": ["Office fixtures - depreciation", "Fixtures and fittings"],
  "1600": ["Right-of-use asset - warehouse", "Right-of-use assets"],
  "1610": ["Right-of-use asset - warehouse - depreciation", "Right-of-use assets"],
  "1620": ["Right-of-use asset - refrigerated vans", "Right-of-use assets"],
  "1630": ["Right-of-use asset - refrigerated vans - depreciation", "Right-of-use assets"],
  "1730": ["Ordering platform software - cost", "Intangible assets"],
  "1740": ["Ordering platform software - amortisation", "Intangible assets"],
  "2000": ["Trade creditors", "Trade payables"],
  "2100": ["Accruals", "Accrued expenses"],
  "2200": ["PAYE and NIC", "Other taxation and social security"],
  "2300": ["Bank loan - due within one year", "Bank loans (current)"],
  "2350": ["Bank loan - due after one year", "Bank loans (non-current)"],
  "2400": ["Lease liabilities - within one year", "Lease liabilities (current)"],
  "2450": ["Lease liabilities - after one year", "Lease liabilities (non-current)"],
  "2500": ["Corporation tax", "Current tax liabilities"],
  "2600": ["Deferred tax", "Deferred tax liabilities"],
  "2700": ["Dilapidations provision", "Provisions"],
  "3000": ["Ordinary share capital", "Share capital"],
  "3100": ["Retained earnings", "Retained earnings"],
  "3200": ["Dividends paid", "Retained earnings"],
  "4000": ["Sales - wholesale accounts", "Revenue"],
  "4010": ["Sales - cash and carry", "Revenue"],
  "4900": ["Other income - sublet rent", "Other income"],
  "5000": ["Cost of sales - food and drink", "Cost of sales"],
  "5100": ["Stock spoilage and write-offs", "Cost of sales"],
  "6000": ["Drivers' wages", "Distribution costs"],
  "6010": ["Fuel and van running costs", "Distribution costs"],
  "6100": ["Bad debts", "Impairment loss on trade receivables"],
  "6200": ["Office and warehouse salaries", "Administrative expenses"],
  "6210": ["Rates and utilities", "Administrative expenses"],
  "6220": ["Insurance", "Administrative expenses"],
  "6240": ["Accountancy and legal fees", "Administrative expenses"],
  "6250": ["Depreciation", "Administrative expenses"],
  "6255": ["Depreciation - right-of-use assets", "Administrative expenses"],
  "6260": ["Amortisation", "Administrative expenses"],
  "7000": ["Bank interest received", "Finance income"],
  "7100": ["Bank loan interest", "Interest on bank overdrafts and loans"],
  "7110": ["Lease interest", "Interest on lease liabilities"],
  "8000": ["Corporation tax charge", "Current tax expense"],
  "8100": ["Deferred tax charge", "Deferred tax expense"],
};

const CASH_LINES = new Set(["Bank balances", "Cash on hand"]);

/** Chart helpers: which accounts belong to which lines and captions. */
function chartOf(chart: Chart) {
  const line = (a: string) => lineByName(chart[a][1])!;
  const accounts = Object.keys(chart);
  const ofCaption = (statement: StatementName, caption: string) => accounts.filter((a) => line(a).statement === statement && line(a).caption === caption);
  const pnl = accounts.filter((a) => line(a).statement === PL);
  const tax = pnl.filter((a) => line(a).flow === "tax");
  const retained = accounts.filter((a) => chart[a][1] === "Retained earnings");
  return {
    chart,
    accounts,
    ofCaption,
    pnl,
    tax,
    cash: accounts.filter((a) => CASH_LINES.has(chart[a][1])),
    /** Pre-closing TB closed into retained earnings (3100): profit or loss and dividends. */
    close(tb: Tb): Tb {
      const out: Tb = {};
      for (const a of accounts) out[a] = pnl.includes(a) || (retained.includes(a) && a !== "3100") ? 0 : (tb[a] ?? 0);
      out["3100"] = sum([...pnl, ...retained].map((a) => tb[a] ?? 0));
      return out;
    },
  };
}
type ChartInfo = ReturnType<typeof chartOf>;

/** One year's books: opening position, every entry, and the cash flows the preparer knows it made. */
class Ledger {
  readonly entries: Entry[] = [];
  readonly tb: Tb;
  /** Investing, financing, interest and tax cash flows by statement of cash flows caption (inflow positive). */
  readonly flows: Record<string, number> = {};
  readonly nonCash = { Depreciation: 0, Amortisation: 0 };

  constructor(
    readonly c: ChartInfo,
    readonly year: number,
    readonly opening: Tb,
  ) {
    this.tb = { ...opening };
  }

  je(date: string, description: string, lines: Posting[], flows: Record<string, number> = {}, extra: { tag?: string; omit?: boolean } = {}) {
    const ls = lines.filter((l) => l.amount !== 0);
    if (!ls.length) return;
    if (sum(ls.map((l) => l.amount)) !== 0) throw new Error(`Fixture entry "${description}" does not balance.`);
    for (const l of ls) if (!this.c.chart[l.account]) throw new Error(`Fixture entry "${description}": account ${l.account} is not in the chart.`);
    this.entries.push({ date, description, lines: ls, ...extra });
    for (const l of ls) this.tb[l.account] = round2((this.tb[l.account] ?? 0) + l.amount);
    for (const [caption, v] of Object.entries(flows)) this.flows[caption] = round2((this.flows[caption] ?? 0) + v);
  }

  bal(accounts: string[]) {
    return sum(accounts.map((a) => this.tb[a] ?? 0));
  }

  profitBeforeTax() {
    return -this.bal(this.c.pnl.filter((a) => !this.c.tax.includes(a)));
  }
}

/** A year's net postings by statement line and calendar month (debit positive), as a completed engagement publishes them. */
function monthlyOf(b: Ledger): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const e of b.entries.filter((x) => !x.omit)) {
    for (const l of e.lines) (out[b.c.chart[l.account][1]] ??= Array.from({ length: 12 }, () => 0))[Number(e.date.slice(5, 7)) - 1] += l.amount;
  }
  for (const k of Object.keys(out)) out[k] = out[k].map(round2);
  return out;
}

// ---------------------------------------------------------------------------
// Everything outside the revenue cycle, month by month: purchases, payroll, overheads, fixed
// assets, leases, the bank loan and overdraft, equity and tax.
// ---------------------------------------------------------------------------
type Lease = { start: string; cost: number; months: number; payment: number; cost_: "1600" | "1620"; dep: "1610" | "1630"; what: string };
type Loan = { start: string; amount: number; quarterly: number; what: string };
type Company = {
  c: ChartInfo;
  /** PPE classes: cost account, accumulated depreciation account, annual rate on cost. */
  depreciation: { cost: string; acc: string; rate: number; what: string }[];
  amortisation: { cost: string; acc: string; rate: number; what: string }[];
  /** Monthly interest rate on lease liabilities; quarterly rate on the bank loan; monthly rate on the overdraft. */
  leaseRate: number;
  loanRate: number;
  overdraftRate: number;
  leases: Lease[];
  loans: Loan[];
  /** Trade payables of the last months of the previous year, paid in January (and February). */
  payablesDue: number[];
};
type Ops = {
  /** Cost of goods sold by month. */
  cogs: number[];
  /** Inventory built over the year (purchases above cost of sales), spread evenly. */
  inventoryBuild: number;
  /** Months after purchase that suppliers are paid. */
  supplierLag: 1 | 2;
  /** Inbound freight as a share of purchases (Meridian only). */
  freightRate?: number;
  payroll: { account: string; gross: number; who: string }[];
  overheads: { account: string; monthly: number; what: string; accrueDecember?: boolean; quarterly?: boolean }[];
  premium: number;
  auditFee: number;
  /** Sublet rent received each 1 October for the next twelve months (deferred income), or each quarter. */
  rent: { annual: number; inAdvance: boolean };
  interestIncome: number;
  capex: { date: string; account: string; amount: number; what: string }[];
  software: { date: string; amount: number; what: string }[];
  newLeases: Lease[];
  newLoans: Loan[];
  overdraft?: { date: string; amount: number }[];
  /** The provision at the year-end (topped up by a year-end charge to rent, rates and utilities). */
  provision: number;
  dividend: { date: string; amount: number };
  deferredTax: number;
};

const QUARTER_ENDS = [3, 6, 9, 12];
const startedBy = (date: string, month: string) => date.slice(0, 7) <= month;

function operations(b: Ledger, co: Company, ops: Ops) {
  const y = b.year;
  const bank = "1000";
  const leaseBalance = () => -b.bal(["2400", "2450"]);
  const loanBalance = () => -b.bal(["2300", "2350"]);
  const payTax = 0.22;

  // Balances from last year settled in the year.
  co.payablesDue.forEach((amount, i) => b.je(`${y}-0${i + 1}-10`, `Supplier payments ${i === 0 && co.payablesDue.length > 1 ? `11/${y - 1}` : `12/${y - 1}`}`, [{ account: "2000", amount }, { account: bank, amount: -amount }]));
  b.je(`${y}-01-12`, `PAYE and NIC paid 12/${y - 1}`, [{ account: "2200", amount: -(b.opening["2200"] ?? 0) }, { account: bank, amount: b.opening["2200"] ?? 0 }]);
  b.je(`${y}-01-15`, `Year-end accruals paid ${y - 1}`, [{ account: "2100", amount: -(b.opening["2100"] ?? 0) }, { account: bank, amount: b.opening["2100"] ?? 0 }]);
  b.je(`${y}-09-30`, `Corporation tax paid ${y - 1}`, [{ account: "2500", amount: -(b.opening["2500"] ?? 0) }, { account: bank, amount: b.opening["2500"] ?? 0 }], { "Income tax paid": b.opening["2500"] ?? 0 });
  co.leases.push(...ops.newLeases);

  const build = Array.from({ length: 12 }, (_, i) => (i < 11 ? Math.round(ops.inventoryBuild / 12 / 10) * 10 : 0));
  build[11] = round2(ops.inventoryBuild - sum(build));
  const purchases = ops.cogs.map((c, i) => round2(c + build[i]));
  const due: number[] = [];
  const openingPrepayment = b.opening["1300"] ?? 0;
  const openingDeferred = -(b.opening["2110"] ?? 0);
  const payrollTotal = sum(ops.payroll.map((p) => p.gross));

  for (let m = 1; m <= 12; m++) {
    const p = `${y}-${mm(m)}`;
    const tag = `${mm(m)}/${y}`;
    // Purchases on credit, paid after the supplier lag; cost of goods sold as the goods are sold.
    b.je(`${p}-15`, `Purchases ${tag}`, [{ account: "1200", amount: purchases[m - 1] }, { account: "2000", amount: -purchases[m - 1] }]);
    due.push(purchases[m - 1]);
    if (m > ops.supplierLag) {
      const amount = due[m - 1 - ops.supplierLag];
      b.je(`${p}-10`, `Supplier payments ${mm(m - ops.supplierLag)}/${y}`, [{ account: "2000", amount }, { account: bank, amount: -amount }]);
    }
    b.je(`${p}-28`, `Cost of goods sold ${tag}`, [{ account: "5000", amount: ops.cogs[m - 1] }, { account: "1200", amount: -ops.cogs[m - 1] }]);
    if (ops.freightRate) {
      const freight = Math.round((purchases[m - 1] * ops.freightRate) / 10) * 10;
      b.je(`${p}-17`, `Inbound freight and duty ${tag}`, [{ account: "5100", amount: freight }, { account: bank, amount: -freight }]);
    }

    // Payroll: net pay now, PAYE and NIC (22%) the following month.
    for (const pr of ops.payroll) {
      const tax = round2(pr.gross * payTax);
      b.je(`${p}-25`, `Payroll ${tag} - ${pr.who}`, [{ account: pr.account, amount: pr.gross }, { account: bank, amount: -(pr.gross - tax) }, { account: "2200", amount: -tax }]);
    }
    if (m > 1) {
      const tax = round2(payrollTotal * payTax);
      b.je(`${p}-12`, `PAYE and NIC paid ${mm(m - 1)}/${y}`, [{ account: "2200", amount: tax }, { account: bank, amount: -tax }]);
    }

    for (const o of ops.overheads) {
      if (o.quarterly && !QUARTER_ENDS.includes(m)) continue;
      const amount = o.quarterly ? o.monthly * 3 : o.monthly;
      if (m === 12 && o.accrueDecember) b.je(`${y}-12-31`, `Accrual: ${o.what} 12/${y}`, [{ account: o.account, amount }, { account: "2100", amount: -amount }]);
      else b.je(`${p}-18`, `${o.what[0].toUpperCase()}${o.what.slice(1)} ${o.quarterly ? `Q${m / 3} ${y}` : tag}`, [{ account: o.account, amount }, { account: bank, amount: -amount }]);
    }
    b.je(`${p}-05`, `Petty cash top-up ${tag}`, [{ account: "1010", amount: 250 }, { account: bank, amount: -250 }]);
    b.je(`${p}-27`, `Petty cash expenses ${tag}`, [{ account: "6210", amount: 250 }, { account: "1010", amount: -250 }]);
    b.je(`${p}-28`, `Deposit interest received ${tag}`, [{ account: "1008", amount: ops.interestIncome }, { account: "7000", amount: -ops.interestIncome }], { "Interest received": ops.interestIncome });

    // Insurance: the premium paid each July covers July to June.
    if (m === 7) b.je(`${p}-01`, `Insurance premium July ${y} - June ${y + 1}`, [{ account: "1300", amount: ops.premium }, { account: bank, amount: -ops.premium }]);
    const release = m <= 6 ? round2(openingPrepayment / 6) : round2(ops.premium / 12);
    b.je(`${p}-28`, `Insurance prepayment released ${tag}`, [{ account: "6220", amount: release }, { account: "1300", amount: -release }]);

    // Sublet rent: in advance each October (released monthly from deferred income), or quarterly.
    if (ops.rent.inAdvance) {
      if (m === 10) b.je(`${p}-01`, `Sublet rent received October ${y} - September ${y + 1}`, [{ account: bank, amount: ops.rent.annual }, { account: "2110", amount: -ops.rent.annual }]);
      const r = m <= 9 ? round2(openingDeferred / 9) : round2(ops.rent.annual / 12);
      b.je(`${p}-28`, `Sublet rent released ${tag}`, [{ account: "2110", amount: r }, { account: "4900", amount: -r }]);
    } else if (QUARTER_ENDS.includes(m)) {
      b.je(`${p}-21`, `Sublet rent received Q${m / 3} ${y}`, [{ account: bank, amount: ops.rent.annual / 4 }, { account: "4900", amount: -ops.rent.annual / 4 }]);
    }

    // Fixed assets bought for cash this month, then the month's depreciation and amortisation.
    for (const x of ops.capex.filter((x) => x.date.slice(0, 7) === p)) {
      b.je(x.date, `Purchase of ${x.what}`, [{ account: x.account, amount: x.amount }, { account: bank, amount: -x.amount }], { "Acquisition of property, plant and equipment": -x.amount });
    }
    for (const s of ops.software.filter((x) => x.date.slice(0, 7) === p)) {
      b.je(s.date, `Purchase of ${s.what}`, [{ account: "1730", amount: s.amount }, { account: bank, amount: -s.amount }], { "Acquisition of intangible assets": -s.amount });
    }
    for (const l of ops.newLeases.filter((x) => x.start.slice(0, 7) === p)) {
      b.je(l.start, `New lease: ${l.what}`, [{ account: l.cost_, amount: l.cost }, { account: "2450", amount: -l.cost }]);
    }
    for (const d of co.depreciation) {
      const dep = Math.round(((b.tb[d.cost] ?? 0) * d.rate) / 12);
      b.je(`${p}-28`, `Depreciation ${tag} - ${d.what}`, [{ account: "6250", amount: dep }, { account: d.acc, amount: -dep }]);
      b.nonCash.Depreciation += dep;
    }
    for (const dep of ["1610", "1630"] as const) {
      const amount = sum(co.leases.filter((l) => l.dep === dep && startedBy(l.start, p)).map((l) => Math.round(l.cost / l.months)));
      b.je(`${p}-28`, `Depreciation ${tag} - right-of-use ${dep === "1610" ? "property" : "vehicles"}`, [{ account: "6255", amount }, { account: dep, amount: -amount }]);
      b.nonCash.Depreciation += amount;
    }
    for (const a of co.amortisation) {
      const amort = Math.round(((b.tb[a.cost] ?? 0) * a.rate) / 12);
      b.je(`${p}-28`, `Amortisation ${tag} - ${a.what}`, [{ account: "6260", amount: amort }, { account: a.acc, amount: -amort }]);
      b.nonCash.Amortisation += amort;
    }

    // Leases: one payment a month, interest on the liability.
    const payment = sum(co.leases.filter((l) => startedBy(l.start, p)).map((l) => l.payment));
    if (payment) {
      const interest = Math.round(leaseBalance() * co.leaseRate);
      b.je(`${p}-01`, `Lease payments ${tag}`, [{ account: "2400", amount: payment - interest }, { account: "7110", amount: interest }, { account: bank, amount: -payment }], {
        "Payment of lease liabilities": -(payment - interest),
        "Interest paid": -interest,
      });
    }
    // Bank loans: drawn down, then repaid quarterly with interest.
    for (const l of ops.newLoans.filter((x) => x.start.slice(0, 7) === p)) {
      b.je(l.start, `Bank loan drawn down (${l.what})`, [{ account: bank, amount: l.amount }, { account: "2350", amount: -l.amount }], { "Proceeds from loans and borrowings": l.amount });
      co.loans.push(l);
    }
    if (QUARTER_ENDS.includes(m) && loanBalance() > 0) {
      const interest = Math.round(loanBalance() * co.loanRate);
      const principal = Math.min(sum(co.loans.filter((l) => l.start.slice(0, 7) < p).map((l) => l.quarterly)), loanBalance());
      b.je(`${p}-28`, `Bank loan repayment Q${m / 3} ${y}`, [{ account: "2300", amount: principal }, { account: "7100", amount: interest }, { account: bank, amount: -(principal + interest) }], {
        "Repayment of borrowings": -principal,
        "Interest paid": -interest,
      });
    }
    // The overdraft: drawn or repaid, interest monthly.
    for (const o of (ops.overdraft ?? []).filter((x) => x.date.slice(0, 7) === p)) {
      b.je(o.date, o.amount > 0 ? "Overdraft facility drawn" : "Overdraft facility repaid", [{ account: bank, amount: o.amount }, { account: "2380", amount: -o.amount }], {
        [o.amount > 0 ? "Proceeds from loans and borrowings" : "Repayment of borrowings"]: o.amount,
      });
    }
    const od = -(b.tb["2380"] ?? 0);
    if (od > 0) {
      const interest = Math.round(od * co.overdraftRate);
      b.je(`${p}-28`, `Overdraft interest ${tag}`, [{ account: "7100", amount: interest }, { account: bank, amount: -interest }], { "Interest paid": -interest });
    }
  }

  b.je(ops.dividend.date, `Final dividend ${y - 1} paid`, [{ account: "3200", amount: ops.dividend.amount }, { account: bank, amount: -ops.dividend.amount }], { "Dividends paid": -ops.dividend.amount });

  // Year-end: accruals, the provision, the current portions of the loan and leases, tax.
  const ye = `${y}-12-31`;
  b.je(ye, `Accrual: audit fee ${y}`, [{ account: "6240", amount: ops.auditFee }, { account: "2100", amount: -ops.auditFee }]);
  const charge = round2(ops.provision + (b.tb["2700"] ?? 0));
  b.je(ye, `Dilapidations provision ${y}`, [{ account: "6210", amount: charge }, { account: "2700", amount: -charge }]);

  const loanCurrent = Math.min(loanBalance(), 4 * sum(co.loans.map((l) => l.quarterly)));
  const loanMove = round2(loanCurrent + (b.tb["2300"] ?? 0));
  b.je(ye, "Reclassify the current portion of the bank loan", [{ account: "2350", amount: loanMove }, { account: "2300", amount: -loanMove }]);
  let balance = leaseBalance();
  let leaseCurrent = 0;
  for (let m = 1; m <= 12; m++) {
    const principal = Math.min(balance, sum(co.leases.map((l) => l.payment)) - Math.round(balance * co.leaseRate));
    leaseCurrent += principal;
    balance -= principal;
  }
  const leaseMove = round2(leaseCurrent + (b.tb["2400"] ?? 0));
  b.je(ye, "Reclassify the current portion of lease liabilities", [{ account: "2450", amount: leaseMove }, { account: "2400", amount: -leaseMove }]);

  const currentTax = Math.max(0, Math.round(b.profitBeforeTax() * 0.25) - ops.deferredTax);
  b.je(ye, `Corporation tax ${y}`, [{ account: "8000", amount: currentTax }, { account: "2500", amount: -currentTax }]);
  b.je(ye, `Deferred tax ${y}`, [{ account: "8100", amount: ops.deferredTax }, { account: "2600", amount: -ops.deferredTax }]);

  // Next year pays this year's last purchases.
  co.payablesDue = due.slice(12 - ops.supplierLag);
}

/** A lease's liability after its payments up to (and including) a month, and its months elapsed. */
function leaseAt(l: Lease, rate: number, through: string) {
  let liability = l.cost;
  let months = 0;
  for (let d = l.start.slice(0, 7); d <= through; ) {
    liability -= l.payment - Math.round(liability * rate);
    months += 1;
    const [yy, m] = d.split("-").map(Number);
    d = m === 12 ? `${yy + 1}-01` : `${yy}-${mm(m + 1)}`;
  }
  return { liability, months };
}

/** Opening lease balances (current and non-current) and right-of-use depreciation of leases running at a year-end. */
function leasePosition(leases: Lease[], rate: number, through: string) {
  let liability = 0;
  const dep: Record<string, number> = {};
  for (const l of leases) {
    const at = leaseAt(l, rate, through);
    liability += at.liability;
    dep[l.dep] = (dep[l.dep] ?? 0) + Math.round(l.cost / l.months) * at.months;
  }
  let next = liability;
  let current = 0;
  for (let m = 1; m <= 12; m++) {
    const p = sum(leases.map((l) => l.payment)) - Math.round(next * rate);
    current += p;
    next -= p;
  }
  return { current, nonCurrent: liability - current, dep };
}

// ---------------------------------------------------------------------------
// Sales summarised by month (FY2024, FY2025), ending at a given receivables position
// ---------------------------------------------------------------------------
function summarySales(
  b: Ledger,
  monthly: number[],
  split: { account: string; share: number }[],
  target: { gross: number; allowance: number; writeOff: number },
  cash?: { account: string; monthly: number[] },
) {
  const y = b.year;
  for (let m = 1; m <= 12; m++) {
    const credit = monthly[m - 1];
    const parts = split.map((s, i) => (i < split.length - 1 ? Math.round(credit * s.share) : 0));
    parts[parts.length - 1] = round2(credit - sum(parts));
    b.je(`${y}-${mm(m)}-27`, `Credit sales ${mm(m)}/${y}`, [{ account: "1100", amount: credit }, ...split.map((s, i) => ({ account: s.account, amount: -parts[i] }))]);
    if (cash) b.je(`${y}-${mm(m)}-20`, `Cash and carry sales ${mm(m)}/${y}`, [{ account: "1000", amount: cash.monthly[m - 1] }, { account: cash.account, amount: -cash.monthly[m - 1] }]);
  }
  b.je(`${y}-06-30`, `Write-offs ${y}`, [{ account: "1150", amount: target.writeOff }, { account: "1100", amount: -target.writeOff }]);
  const owed = round2((b.tb["1100"] ?? 0) - target.gross);
  const receipts = monthly.map((s, i) => (i < 11 ? Math.round(((b.opening["1100"] ?? 0) / 12 + s * 0.88) / 10) * 10 : 0));
  receipts[11] = round2(owed - sum(receipts.slice(0, 11)));
  for (let m = 1; m <= 12; m++) b.je(`${y}-${mm(m)}-28`, `Receipts from customers ${mm(m)}/${y}`, [{ account: "1000", amount: receipts[m - 1] }, { account: "1100", amount: -receipts[m - 1] }]);
  const charge = round2(target.allowance + (b.tb["1150"] ?? 0));
  b.je(`${y}-12-31`, `Loss allowance ${y}`, [{ account: "6100", amount: charge }, { account: "1150", amount: -charge }]);
}

// ---------------------------------------------------------------------------
// FY2026 sales in detail: invoices, credit notes, receipts, write-offs
// ---------------------------------------------------------------------------
type Invoice = {
  no: string;
  customer: string;
  date: string;
  amount: number;
  account: string;
  pay?: string;
  /** Paid into this account (the EUR customer pays into the EUR account). */
  bank?: string;
  writeOff?: string;
  overpay?: number;
  opening?: boolean;
  credited: number;
  received: number;
  /** Settled by contra against the customer's supplier account. */
  contra?: number;
  /** Year-end revaluation of a foreign-currency balance (in the ledger, not in the journals). */
  revaluation?: number;
};
type Customer = { name: string; size: number; days: number; account: string; bank?: string };

const RATES = [0.004, 0.012, 0.03, 0.08, 0.3];
const BUCKETS = ["Not yet due", "1-30 days", "31-60 days", "61-90 days", "Over 90 days"];
const bucketOf = (due: string) => {
  const dpd = Math.round((Date.parse(YE) - Date.parse(due)) / 86400000);
  return dpd <= 0 ? 0 : dpd <= 30 ? 1 : dpd <= 60 ? 2 : dpd <= 90 ? 3 : 4;
};

/** Posts this year's invoices, credit notes, write-offs and receipts. */
function postSales(b: Ledger, invoices: Invoice[], creditNotes: { no: string; invoice: string; amount: number }[]) {
  for (const inv of invoices.filter((i) => !i.opening)) {
    b.je(inv.date, `Invoice ${inv.no} - ${inv.customer}`, [{ account: "1100", amount: inv.amount }, { account: inv.account, amount: -inv.amount }], {}, { tag: "sale" });
  }
  for (const cn of creditNotes) {
    const inv = invoices.find((i) => i.no === cn.invoice)!;
    inv.credited = round2(inv.credited + cn.amount);
    b.je(addDays(inv.date, 6), `Credit note ${cn.no} - ${inv.customer} (against ${inv.no})`, [{ account: inv.account, amount: cn.amount }, { account: "1100", amount: -cn.amount }], {}, { tag: "cn" });
  }
  for (const inv of invoices) {
    if (inv.writeOff) {
      b.je(inv.writeOff, `Write-off ${inv.no} - ${inv.customer}`, [{ account: "1150", amount: inv.amount }, { account: "1100", amount: -inv.amount }], {}, { tag: "wo" });
      inv.received = inv.amount;
      continue;
    }
    if (!inv.pay || inv.pay > YE) continue;
    const amount = round2(inv.amount - inv.credited - (inv.contra ?? 0) + (inv.overpay ?? 0));
    inv.received = amount;
    b.je(inv.pay, `Receipt ${inv.no} - ${inv.customer}`, [{ account: inv.bank ?? "1000", amount }, { account: "1100", amount: -amount }], {}, { tag: "receipt" });
  }
}

type ListingRow = { customer: string; invoice: string; date: string; due: string; outstanding: number };

/** The open items at the year-end, as the client's subledger lists them. */
function openItems(invoices: Invoice[], terms: number): ListingRow[] {
  return invoices
    .map((i) => ({ ...i, outstanding: round2(i.amount - i.credited - (i.contra ?? 0) - i.received + (i.revaluation ?? 0)) }))
    .filter((i) => i.outstanding !== 0)
    .map((i) => ({
      customer: i.customer,
      invoice: i.overpay ? "UNAPPLIED" : i.no,
      date: i.overpay ? i.pay! : i.date,
      due: i.overpay ? i.pay! : addDays(i.date, terms),
      outstanding: i.outstanding,
    }));
}

/** Number the entries by date and flatten them to journal lines (entries the export leaves out are skipped). */
function journalLines(b: Ledger, prefix: string): Line[] {
  const sorted = b.entries.filter((e) => !e.omit).sort((x, y) => x.date.localeCompare(y.date) || x.description.localeCompare(y.description));
  return sorted.flatMap((e, i) => e.lines.map((l) => ({ entry: `${prefix}${String(i + 1).padStart(5, "0")}`, date: e.date, account: l.account, description: e.description, amount: l.amount, tag: e.tag })));
}

// ---------------------------------------------------------------------------
// Statement figures, worked out the way a preparer would
// ---------------------------------------------------------------------------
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

function lineFigures(b: Ledger): Record<StatementName, Record<string, number>> {
  const { c } = b;
  const tb = (accs: string[]) => sum(accs.map((a) => b.tb[a] ?? 0));
  const open = (accs: string[]) => sum(accs.map((a) => b.opening[a] ?? 0));
  const profit = -tb(c.pnl);
  const sofp: Record<string, number> = {};
  for (const cap of LAYOUT[SOFP].filter((x) => x.kind === "line")) {
    const accs = c.ofCaption(SOFP, cap.key);
    const v = tb(accs);
    const debit = accs.length ? lineByName(c.chart[accs[0]][1])!.presented === "debit" : true;
    sofp[cap.key] = debit ? v : -v;
  }
  sofp["Retained earnings"] = round2(sofp["Retained earnings"] + profit);
  const pl: Record<string, number> = {};
  for (const cap of LAYOUT[PL].filter((x) => x.kind === "line" && !x.legacy)) pl[cap.key] = -tb(c.ofCaption(PL, cap.key));

  const finance = [...c.ofCaption(PL, FINANCE_INCOME), ...c.ofCaption(PL, FINANCE_COSTS)];
  const scf: Record<string, number> = {
    Depreciation: b.nonCash.Depreciation,
    Amortisation: b.nonCash.Amortisation,
    "Net finance costs": tb(finance),
    "Cash and cash equivalents at 1 January": open(c.cash),
  };
  for (const [caption, line] of WORKING_CAPITAL) scf[caption] = -round2(tb(c.ofCaption(SOFP, line)) - open(c.ofCaption(SOFP, line)));
  for (const caption of SCF_FLOWS) scf[caption] = b.flows[caption] ?? 0;

  // The preparer's own check: the indirect method reconciles to the change in cash.
  const operating = sum([b.profitBeforeTax(), ...["Depreciation", "Amortisation", "Net finance costs", ...WORKING_CAPITAL.map(([k]) => k)].map((k) => scf[k])]);
  const change = round2(tb(c.cash) - open(c.cash));
  if (round2(operating + sum(SCF_FLOWS.map((k) => scf[k])) - change) !== 0) throw new Error(`Fixture ${b.year}: the cash flow statement does not reconcile to cash.`);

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

const scaled = (f: StatementFigures, unit: number): StatementFigures =>
  Object.fromEntries(Object.entries(f).map(([s, rows]) => [s, Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v * unit]))])) as StatementFigures;

// ---------------------------------------------------------------------------
// Writers
// ---------------------------------------------------------------------------
const listed = (c: ChartInfo, tb: Tb) => c.accounts.filter((a) => (tb[a] ?? 0) !== 0 || /suspense/i.test(c.chart[a][0]));
const tbSheet = (c: ChartInfo, tb: Tb) => [
  ["Account", "Account name", "Line item", "Debit", "Credit"],
  ...listed(c, tb).map((a) => [a, c.chart[a][0], c.chart[a][1], tb[a] > 0 ? tb[a] : null, tb[a] < 0 ? -tb[a] : null]),
];
const journalRows = (c: ChartInfo, ls: Line[]) => [
  JOURNAL_HEADERS,
  ...ls.map((l) => [l.entry, l.date, l.account, c.chart[l.account][0], l.description, l.amount > 0 ? l.amount : null, l.amount < 0 ? -l.amount : null]),
];

type RevenueFiles = { arSchedule: UploadedFile; revenueSchedule: UploadedFile; agedListing: UploadedFile; provisionMatrix: UploadedFile };

/**
 * The revenue cycle's schedules as the client prepares them from its ledger: the trade receivables
 * schedule (with an FX row the client typed from its year-end revaluation), the revenue schedule,
 * the aged listing and the provision matrix.
 */
function revenueFiles(input: {
  c: ChartInfo;
  lines: Line[];
  openingGross: number;
  openingAllowance: number;
  /** Rollforward amounts the client typed for movements the journals do not hold. */
  typedFx?: number;
  listing: (ListingRow & { bucket: string })[];
  matrix: { Bucket: string; Gross: number; Rate: number; Allowance: number }[];
  assessed: { customer: string; gross: number; allowance: number }[];
}): RevenueFiles {
  const { c, lines } = input;
  const ar = lines.filter((l) => l.account === "1100" || l.account === "1150");
  const total = (tag: string, account: string) => sum(ar.filter((l) => l.tag === tag && l.account === account).map((l) => Math.abs(l.amount)));
  const fx = input.typedFx ?? 0;
  const grossRf = [
    ["Movement", "Amount"],
    ["Opening balance", input.openingGross],
    ["Credit sales", total("sale", "1100")],
    ["Cash receipts", total("receipt", "1100")],
    ["Credit notes", total("cn", "1100")],
    ["Write-offs", total("wo", "1100")],
    ["Foreign exchange", fx],
    ["Reclassifications", -total("reclass", "1100")],
    ["Closing balance", null],
  ];
  const allowRf = [
    ["Movement", "Amount"],
    ["Opening balance", input.openingAllowance],
    ["Impairment charge", total("charge", "1150")],
    ["Reversals", 0],
    ["Write-offs used", total("wo", "1150")],
    ["Foreign exchange", 0],
    ["Closing balance", null],
  ];
  const grossClose = round2(input.openingGross + total("sale", "1100") - total("receipt", "1100") - total("cn", "1100") - total("wo", "1100") + fx - total("reclass", "1100"));
  const allowClose = round2(input.openingAllowance + total("charge", "1150") - total("wo", "1150"));
  const arSchedule = book("trade-receivables-schedule.xlsx", [
    ["Journal lines", journalRows(c, ar)],
    ["Rollforward", grossRf, (ws) => (ws.B9 = { t: "n", v: grossClose, f: "B2+B3-B4-B5-B6+B7+B8" })],
    ["Allowance rollforward", allowRf, (ws) => (ws.B7 = { t: "n", v: allowClose, f: "B2+B3-B4-B5+B6" })],
  ]);

  // Revenue schedule: credit sales and credit notes (through receivables), cash sales, and other.
  const revenueAccounts = c.accounts.filter((a) => c.chart[a][1] === "Revenue");
  const rev = lines.filter((l) => revenueAccounts.includes(l.account));
  const entryAccounts = new Map<string, string[]>();
  for (const l of lines) entryAccounts.set(l.entry, [...(entryAccounts.get(l.entry) ?? []), l.account]);
  const kind = (l: Line) => {
    const others = entryAccounts.get(l.entry) ?? [];
    if (others.includes("1100")) return -l.amount >= 0 ? "Credit sales" : "Credit notes";
    if (others.some((a) => c.cash.includes(a))) return -l.amount >= 0 ? "Cash sales" : "Credit notes";
    return "Other";
  };
  const revOf = (k: string) => sum(rev.filter((l) => kind(l) === k).map((l) => -l.amount));
  const [creditSales, cashSales, creditNotes, other] = [revOf("Credit sales"), revOf("Cash sales"), -revOf("Credit notes"), revOf("Other")];
  const revenueSchedule = book("revenue-schedule.xlsx", [
    ["Journal lines", journalRows(c, rev)],
    [
      "Rollforward",
      [["Movement", "Amount"], ["Opening balance", 0], ["Credit sales", creditSales], ["Cash sales", cashSales], ["Credit notes", creditNotes], ["Other", other], ["Closing balance", null]],
      (ws) => (ws.B7 = { t: "n", v: round2(creditSales + cashSales - creditNotes + other), f: "B2+B3+B4-B5+B6" }),
    ],
  ]);

  const agedListing = book("aged-listing.xlsx", [
    ["Aged listing", [["Customer", "Invoice number", "Invoice date", "Due date", "Outstanding", "Bucket"], ...input.listing.map((r) => [r.customer, r.invoice, r.date, r.due, r.outstanding, r.bucket])]],
  ]);
  const provisionMatrix = book("provision-matrix.xlsx", [
    ["Provision matrix", [["Bucket", "Gross", "Rate", "Allowance"], ...input.matrix.map((m) => [m.Bucket, m.Gross, m.Rate, m.Allowance])]],
    ["Individually assessed", [["Customer", "Gross", "Allowance"], ...input.assessed.map((a) => [a.customer, a.gross, a.allowance])]],
  ]);
  return { arSchedule, revenueSchedule, agedListing, provisionMatrix };
}

const accountMapOf = (c: ChartInfo): AccountMap =>
  Object.fromEntries(c.accounts.map((a) => [a, a === "1100" ? { lineItem: c.chart[a][1], component: "gross" } : a === "1150" ? { lineItem: c.chart[a][1], component: "loss-allowance" } : { lineItem: c.chart[a][1] }]));

const laterOf = (a: string, b: string) => (a > b ? a : b);
const lineId = (l: Line) => `${l.entry}|${l.account}|${l.amount.toFixed(2)}`;

/** Monthly amounts around a level, deterministic, rounded to tens. */
const around = (rand: () => number, level: number, spread = 0.12) => Array.from({ length: 12 }, () => Math.round((level * (1 - spread + rand() * 2 * spread)) / 10) * 10);
/** Scales amounts to a total, rounded to tens; the largest takes the remainder. */
function scaleTo(xs: number[], total: number): number[] {
  const s = sum(xs);
  const out = xs.map((x) => Math.round((x * total) / s / 10) * 10);
  const i = out.indexOf(Math.max(...out));
  out[i] = round2(out[i] + total - sum(out));
  return out;
}

// ===========================================================================
// Meridian Group plc
// ===========================================================================
const MERIDIAN_CUSTOMERS: Customer[] = [
  { name: "Albion Retail Supplies", size: 210000, days: 57, account: "4000" },
  { name: "Brightwater Foods", size: 185000, days: 53, account: "4000" },
  { name: "Calder Engineering", size: 120000, days: 61, account: "4100" },
  { name: "Dunmore Pharmaceuticals", size: 165000, days: 45, account: "4000" },
  { name: "Eastgate Logistics", size: 240000, days: 65, account: "4000" },
  { name: "Fenwick Electricals", size: 95000, days: 43, account: "4000" },
  { name: "Glenrock Cosmetics", size: 130000, days: 55, account: "4100" },
  { name: "Hartley Print", size: 70000, days: 40, account: "4000" },
  { name: "Ironbridge Components", size: 110000, days: 59, account: "4100" },
  { name: "Juniper Home", size: 150000, days: 50, account: "4000" },
  { name: "Kingsway Medical", size: 90000, days: 47, account: "4000" },
  { name: "Larkfield Garden Centres", size: 125000, days: 67, account: "4000" },
  { name: "Marlow Wines", size: 80000, days: 42, account: "4000" },
  { name: "Northpoint E-commerce", size: 260000, days: 63, account: "4000" },
  { name: "Oakham Furniture", size: 105000, days: 52, account: "4100" },
  { name: "Rhein Verpackung GmbH", size: 140000, days: 55, account: "4000", bank: "1005" },
];

const MERIDIAN_COMPANY = (): Company => ({
  c: chartOf(MERIDIAN_CHART),
  depreciation: [
    { cost: "1400", acc: "1410", rate: 0.02, what: "buildings" },
    { cost: "1500", acc: "1510", rate: 0.1, what: "plant and machinery" },
    { cost: "1520", acc: "1530", rate: 0.2, what: "motor vehicles" },
    { cost: "1540", acc: "1550", rate: 0.15, what: "fixtures and fittings" },
  ],
  amortisation: [
    { cost: "1710", acc: "1720", rate: 0.1, what: "customer relationships" },
    { cost: "1730", acc: "1740", rate: 0.25, what: "software" },
  ],
  leaseRate: 0.0036,
  loanRate: 0.0175,
  overdraftRate: 0.007,
  leases: [
    { start: "2021-01-01", cost: 3900000, months: 120, payment: 40100, cost_: "1600", dep: "1610", what: "Northampton distribution centre (10 years)" },
    { start: "2022-07-01", cost: 800000, months: 60, payment: 14900, cost_: "1620", dep: "1630", what: "delivery fleet (5 years)" },
  ],
  loans: [],
  payablesDue: [940000, 1010000],
});

function meridianOps(year: number, cogs: number[], revenue: number): Ops {
  const g = year === 2026 ? 1 : year === 2025 ? 0.9 : 0.86;
  return {
    cogs,
    inventoryBuild: year === 2026 ? 260000 : 60000,
    supplierLag: 2,
    freightRate: 0.02,
    payroll: [
      { account: "6200", gross: Math.round(345000 * g), who: "sales, warehouse and administration" },
      { account: "6000", gross: Math.round(52000 * g), who: "drivers" },
    ],
    overheads: [
      { account: "6000", monthly: Math.round(24000 * g), what: "fleet fuel and maintenance" },
      { account: "6010", monthly: Math.round(revenue * 0.011 / 120) * 10, what: "third-party carriage" },
      { account: "6210", monthly: Math.round(26000 * g), what: "rates and utilities", accrueDecember: true },
      { account: "6230", monthly: Math.round(23000 * g), what: "IT and telecoms" },
      { account: "6240", monthly: Math.round(11000 * g), what: "legal and advisory fees", quarterly: true },
      { account: "6270", monthly: Math.round(28000 * g), what: "travel and marketing" },
    ],
    premium: Math.round(126000 * g),
    auditFee: Math.round(95000 * g),
    rent: { annual: 60000, inAdvance: true },
    interestIncome: year === 2026 ? 1100 : 900,
    capex:
      year === 2026
        ? [
            { date: "2026-03-16", account: "1520", amount: 168000, what: "three rigid delivery vehicles" },
            { date: "2026-08-03", account: "1500", amount: 236000, what: "an automated case-erecting line" },
            { date: "2026-10-19", account: "1540", amount: 74000, what: "Daventry office fit-out" },
          ]
        : year === 2025
          ? [{ date: "2025-05-12", account: "1500", amount: 128000, what: "a pallet racking extension" }]
          : [{ date: "2024-04-08", account: "1520", amount: 96000, what: "two vans" }],
    software: year === 2026 ? [{ date: "2026-05-11", amount: 145000, what: "a warehouse management system" }] : [],
    newLeases:
      year === 2026
        ? [{ start: "2026-07-01", cost: 1850000, months: 120, payment: 19050, cost_: "1600", dep: "1610", what: "Daventry distribution centre (10 years)" }]
        : [],
    newLoans: year === 2026 ? [{ start: "2026-07-01", amount: 2500000, quarterly: 125000, what: "five-year term loan for the Daventry fit-out" }] : [],
    overdraft: year === 2026 ? [{ date: "2026-01-20", amount: -70400 }, { date: "2026-12-22", amount: 185000 }] : year === 2025 ? [{ date: "2025-12-19", amount: 15400 }] : [{ date: "2024-12-20", amount: 19000 }],
    provision: year === 2026 ? 214000 : year === 2025 ? 171000 : 160000,
    dividend: { date: `${year}-05-22`, amount: year === 2026 ? 620000 : year === 2025 ? 560000 : 500000 },
    deferredTax: year === 2026 ? 52000 : 38000,
  };
}

function meridianClosing2023(co: Company): Tb {
  const lp = leasePosition(co.leases, co.leaseRate, "2023-12");
  const tb: Tb = {
    "1000": 520000,
    "1005": 118000,
    "1008": 300000,
    "1010": 1000,
    "1100": 2240000,
    "1150": -58000,
    "1200": 1560000,
    "1210": 162000,
    "1300": 54000,
    "1310": 85000,
    "1400": 520000,
    "1410": -95000,
    "1500": 640000,
    "1510": -262000,
    "1520": 280000,
    "1530": -121000,
    "1540": 150000,
    "1550": -61000,
    "1600": 3900000,
    "1610": -lp.dep["1610"],
    "1620": 800000,
    "1630": -lp.dep["1630"],
    "1700": 6394100,
    "1710": 3200000,
    "1720": -980000,
    "1730": 420000,
    "1740": -150000,
    "2000": -1950000,
    "2100": -310000,
    "2110": -45000,
    "2200": -88000,
    "2220": -38000,
    "2250": -352700,
    "2380": -36000,
    "2400": -lp.current,
    "2450": -lp.nonCurrent,
    "2500": -380000,
    "2600": -820000,
    "2700": -150000,
    "3000": -4000000,
  };
  tb["3100"] = -sum(Object.values(tb));
  return tb;
}

async function buildMeridian(options: FixtureOptions): Promise<Fixture> {
  const unit = options.presentationUnit ?? 1;
  const co = MERIDIAN_COMPANY();
  const { c } = co;
  const rand = rng(31122026);

  // ---- FY2026 invoices first (amounts only), so last year's figures can be set against them ----
  const invoices: Invoice[] = [];
  let n = 4100;
  for (let m = 1; m <= 12; m++) {
    for (const cu of MERIDIAN_CUSTOMERS) {
      const date = `2026-${mm(m)}-${mm(2 + Math.floor(rand() * 20))}`;
      const amount = Math.round((cu.size * (0.85 + rand() * 0.3)) / 10) * 10;
      invoices.push({ no: `INV-${++n}`, customer: cu.name, date, amount, account: cu.account, pay: addDays(date, cu.days + Math.floor(rand() * 8)), bank: cu.bank, credited: 0, received: 0 });
    }
  }
  // Quayside Interiors goes into administration in October: its August and September invoices are never paid.
  invoices.push({ no: "INV-4310", customer: "Quayside Interiors", date: "2026-08-14", amount: 64200, account: "4000", credited: 0, received: 0 });
  invoices.push({ no: "INV-4320", customer: "Quayside Interiors", date: "2026-09-11", amount: 58900, account: "4000", credited: 0, received: 0 });
  // Sterling Laboratories pays INV-4330 twice over in part: 12,480 unapplied cash (a credit balance).
  invoices.push({ no: "INV-4330", customer: "Sterling Laboratories", date: "2026-10-06", amount: 41600, account: "4100", pay: "2026-11-20", overpay: 12480, credited: 0, received: 0 });
  // Plant: cut-off. Goods dispatched to Northpoint on 5 January 2027, invoiced on 29 December 2026.
  const CUTOFF = 86400;
  invoices.push({ no: "INV-4398", customer: "Northpoint E-commerce", date: "2026-12-29", amount: CUTOFF, account: "4000", credited: 0, received: 0 });
  // Plant: duplicate. INV-4251 (Eastgate, October) keyed in twice; Eastgate paid it once.
  const dupOf = invoices.find((i) => i.customer === "Eastgate Logistics" && i.date.slice(0, 7) === "2026-10")!;
  const DUP = dupOf.amount;
  dupOf.pay = addDays(dupOf.date, 49);
  const duplicate: Invoice = { ...dupOf, date: addDays(dupOf.date, 3), pay: undefined, credited: 0, received: 0 };
  invoices.push(duplicate);
  // Calder disputes its May invoice and Hartley has not paid June's: both over 90 days past due at the year-end.
  for (const [who, month] of [["Calder Engineering", "05"], ["Hartley Print", "06"]]) invoices.find((i) => i.customer === who && i.date.slice(5, 7) === month)!.pay = undefined;
  // Plant: contra. Larkfield also supplies pallets: 21,350 of its June invoice settled against its supplier account.
  const contraInv = invoices.find((i) => i.customer === "Larkfield Garden Centres" && i.date.slice(0, 7) === "2026-06")!;
  const CONTRA = 21350;
  contraInv.contra = CONTRA;
  const creditNotes = [
    { no: "CN-0561", invoice: invoices.find((i) => i.customer === "Brightwater Foods" && i.date.slice(0, 7) === "2026-03")!.no, amount: 8420 },
    { no: "CN-0562", invoice: invoices.find((i) => i.customer === "Juniper Home" && i.date.slice(0, 7) === "2026-05")!.no, amount: 12650 },
    { no: "CN-0563", invoice: invoices.find((i) => i.customer === "Glenrock Cosmetics" && i.date.slice(0, 7) === "2026-08")!.no, amount: 5930 },
  ];
  // Plant: a round-sum revenue accrual on 31 December with no document behind it.
  const ACCRUAL = 250000;
  const monthRevenue = Array.from({ length: 12 }, (_, i) =>
    round2(sum(invoices.filter((x) => Number(x.date.slice(5, 7)) === i + 1).map((x) => x.amount)) - sum(creditNotes.filter((cn) => Number(invoices.find((x) => x.no === cn.invoice)!.date.slice(5, 7)) === i + 1).map((cn) => cn.amount))),
  );
  const revenue2026 = round2(sum(monthRevenue) + ACCRUAL);

  // ---- Last year's receivables: open invoices at 31 December 2025 (customers paid faster then) ----
  const REV2025 = Math.round(revenue2026 / 1.18 / 10) * 10;
  const PY_AR_TARGET = Math.round((REV2025 * 41) / 365 / 10) * 10;
  const opening: Invoice[] = [];
  let o = 3950;
  for (const cu of MERIDIAN_CUSTOMERS) {
    opening.push({ no: `INV-${++o}`, customer: cu.name, date: `2025-12-${mm(3 + Math.floor(rand() * 18))}`, amount: Math.round(cu.size / 1.18), account: cu.account, bank: cu.bank, credited: 0, received: 0, opening: true });
    if (cu.days >= 60) opening.push({ no: `INV-${++o}`, customer: cu.name, date: `2025-11-${mm(15 + Math.floor(rand() * 10))}`, amount: Math.round(cu.size / 1.18 / 3), account: cu.account, bank: cu.bank, credited: 0, received: 0, opening: true });
  }
  opening.push({ no: "INV-3871", customer: "Harlow Stationers", date: "2025-06-17", amount: 18400, account: "4000", credited: 0, received: 0, opening: true });
  const scaledAmounts = scaleTo(opening.slice(0, -1).map((i) => i.amount), PY_AR_TARGET - 18400);
  opening.slice(0, -1).forEach((inv, i) => (inv.amount = scaledAmounts[i]));
  opening.forEach((inv) => {
    if (inv.customer === "Harlow Stationers") inv.writeOff = "2026-04-30";
    else inv.pay = laterOf(addDays(inv.date, 38 + Math.floor(rand() * 6)), addDays("2026-01-05", Math.floor(rand() * 9)));
  });
  const PY_AR = sum(opening.map((i) => i.amount));
  const PY_ALLOWANCE = 61300;

  // ---- FY2024 and FY2025, summarised by month ----
  const start = meridianClosing2023(co);
  const fy2024 = new Ledger(c, 2024, start);
  const r24 = rng(2024);
  const rev2024 = Math.round(REV2025 / 1.04 / 10) * 10;
  const m24 = scaleTo(around(r24, rev2024 / 12), rev2024);
  summarySales(fy2024, m24, [{ account: "4000", share: 0.78 }, { account: "4100", share: 0.22 }], { gross: 2380000, allowance: 59600, writeOff: 41000 });
  operations(fy2024, co, meridianOps(2024, m24.map((x) => Math.round(x * 0.636)), rev2024));

  const fy2025 = new Ledger(c, 2025, c.close(fy2024.tb));
  const r25 = rng(2025);
  const m25 = scaleTo(around(r25, REV2025 / 12, 0.06), REV2025);
  summarySales(fy2025, m25, [{ account: "4000", share: 0.78 }, { account: "4100", share: 0.22 }], { gross: PY_AR, allowance: PY_ALLOWANCE, writeOff: 44500 });
  operations(fy2025, co, meridianOps(2025, m25.map((x) => Math.round(x * 0.632)), REV2025));

  // ---- FY2026 in detail ----
  const openingTb = c.close(fy2025.tb);
  if (openingTb["1100"] !== PY_AR || openingTb["1150"] !== -PY_ALLOWANCE) throw new Error("Meridian: FY2025 closing receivables do not match the opening invoices.");
  const b = new Ledger(c, 2026, openingTb);
  const all = [...opening, ...invoices];
  postSales(b, all, creditNotes);
  b.je("2026-06-30", `Contra: ${contraInv.customer} invoice ${contraInv.no} set against its supplier account`, [{ account: "2000", amount: CONTRA }, { account: "1100", amount: -CONTRA }], {}, { tag: "reclass" });
  for (const q of QUARTER_ENDS) {
    const swept = sum(all.filter((i) => i.bank === "1005" && i.pay && i.pay.slice(0, 7) <= `2026-${mm(q)}` && i.pay.slice(0, 7) > `2026-${mm(q - 3)}`).map((i) => i.received));
    b.je(`2026-${mm(q)}-24`, `Transfer EUR receipts to GBP account Q${q / 3} 2026`, [{ account: "1000", amount: swept }, { account: "1005", amount: -swept }]);
  }
  b.je(YE, "Year-end revenue accrual - management estimate", [{ account: "1350", amount: ACCRUAL }, { account: "4000", amount: -ACCRUAL }]);
  // Plant: suspense. A receipt the cashiers could not identify, held in suspense.
  const SUSPENSE = 18640;
  b.je("2026-12-21", "Unidentified receipt - bank giro credit BGC 771204", [{ account: "1000", amount: SUSPENSE }, { account: "2900", amount: -SUSPENSE }]);

  // Plant: FX. Rhein Verpackung's open EUR invoices revalued at the closing rate by a top-side
  // adjustment to the consolidated TB: in the ledger and the aged listing, not in the journal export.
  const rhein = all.filter((i) => i.customer === "Rhein Verpackung GmbH" && (!i.pay || i.pay > YE));
  for (const i of rhein) i.revaluation = Math.round(i.amount * 0.032);
  const FX = sum(rhein.map((i) => i.revaluation ?? 0));
  b.je(YE, "Year-end revaluation of EUR receivables (top-side, consolidation)", [{ account: "1100", amount: FX }, { account: "4950", amount: -FX }], {}, { omit: true });

  // Year-end aged listing (60-day terms) and provision matrix.
  const open = openItems(all, 60);
  const quayside = open.filter((r) => r.customer === "Quayside Interiors");
  const QUAYSIDE = sum(quayside.map((r) => r.outstanding));
  // Plant: a credit note raised on 12 January 2027 for December goods returned by Albion, picked up
  // because the listing was run on 14 January.
  const POST_YE_CN = 15760;
  const listing = [
    ...open,
    { customer: "Albion Retail Supplies", invoice: "CN-0601", date: "2027-01-12", due: "2027-01-12", outstanding: -POST_YE_CN },
  ].map((r) => ({ ...r, bucket: BUCKETS[bucketOf(r.due)] }));
  const matrixRows = open.filter((r) => r.customer !== "Quayside Interiors" && r.outstanding > 0);
  const gross = BUCKETS.map((_, i) => sum(matrixRows.filter((r) => bucketOf(r.due) === i).map((r) => r.outstanding)));
  // Plant: outdated rate. The Over 90 days rate was updated to this year's 30% but the allowance
  // column still applies last year's 18%.
  const OLD_RATE = 0.18;
  const matrix = BUCKETS.map((bk, i) => ({ Bucket: bk, Gross: gross[i], Rate: RATES[i], Allowance: round2(gross[i] * (i === 4 ? OLD_RATE : RATES[i])) }));
  const allowanceRequired = round2(sum(matrix.map((m) => m.Allowance)) + QUAYSIDE);
  const writtenOff = 18400;
  b.je(YE, "Year-end loss allowance (provision matrix)", [{ account: "6100", amount: round2(allowanceRequired - (PY_ALLOWANCE - writtenOff)) }, { account: "1150", amount: -round2(allowanceRequired - (PY_ALLOWANCE - writtenOff)) }], {}, { tag: "charge" });

  // Everything else.
  const cogs2026 = monthRevenue.map((r, i) => Math.round((r + (i === 11 ? ACCRUAL : 0)) * 0.628));
  operations(b, co, meridianOps(2026, cogs2026, revenue2026));
  const lines = journalLines(b, "MG");

  // ---- Statements: last year's audited (2025 vs 2024), the client's (2026 vs 2025) ----
  // Presented in whole pounds: the engine rounds each line to the presentation unit and casts totals
  // from the rounded lines, so in thousands its rebuilt statements of a group this size would not
  // cross-cast (total assets against total equity and liabilities, closing cash, total equity).
  const client = MERIDIAN;
  const pyLines = lineFigures(fy2025);
  const audited = present(pyLines, unit);
  const priorYearStatements = await statementsDocx(
    "prior-year-statements.docx",
    `${client}: audited consolidated financial statements 2025`,
    ["2025", "2024"],
    audited,
    present(lineFigures(fy2024), unit),
    unit === 1000 ? "All amounts in thousands of pounds (£000)." : "All amounts in pounds.",
    "columns",
    true,
  );
  // The client's figures reach the ledger's TB, including the FX revaluation the journals miss.
  const presented = present(lineFigures(b), unit);
  const comparative = present(pyLines, unit);
  options.editClientStatements?.({ current: presented, comparative });
  const clientStatements = await statementsDocx(
    "client-statements.docx",
    `${client}: consolidated financial statements 2026 (client-prepared)`,
    ["2026", "2025"],
    presented,
    comparative,
    unit === 1000 ? "All amounts in thousands of pounds (£000)." : "All amounts in pounds.",
    options.equityLayout,
    true,
  );

  const files = revenueFiles({
    c,
    lines,
    openingGross: PY_AR,
    openingAllowance: PY_ALLOWANCE,
    typedFx: FX,
    listing,
    matrix,
    assessed: [{ customer: "Quayside Interiors", gross: QUAYSIDE, allowance: QUAYSIDE }],
  });
  const journals = Array.from({ length: 12 }, (_, i) => book(`journals-2026-${mm(i + 1)}.xlsx`, [["Journal lines", journalRows(c, lines.filter((l) => l.date.slice(5, 7) === mm(i + 1)))]]));

  // ---- Preparation and the answer key ----
  const contraLine = lines.find((l) => l.tag === "reclass" && l.account === "1100")!;
  const classifications: Classifications = { [lineId(contraLine)]: { category: "reclassification", aiSuggested: true } };
  const cutoffEntry = lines.find((l) => l.description.startsWith("Invoice INV-4398"))!.entry;
  const accrualEntry = lines.find((l) => l.description.startsWith("Year-end revenue accrual"))!.entry;
  const g90 = gross[4];
  const outdated = round2(round2(g90 * OLD_RATE) - round2(g90 * RATES[4]));
  const TR = "Trade receivables";
  const GROSS = "Gross trade receivables";
  const key: AnswerKey = {
    variant: "group",
    client,
    outcome: "stopped",
    differences: [
      {
        kind: "listing-vs-tb",
        lineItem: TR,
        movement: GROSS,
        difference: -POST_YE_CN,
        why: "The aged listing was run on 14 January 2027 and includes credit note CN-0601 (12 January 2027, Albion's December goods returned), so it is 15,760 below the ledger",
      },
      { kind: "schedule-movement", lineItem: TR, movement: `${GROSS}: Foreign exchange`, difference: FX, why: "The schedule's Foreign exchange row holds the EUR revaluation, which no journal line in the export carries" },
      { kind: "rebuilt-vs-schedule", lineItem: TR, movement: GROSS, difference: FX, why: "The schedule (and TB) include the top-side FX revaluation; the rebuilt rollforward from the journals does not" },
      { kind: "rebuilt-vs-tb", lineItem: TR, movement: GROSS, difference: FX, why: "Dr receivables for the EUR revaluation is in the consolidated TB but not in the journal export" },
      { kind: "shallow-rebuilt-vs-tb", lineItem: "Other income", movement: null, difference: -FX, why: "Cr foreign exchange gains: the other side of the top-side revaluation, missing from the journal export" },
    ],
    judgementFlags: [
      { kind: "journal-entry-test", lineItem: "Revenue", movement: null, difference: CUTOFF, why: `Cut-off: ${cutoffEntry} INV-4398 dated 29 December 2026 for goods dispatched on 5 January 2027` },
      { kind: "journal-entry-test", lineItem: "Revenue", movement: null, difference: ACCRUAL, why: `${accrualEntry}: a round 250,000 revenue accrual on 31 December with no document reference` },
      { kind: "revenue-unusual-account", lineItem: "Revenue", movement: null, difference: ACCRUAL, why: `${accrualEntry} credits revenue against accrued income (1350), not receivables or cash` },
      { kind: "duplicate-invoice", lineItem: TR, movement: null, difference: DUP, why: `${dupOf.no} (Eastgate Logistics, October) posted twice; Eastgate paid it once, so the second copy is still open in the listing` },
      { kind: "listing-after-year-end", lineItem: TR, movement: null, difference: -POST_YE_CN, why: "CN-0601 is dated 12 January 2027, after the year-end" },
      { kind: "matrix-arithmetic", lineItem: TR, movement: "Over 90 days", difference: outdated, why: "Over 90 days: rate updated to 30% but the allowance still applies last year's 18%" },
      { kind: "allowance-vs-matrix", lineItem: TR, movement: "Loss allowance", difference: outdated, why: "The ledger allowance follows the matrix's outdated Over 90 days allowance, so it is below the re-performed matrix" },
      { kind: "suspense-balance", lineItem: "Other payables", movement: null, difference: -SUSPENSE, why: "An unidentified receipt of 18,640 (21 December) sits in suspense at the year-end" },
      { kind: "credit-balances", lineItem: TR, movement: null, difference: -12480, why: "Sterling Laboratories overpaid INV-4330 by 12,480 (unapplied cash)" },
      { kind: "ai-classified-line", lineItem: TR, movement: GROSS, difference: -CONTRA, why: "The Larkfield contra (Dr trade payables / Cr receivables) has no rule; the auditor confirmed the AI's suggestion, reclassification" },
    ],
    statementDifferences: [],
    deferredLines: [],
    notes: [
      "The stop rule fires (the FX revaluation is in the TB but not the journals; the aged listing holds a post-year-end credit note), so the client-prepared statements are not examined.",
      "Titles read \"Consolidated statement of …\" (a group engagement).",
    ],
  };

  const prior: PriorYear = {
    yearEnd: PY_YE,
    balances: Object.fromEntries(Object.entries(openingTb).filter(([, v]) => v !== 0)),
    trialBalance: Object.fromEntries(listed(c, fy2025.tb).map((a) => [a, fy2025.tb[a] ?? 0])),
    statements: scaled(audited, unit),
    monthly: monthlyOf(fy2025),
  };
  const settings: EngagementSettings = {
    periodStart: "2026-01-01",
    yearEnd: YE,
    presentationUnit: unit,
    performanceMateriality: 90000,
    clearlyTrivial: 4500,
    fluctuationPercent: 10,
    fluctuationAmount: 100000,
    group: true,
  };
  return {
    variant: "group",
    client,
    settings,
    files: { currentTb: book("current-tb.xlsx", [["Trial balance", tbSheet(c, b.tb)]]), journals, clientStatements, ...files },
    priorFiles: { priorYearTb: book("prior-year-tb.xlsx", [["Trial balance", tbSheet(c, fy2025.tb)]]), priorYearStatements },
    prior,
    columnMaps: {},
    accountMap: accountMapOf(c),
    classifications,
    answerKey: key,
  };
}

// ===========================================================================
// Northwind Foods Ltd
// ===========================================================================
const NORTHWIND_CUSTOMERS: Customer[] = [
  { name: "Copper Kettle Cafes", size: 26200, days: 34, account: "4000" },
  { name: "Dales Hotel Group", size: 45000, days: 44, account: "4000" },
  { name: "Elm Street School Catering", size: 22500, days: 28, account: "4000" },
  { name: "Fairway Golf Club", size: 11200, days: 31, account: "4000" },
  { name: "Harbourside Brasserie", size: 17500, days: 38, account: "4000" },
  { name: "Millbrook Care Homes", size: 40000, days: 40, account: "4000" },
  { name: "Riverside Pub Company", size: 33700, days: 47, account: "4000" },
  { name: "St Aidan's Hospital Trust", size: 51200, days: 52, account: "4000" },
  { name: "Thornbury Event Caterers", size: 20000, days: 36, account: "4000" },
  { name: "Wolds Farm Shops", size: 15000, days: 30, account: "4000" },
];

const NORTHWIND_COMPANY = (): Company => ({
  c: chartOf(NORTHWIND_CHART),
  depreciation: [
    { cost: "1500", acc: "1510", rate: 0.125, what: "cold store equipment" },
    { cost: "1520", acc: "1530", rate: 0.15, what: "delivery vans" },
    { cost: "1540", acc: "1550", rate: 0.2, what: "office fixtures" },
  ],
  amortisation: [{ cost: "1730", acc: "1740", rate: 0.2, what: "ordering platform" }],
  leaseRate: 0.0042,
  loanRate: 0.018,
  overdraftRate: 0,
  leases: [{ start: "2022-04-01", cost: 420000, months: 84, payment: 5980, cost_: "1600", dep: "1610", what: "Hessle Road warehouse (7 years)" }],
  loans: [{ start: "2023-01-01", amount: 240000, quarterly: 12000, what: "equipment loan" }],
  payablesDue: [168000],
});

function northwindOps(year: number, cogs: number[]): Ops {
  const g = year === 2026 ? 1 : year === 2025 ? 0.94 : 0.9;
  return {
    cogs,
    inventoryBuild: year === 2026 ? 64000 : 12000,
    supplierLag: 1,
    payroll: [
      { account: "6000", gross: Math.round(15500 * g), who: "drivers" },
      { account: "6200", gross: Math.round(18500 * g), who: "office and warehouse" },
    ],
    overheads: [
      { account: "6010", monthly: Math.round(6800 * g), what: "fuel and van running costs" },
      { account: "6210", monthly: Math.round(4700 * g), what: "rates and utilities", accrueDecember: true },
      { account: "6240", monthly: Math.round(1500 * g), what: "accountancy and legal fees", quarterly: true },
    ],
    premium: Math.round(21600 * g),
    auditFee: Math.round(16500 * g),
    rent: { annual: 14400, inAdvance: false },
    interestIncome: year === 2026 ? 180 : 140,
    capex:
      year === 2026
        ? [
            { date: "2026-02-23", account: "1500", amount: 46500, what: "a blast chiller" },
            { date: "2026-12-30", account: "1500", amount: CAPEX_LAST, what: "a reach truck for the cold store" },
          ]
        : year === 2025
          ? [{ date: "2025-09-15", account: "1540", amount: 8800, what: "office furniture" }]
          : [{ date: "2024-05-20", account: "1520", amount: 31000, what: "a delivery van" }],
    software: year === 2026 ? [{ date: "2026-04-14", amount: 22000, what: "an online ordering platform upgrade" }] : [],
    newLeases: year === 2026 ? [{ start: "2026-03-01", cost: 186000, months: 48, payment: 4320, cost_: "1620", dep: "1630", what: "four refrigerated vans (4 years)" }] : [],
    newLoans: [],
    provision: year === 2026 ? 28000 : year === 2025 ? 24000 : 21000,
    dividend: { date: `${year}-06-12`, amount: year === 2026 ? 60000 : year === 2025 ? 50000 : 45000 },
    deferredTax: year === 2026 ? 7400 : 5200,
  };
}
const CAPEX_LAST = 14800;

function northwindClosing2023(co: Company): Tb {
  const lp = leasePosition(co.leases, co.leaseRate, "2023-12");
  const loan = 240000 - 4 * 12000;
  const tb: Tb = {
    "1000": 118000,
    "1008": 40000,
    "1010": 400,
    "1100": 268000,
    "1150": -9800,
    "1200": 182000,
    "1300": 9600,
    "1310": 6500,
    "1500": 188000,
    "1510": -61000,
    "1520": 96000,
    "1530": -30000,
    "1540": 22000,
    "1550": -9000,
    "1600": 420000,
    "1610": -lp.dep["1610"],
    "1730": 30000,
    "1740": -12000,
    "2000": -168000,
    "2100": -24500,
    "2200": -11600,
    "2300": -48000,
    "2350": -(loan - 48000),
    "2400": -lp.current,
    "2450": -lp.nonCurrent,
    "2500": -36000,
    "2600": -18000,
    "2700": -19000,
    "3000": -100000,
  };
  tb["3100"] = -sum(Object.values(tb));
  return tb;
}

async function buildNorthwind(options: FixtureOptions): Promise<Fixture> {
  const unit = options.presentationUnit ?? 1;
  const co = NORTHWIND_COMPANY();
  const { c } = co;
  const rand = rng(20260101);

  const invoices: Invoice[] = [];
  let n = 7200;
  for (let m = 1; m <= 12; m++) {
    for (const cu of NORTHWIND_CUSTOMERS) {
      const date = `2026-${mm(m)}-${mm(2 + Math.floor(rand() * 20))}`;
      const amount = Math.round((cu.size * (0.85 + rand() * 0.3) * (m === 12 ? 1.25 : 1)) / 10) * 10;
      invoices.push({ no: `NW-${++n}`, customer: cu.name, date, amount, account: cu.account, pay: addDays(date, cu.days + Math.floor(rand() * 6)), credited: 0, received: 0 });
    }
  }
  // Greenleaf Bistro Group went into administration in November: two invoices never paid.
  invoices.push({ no: "NW-7350", customer: "Greenleaf Bistro Group", date: "2026-10-09", amount: 7420, account: "4000", credited: 0, received: 0 });
  invoices.push({ no: "NW-7351", customer: "Greenleaf Bistro Group", date: "2026-10-27", amount: 6180, account: "4000", credited: 0, received: 0 });
  // Plant: credit balance. Ashby Wedding Venues, a one-off customer, overpaid its October invoice.
  const OVERPAY = 3260;
  invoices.push({ no: "NW-7360", customer: "Ashby Wedding Venues", date: "2026-10-12", amount: 8740, account: "4000", pay: "2026-11-16", overpay: OVERPAY, credited: 0, received: 0 });
  // Plant: cut-off. Dales Hotel Group's New Year's Eve banquet order, delivered on 2 January 2027 but invoiced on 30 December.
  const CUTOFF = 18960;
  invoices.push({ no: "NW-7399", customer: "Dales Hotel Group", date: "2026-12-30", amount: CUTOFF, account: "4000", credited: 0, received: 0 });
  const creditNotes = [
    { no: "NCN-0211", invoice: invoices.find((i) => i.customer === "Millbrook Care Homes" && i.date.slice(0, 7) === "2026-04")!.no, amount: 1180 },
    { no: "NCN-0212", invoice: invoices.find((i) => i.customer === "Riverside Pub Company" && i.date.slice(0, 7) === "2026-09")!.no, amount: 940 },
  ];
  const cashSales = around(rand, 38000, 0.1).map((x, i) => (i === 11 ? Math.round(x * 1.3 / 10) * 10 : x));

  // Last year's open invoices: December 2025 (and November for slow payers).
  const opening: Invoice[] = [];
  let o = 7050;
  for (const cu of NORTHWIND_CUSTOMERS) {
    opening.push({ no: `NW-${++o}`, customer: cu.name, date: `2025-12-${mm(3 + Math.floor(rand() * 18))}`, amount: Math.round((cu.size * 1.1) / 1.12 / 10) * 10, account: cu.account, credited: 0, received: 0, opening: true });
    if (cu.days >= 44) opening.push({ no: `NW-${++o}`, customer: cu.name, date: `2025-11-${mm(14 + Math.floor(rand() * 10))}`, amount: Math.round(cu.size / 1.12 / 2 / 10) * 10, account: cu.account, credited: 0, received: 0, opening: true });
  }
  opening.push({ no: "NW-6988", customer: "Bramley Deli", date: "2025-07-08", amount: 2350, account: "4000", credited: 0, received: 0, opening: true, writeOff: "2026-03-31" });
  opening.forEach((inv) => {
    if (!inv.writeOff) inv.pay = laterOf(addDays(inv.date, 35 + Math.floor(rand() * 8)), addDays("2026-01-05", Math.floor(rand() * 9)));
  });
  const PY_AR = sum(opening.map((i) => i.amount));
  const PY_ALLOWANCE = 5900;

  const monthCredit = Array.from({ length: 12 }, (_, i) =>
    round2(sum(invoices.filter((x) => Number(x.date.slice(5, 7)) === i + 1).map((x) => x.amount)) - sum(creditNotes.filter((cn) => Number(invoices.find((x) => x.no === cn.invoice)!.date.slice(5, 7)) === i + 1).map((cn) => cn.amount))),
  );
  const credit2026 = sum(monthCredit);

  // FY2024 and FY2025, summarised by month.
  const start = northwindClosing2023(co);
  const fy2024 = new Ledger(c, 2024, start);
  const r24 = rng(2024);
  const credit2024 = Math.round(credit2026 / 1.2 / 10) * 10;
  const m24 = scaleTo(around(r24, credit2024 / 12, 0.08), credit2024);
  const cash24 = around(r24, 32000, 0.1);
  summarySales(fy2024, m24, [{ account: "4000", share: 1 }], { gross: 292000, allowance: 7200, writeOff: 3100 }, { account: "4010", monthly: cash24 });
  // Margins: 29% gross margin in 2024 and 2025, 26% in 2026 (food cost inflation not passed on).
  operations(fy2024, co, northwindOps(2024, m24.map((x, i) => Math.round((x + cash24[i]) * 0.71))));

  const fy2025 = new Ledger(c, 2025, c.close(fy2024.tb));
  const r25 = rng(2025);
  const credit2025 = Math.round(credit2026 / 1.11 / 10) * 10;
  const m25 = scaleTo(around(r25, credit2025 / 12, 0.06), credit2025);
  const cash25 = around(r25, 35000, 0.08);
  summarySales(fy2025, m25, [{ account: "4000", share: 1 }], { gross: PY_AR, allowance: PY_ALLOWANCE, writeOff: 2800 }, { account: "4010", monthly: cash25 });
  operations(fy2025, co, northwindOps(2025, m25.map((x, i) => Math.round((x + cash25[i]) * 0.71))));

  const openingTb = c.close(fy2025.tb);
  if (openingTb["1100"] !== PY_AR || openingTb["1150"] !== -PY_ALLOWANCE) throw new Error("Northwind: FY2025 closing receivables do not match the opening invoices.");
  const b = new Ledger(c, 2026, openingTb);
  const all = [...opening, ...invoices];
  postSales(b, all, creditNotes);
  for (let m = 1; m <= 12; m++) b.je(`2026-${mm(m)}-20`, `Cash and carry sales ${mm(m)}/2026`, [{ account: "1000", amount: cashSales[m - 1] }, { account: "4010", amount: -cashSales[m - 1] }]);

  // Year-end aged listing (30-day terms) and provision matrix.
  const open = openItems(all, 30);
  const greenleaf = open.filter((r) => r.customer === "Greenleaf Bistro Group");
  const GREENLEAF = sum(greenleaf.map((r) => r.outstanding));
  // Plant: one invoice labelled a bucket too young in the printed listing (the matrix ages correctly).
  const listing = open.map((r) => ({ ...r, bucket: BUCKETS[bucketOf(r.due)] }));
  const misaged = listing.find((r) => bucketOf(r.due) === 1 && r.customer !== "Greenleaf Bistro Group" && r.outstanding > 0)!;
  misaged.bucket = BUCKETS[0];
  const matrixRows = open.filter((r) => r.customer !== "Greenleaf Bistro Group" && r.outstanding > 0);
  const gross = BUCKETS.map((_, i) => sum(matrixRows.filter((r) => bucketOf(r.due) === i).map((r) => r.outstanding)));
  const NW_RATES = [0.005, 0.015, 0.04, 0.1, 0.35];
  const matrix = BUCKETS.map((bk, i) => ({ Bucket: bk, Gross: gross[i], Rate: NW_RATES[i], Allowance: round2(gross[i] * NW_RATES[i]) }));
  const allowanceRequired = round2(sum(matrix.map((m) => m.Allowance)) + GREENLEAF);
  b.je(YE, "Year-end bad debt provision (provision matrix)", [{ account: "6100", amount: round2(allowanceRequired - (PY_ALLOWANCE - 2350)) }, { account: "1150", amount: -round2(allowanceRequired - (PY_ALLOWANCE - 2350)) }], {}, { tag: "charge" });

  const cogs2026 = monthCredit.map((x, i) => Math.round((x + cashSales[i]) * 0.74));
  operations(b, co, northwindOps(2026, cogs2026));
  const lines = journalLines(b, "NJ");

  // ---- Statements ----
  const client = NORTHWIND;
  const pyLines = lineFigures(fy2025);
  const audited = present(pyLines, unit);
  const priorYearStatements = await statementsDocx(
    "prior-year-statements.docx",
    `${client}: audited financial statements 2025`,
    ["2025", "2024"],
    audited,
    present(lineFigures(fy2024), unit),
    "All amounts in pounds.",
  );
  const presented = present(lineFigures(b), unit);
  const comparative = present(pyLines, unit);
  const key: AnswerKey = { variant: "first-year", client, outcome: "statements-examined", differences: [], judgementFlags: [], statementDifferences: [], deferredLines: [], notes: [] };

  // Plants on the client's statements (amounts in the presentation unit; the key in currency units).
  const u = (n: number) => Math.round(n / unit);
  const GP_ERROR = u(10000);
  presented[PL]["Gross profit"] += GP_ERROR;
  const RECLASS = u(14600);
  comparative[PL]["Distribution costs"] += RECLASS;
  comparative[PL]["Administrative expenses"] -= RECLASS;
  const PROVISION = presented[SOFP]["Provisions"];
  presented[SOFP]["Trade and other payables"] += PROVISION;
  presented[SOFP]["Provisions"] = 0;
  const CAPEX = u(CAPEX_LAST);
  const scf = presented[SCF];
  scf["Acquisition of property, plant and equipment"] += CAPEX;
  for (const k of ["Net cash used in investing activities", "Net increase (decrease) in cash and cash equivalents", "Cash and cash equivalents at 31 December"]) scf[k] += CAPEX;
  key.statementDifferences.push(
    { kind: "statement-casting", statement: PL, lineItem: "Gross profit", difference: GP_ERROR * unit, why: "Gross profit typed 10,000 too high: it does not add up from revenue and cost of sales (operating profit is right)" },
    { kind: "statement-comparative", statement: PL, lineItem: "Distribution costs", difference: RECLASS * unit, why: "The 2025 comparative is last year's draft: the audit moved 14,600 of drivers' agency costs from administrative expenses to distribution costs" },
    { kind: "statement-comparative", statement: PL, lineItem: "Administrative expenses", difference: -RECLASS * unit, why: "The other side of the audit reclassification missing from the comparatives" },
    { kind: "statement-amount", statement: SOFP, lineItem: "Trade and other payables", difference: PROVISION * unit, why: "The dilapidations provision is presented within trade and other payables" },
    { kind: "statement-amount", statement: SOFP, lineItem: "Provisions", difference: -PROVISION * unit, why: "Provisions presented as nil: the provision sits under the wrong caption" },
    { kind: "statement-amount", statement: SCF, lineItem: "Acquisition of property, plant and equipment", difference: CAPEX * unit, why: "The reach truck bought for cash on 30 December (14,800) is left out of investing cash flows" },
    { kind: "statement-cross-statement", statement: SCF, lineItem: "Cash and cash equivalents at 31 December", difference: CAPEX * unit, why: "So closing cash on the statement of cash flows is 14,800 above cash on the statement of financial position" },
  );
  options.editClientStatements?.({ current: presented, comparative });
  const clientStatements = await statementsDocx("client-statements.docx", `${client}: financial statements 2026 (client-prepared)`, ["2026", "2025"], presented, comparative, "All amounts in pounds.", options.equityLayout);

  const files = revenueFiles({ c, lines, openingGross: PY_AR, openingAllowance: PY_ALLOWANCE, listing, matrix, assessed: [{ customer: "Greenleaf Bistro Group", gross: GREENLEAF, allowance: GREENLEAF }] });
  const cutoffEntry = lines.find((l) => l.description.startsWith("Invoice NW-7399"))!.entry;
  key.judgementFlags.push(
    { kind: "journal-entry-test", lineItem: "Revenue", movement: null, difference: CUTOFF, why: `Cut-off: ${cutoffEntry} NW-7399 dated 30 December 2026 for a banquet delivered on 2 January 2027` },
    { kind: "credit-balances", lineItem: "Trade receivables", movement: null, difference: -OVERPAY, why: "Ashby Wedding Venues overpaid its October invoice by 3,260" },
    { kind: "ageing-accuracy", lineItem: "Trade receivables", movement: null, difference: misaged.outstanding, why: `${misaged.invoice} labelled "${BUCKETS[0]}" in the listing but is ${BUCKETS[1]} past due` },
  );
  key.notes.push(
    "First year on the platform: opening balances and comparatives come from the uploaded prior-year audited TB and statements.",
    "The books reconcile exactly, so the stop rule passes and the client-prepared statements are examined; only presentation errors differ.",
  );

  const prior: PriorYear = {
    yearEnd: PY_YE,
    balances: Object.fromEntries(Object.entries(openingTb).filter(([, v]) => v !== 0)),
    trialBalance: Object.fromEntries(listed(c, fy2025.tb).map((a) => [a, fy2025.tb[a] ?? 0])),
    statements: scaled(audited, unit),
  };
  const settings: EngagementSettings = {
    periodStart: "2026-01-01",
    yearEnd: YE,
    presentationUnit: unit,
    performanceMateriality: 30000,
    clearlyTrivial: 1500,
    fluctuationPercent: 10,
    fluctuationAmount: 20000,
  };
  return {
    variant: "first-year",
    client,
    settings,
    files: { currentTb: book("current-tb.xlsx", [["Trial balance", tbSheet(c, b.tb)]]), journals: [book("journals-2026.xlsx", [["Journal lines", journalRows(c, lines)]])], clientStatements, ...files },
    priorFiles: { priorYearTb: book("prior-year-tb.xlsx", [["Trial balance", tbSheet(c, fy2025.tb)]]), priorYearStatements },
    prior,
    firstYear: true,
    columnMaps: {},
    accountMap: accountMapOf(c),
    classifications: {},
    answerKey: key,
  };
}

export function buildDemoCase(variant: "group" | "first-year", options: FixtureOptions = {}): Promise<Fixture> {
  return variant === "group" ? buildMeridian(options) : buildNorthwind(options);
}
