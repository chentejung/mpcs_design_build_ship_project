// The change analysis: the initial analytical review of every statement line against last year's
// audited figure, worked out by code (ADR 0001). For each line it finds what drove the change (the
// accounts, the revenue cycle's rollforward movements, the largest and unusual journal entries, the
// months, the ratios), writes a one-sentence summary and the procedures the auditor should look
// deeper with. Every amount and every sentence comes from this code; agents may narrate it, never
// recompute it. It is never a difference and never stops a run.
import { balanceOf, type AccountSets } from "./accounts";
import { IMPAIRMENT, INCOME_TAX, lineByName, PL, REVENUE, REVENUE_CYCLE, SOFP, STATEMENT_LINES, TRADE_RECEIVABLES, type RebuildContext, type StatementLine } from "./catalogue";
import type { JournalLine } from "./ledger";
import { round2, sum } from "./money";
import type { ChangeAnalysis, ChangeDriver, EngagementSettings, Fluctuation, KeyRatio, PriorYear, Rollforward, SourceRef } from "./types";

export type AnalysisInput = {
  settings: EngagementSettings;
  prior: PriorYear;
  /** This year's TB balances by account, debit positive. */
  tb: Record<string, number>;
  journals: JournalLine[];
  sets: AccountSets;
  /** Account → name on the trial balance. */
  names: Map<string, string>;
  ctx: RebuildContext;
  /** The run's fluctuations: the analysis uses the same figures and thresholds. */
  fluctuations: Fluctuation[];
  rollforwards: Rollforward[];
};

export type Analysis = { changeAnalysis: ChangeAnalysis[]; ratios: KeyRatio[]; monthly: Record<string, number[]> };

/** The change analysis, the key ratios and this year's postings by line and month (for closingBalances). */
export function analyse(input: AnalysisInput): Analysis {
  const ratios = keyRatios(input);
  return { changeAnalysis: analyseChanges(input, ratios), ratios, monthly: monthlyPostings(input.journals, input.sets) };
}

// ---------------------------------------------------------------------------
// Formatting (code-written sentences)
// ---------------------------------------------------------------------------
const NUMBER = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
/** An amount without sign, e.g. "18,000" or "36,580.95". */
const amt = (n: number) => NUMBER.format(Math.abs(round2(n)));
/** An amount with its sign in accounting style, e.g. "(1,250)". */
const signed = (n: number) => (round2(n) < 0 ? `(${amt(n)})` : amt(n));
const pct = (n: number) => `${Math.abs(n).toFixed(1)}%`;
const one = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const LONG_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const longDate = (iso: string) => LONG_DATE.format(new Date(`${iso}T00:00:00Z`));
const addDays = (iso: string, d: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * How a figure moved, in words. Figures that are negative both years (expenses, the loss allowance)
 * are described by their size, so a larger expense is "up".
 */
function movement(priorYear: number, currentYear: number): { up: boolean | null; text: string } {
  const p = round2(priorYear);
  const c = round2(currentYear);
  if (p === c) return { up: null, text: p === 0 ? "nil both years" : `unchanged at ${amt(c)}` };
  if (p === 0) return { up: true, text: `new this year at ${amt(c)} (nil last year)` };
  if (c === 0) return { up: false, text: `nil this year, from ${amt(p)} last year` };
  if (Math.sign(p) !== Math.sign(c)) return { up: null, text: `changed from ${signed(p)} to ${signed(c)}` };
  const delta = Math.abs(c) - Math.abs(p);
  const up = delta > 0;
  return { up, text: `${up ? "up" : "down"} ${amt(delta)} (${pct((delta / Math.abs(p)) * 100)}) from ${amt(p)} to ${amt(c)}` };
}

/** "Up 18,000 (12.0%) on last year" and friends. */
function headline(priorYear: number, currentYear: number): string {
  const p = round2(priorYear);
  const c = round2(currentYear);
  if (p === c) return p === 0 ? "Nil both years" : `Unchanged at ${amt(c)} on last year`;
  if (p === 0) return `New this year at ${amt(c)} (nil last year)`;
  if (c === 0) return `Nil this year, from ${amt(p)} last year`;
  if (Math.sign(p) !== Math.sign(c)) return `Changed from ${signed(p)} last year to ${signed(c)}`;
  const delta = Math.abs(c) - Math.abs(p);
  return `${delta > 0 ? "Up" : "Down"} ${amt(delta)} (${pct((delta / Math.abs(p)) * 100)}) on last year`;
}

/** "rose by 5,000" / "fell by 5,000" for a driver, in the direction of its size. */
const moved = (priorYear: number, currentYear: number) => {
  const m = movement(priorYear, currentYear);
  if (m.up === null) return m.text;
  return `${m.up ? "rose" : "fell"} by ${amt(Math.abs(currentYear) - Math.abs(priorYear))}`;
};

// ---------------------------------------------------------------------------
// Postings by line and month
// ---------------------------------------------------------------------------

/** Net postings by statement line and calendar month (12 numbers, January first, debit positive). */
export function monthlyPostings(journals: JournalLine[], sets: AccountSets): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const l of journals) {
    const line = sets.lineOf(l.account);
    const m = Number(l.date.slice(5, 7)) - 1;
    if (!line || !(m >= 0 && m < 12)) continue;
    (out[line] ??= Array.from({ length: 12 }, () => 0))[m] += l.amount;
  }
  for (const k of Object.keys(out)) out[k] = out[k].map(round2);
  return out;
}

/** Last year's monthly postings by the line's current name (keys may be earlier names). */
function priorMonthly(prior: PriorYear): Map<string, number[]> | null {
  if (!prior.monthly) return null;
  const out = new Map<string, number[]>();
  for (const [name, months] of Object.entries(prior.monthly)) {
    const line = lineByName(name)?.name ?? name;
    const acc = out.get(line) ?? Array.from({ length: 12 }, () => 0);
    out.set(line, acc.map((v, i) => round2(v + (months[i] ?? 0))));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Key ratios
// ---------------------------------------------------------------------------
type Year = "priorYear" | "currentYear";
type RatioDef = {
  key: string;
  name: string;
  formula: string;
  unit: KeyRatio["unit"];
  cycle: string;
  /** Statement lines the ratio informs: the change analysis of each carries it as a driver. */
  lines: string[];
  value: (y: Year) => number | null;
  up: string;
  down: string;
};

/** A ratio and the lines it informs, kept for the change analysis's ratio drivers. */
type RatioWithLines = KeyRatio & { lines: string[]; notable: boolean };

function figures(input: AnalysisInput) {
  const byLine = new Map(input.fluctuations.map((f) => [f.lineItem, f]));
  const fig = (l: StatementLine, y: Year) => byLine.get(l.name)?.[y] ?? 0;
  /** Lines presented under a caption (the line itself, or its note lines). */
  const underCaption = (caption: string) => STATEMENT_LINES.filter((l) => l.name === caption || l.caption === caption);
  const total = (lines: StatementLine[], y: Year) => (lines.length ? round2(lines.reduce((s, l) => s + fig(l, y), 0)) : null);
  return { fig, underCaption, total };
}

const ratio = (num: number | null, den: number | null, scale: number) => (num == null || den == null || den === 0 ? null : Math.round(((num / den) * scale) * 10) / 10);

function ratioDefs(input: AnalysisInput): RatioDef[] {
  const { underCaption, total } = figures(input);
  const { sets, tb, prior } = input;
  const pl = STATEMENT_LINES.filter((l) => l.statement === PL);
  const revenue = underCaption(REVENUE);
  const cos = underCaption("Cost of sales");
  const operating = pl.filter((l) => l.flow === "operating");
  const financeCosts = pl.filter((l) => l.flow === "interest-paid");
  const tax = pl.filter((l) => l.flow === "tax");
  const beforeTax = pl.filter((l) => l.flow !== "tax");
  const payables = underCaption("Trade and other payables");
  const inventories = underCaption("Inventories");
  const currentAssets = STATEMENT_LINES.filter((l) => l.statement === SOFP && l.section === "Current assets");
  const currentLiabilities = STATEMENT_LINES.filter((l) => l.statement === SOFP && l.section === "Current liabilities");
  const borrowings = STATEMENT_LINES.filter((l) => l.flow === "borrowings");
  const equity = STATEMENT_LINES.filter((l) => l.equity);
  const balances = (y: Year) => (y === "currentYear" ? tb : prior.trialBalance);
  const gross = (y: Year) => (sets.gross.size ? balanceOf(balances(y), sets.gross) : null);
  const allowance = (y: Year) => (sets.allowance.size ? -balanceOf(balances(y), sets.allowance) : null);
  const neg = (n: number | null) => (n == null ? null : -n);
  const cycleOf = (name: string, fallback: string) => lineByName(name)?.cycle ?? fallback;

  const defs: (RatioDef | null)[] = [
    revenue.length && cos.length
      ? {
          key: "ratio|gross-margin",
          name: "Gross margin",
          formula: "(Revenue − cost of sales) ÷ revenue",
          unit: "percent",
          cycle: REVENUE_CYCLE,
          lines: [...revenue, ...cos].map((l) => l.name),
          // Without a cost of sales the margin says nothing.
          value: (y) => (total(cos, y) ? ratio(round2((total(revenue, y) ?? 0) + (total(cos, y) ?? 0)), total(revenue, y), 100) : null),
          up: "check that cost of sales is complete (purchases cut-off and the inventory count) and that revenue is not overstated",
          down: "ask about pricing, discounts and product mix, and check cost of sales cut-off and any inventory write-downs",
        }
      : null,
    revenue.length && operating.length
      ? {
          key: "ratio|operating-margin",
          name: "Operating margin",
          formula: "Operating profit ÷ revenue",
          unit: "percent",
          cycle: cycleOf("Administrative expenses", "Overheads cycle"),
          lines: operating.filter((l) => !revenue.includes(l) && !cos.includes(l)).map((l) => l.name),
          value: (y) => ratio(total(operating, y), total(revenue, y), 100),
          up: "overheads grew more slowly than revenue; check that accruals and other payables are complete",
          down: "overheads grew faster than revenue; find out which costs rose and why",
        }
      : null,
    revenue.length && sets.gross.size
      ? {
          key: "ratio|receivable-days",
          name: "Receivable days",
          formula: "Trade receivables (gross) ÷ revenue × 365",
          unit: "days",
          cycle: REVENUE_CYCLE,
          lines: [REVENUE, TRADE_RECEIVABLES],
          value: (y) => ratio(gross(y), total(revenue, y), 365),
          up: "customers are paying more slowly or some balances may not be recoverable; review the ageing, receipts after the year-end and the loss allowance",
          down: "customers are paying faster; check that receipts are not overstated and that sales cut-off is right",
        }
      : null,
    sets.gross.size && sets.allowance.size
      ? {
          key: "ratio|allowance-coverage",
          name: "Loss allowance coverage",
          formula: "Loss allowance ÷ trade receivables (gross)",
          unit: "percent",
          cycle: REVENUE_CYCLE,
          lines: [TRADE_RECEIVABLES, IMPAIRMENT],
          value: (y) => ratio(allowance(y), gross(y), 100),
          up: "find out which balances drove the increase (individually assessed customers) and that the provision matrix rates are supported",
          down: "check that the allowance is still sufficient for the ageing and any customers in difficulty",
        }
      : null,
    payables.length && cos.length
      ? {
          key: "ratio|payable-days",
          name: "Payable days",
          formula: "Trade and other payables ÷ cost of sales × 365",
          unit: "days",
          cycle: cycleOf("Trade and other payables", "Purchases and payables cycle"),
          lines: [...payables, ...cos].map((l) => l.name),
          value: (y) => ratio(total(payables, y), neg(total(cos, y)), 365),
          up: "suppliers are being paid more slowly, or payables include accruals or holding balances; check for liquidity pressure and that every balance is supported",
          down: "suppliers are being paid faster, or payables may be incomplete; search for unrecorded liabilities after the year-end",
        }
      : null,
    inventories.length && cos.length
      ? {
          key: "ratio|inventory-days",
          name: "Inventory days",
          formula: "Inventories ÷ cost of sales × 365",
          unit: "days",
          cycle: cycleOf("Inventories", "Purchases and payables cycle"),
          lines: [...inventories, ...cos].map((l) => l.name),
          value: (y) => ratio(total(inventories, y), neg(total(cos, y)), 365),
          up: "inventory is turning more slowly; consider slow-moving or obsolete items and net realisable value",
          down: "inventory is turning faster; check inventory cut-off and that the count is complete",
        }
      : null,
    currentAssets.length && currentLiabilities.length
      ? {
          key: "ratio|current-ratio",
          name: "Current ratio",
          formula: "Current assets ÷ current liabilities",
          unit: "times",
          cycle: cycleOf("Cash and cash equivalents", "Treasury and financing cycle"),
          lines: [],
          value: (y) => ratio(total(currentAssets, y), total(currentLiabilities, y), 1),
          up: "liquidity improved",
          down: "liquidity weakened; consider going concern indicators if it approaches 1",
        }
      : null,
    borrowings.length && equity.length
      ? {
          key: "ratio|gearing",
          name: "Gearing",
          formula: "Loans and borrowings ÷ total equity",
          unit: "percent",
          cycle: borrowings[0].cycle,
          lines: borrowings.map((l) => l.name),
          value: (y) => ratio(total(borrowings, y), total(equity, y), 100),
          up: "borrowings grew faster than equity; agree new loans to their agreements and check covenants and the split between current and non-current",
          down: "borrowings fell relative to equity; agree the repayments to the bank statements",
        }
      : null,
    operating.length && financeCosts.length
      ? {
          key: "ratio|interest-cover",
          name: "Interest cover",
          formula: "Operating profit ÷ finance costs",
          unit: "times",
          cycle: financeCosts[0].cycle,
          lines: financeCosts.map((l) => l.name),
          value: (y) => ratio(total(operating, y), neg(total(financeCosts, y)), 1),
          up: "profits cover interest more comfortably",
          down: "profits cover interest less comfortably; check covenant headroom",
        }
      : null,
    tax.length
      ? {
          key: "ratio|effective-tax-rate",
          name: "Effective tax rate",
          formula: "Income tax expense ÷ profit before tax",
          unit: "percent",
          cycle: cycleOf(INCOME_TAX, "Tax cycle"),
          lines: tax.map((l) => l.name),
          value: (y) => ratio(neg(total(tax, y)), total(beforeTax, y), 100),
          up: "reconcile it to the statutory rate and explain the reconciling items (deferred tax, non-deductible expenses)",
          down: "reconcile it to the statutory rate and explain the reconciling items (deferred tax, reliefs, prior-year adjustments)",
        }
      : null,
  ];
  return defs.filter((d): d is RatioDef => d != null);
}

const unitText = (unit: KeyRatio["unit"], v: number) => (unit === "percent" ? `${one(v)}%` : unit === "days" ? `${one(v)} days` : `${one(v)} times`);

/** A movement in a ratio worth a procedure: a tenth of last year's value and a minimum size by unit. */
function isNotable(r: Pick<KeyRatio, "unit" | "priorYear" | "currentYear">, settings: EngagementSettings) {
  if (r.priorYear == null || r.currentYear == null) return false;
  const delta = Math.abs(r.currentYear - r.priorYear);
  const floor = r.unit === "days" ? 5 : r.unit === "percent" ? 1 : 0.2;
  return delta >= floor && (r.priorYear === 0 || delta / Math.abs(r.priorYear) >= settings.fluctuationPercent / 100);
}

function ratiosWithLines(input: AnalysisInput): RatioWithLines[] {
  return ratioDefs(input).flatMap((d): RatioWithLines[] => {
    const priorYear = d.value("priorYear");
    const currentYear = d.value("currentYear");
    if (priorYear == null && currentYear == null) return [];
    const r = { key: d.key, name: d.name, formula: d.formula, unit: d.unit, priorYear, currentYear, cycle: d.cycle };
    const notable = isNotable(r, input.settings);
    let comment: string;
    if (priorYear == null) comment = `${unitText(d.unit, currentYear!)} this year; there is no comparable figure for last year.`;
    else if (currentYear == null) comment = `${unitText(d.unit, priorYear)} last year; it cannot be worked out this year.`;
    else if (!notable) comment = `Broadly unchanged: ${unitText(d.unit, priorYear)} last year, ${unitText(d.unit, currentYear)} this year.`;
    else {
      const up = currentYear > priorYear;
      comment = `${up ? "Up" : "Down"} from ${unitText(d.unit, priorYear)} to ${unitText(d.unit, currentYear)}: ${up ? d.up : d.down}.`;
    }
    return [{ ...r, comment, lines: d.lines, notable }];
  });
}

/** Key ratios this year and last, where the template has their lines. */
export function keyRatios(input: AnalysisInput): KeyRatio[] {
  return ratiosWithLines(input).map((r) => ({ key: r.key, name: r.name, formula: r.formula, unit: r.unit, priorYear: r.priorYear, currentYear: r.currentYear, comment: r.comment, cycle: r.cycle }));
}

// ---------------------------------------------------------------------------
// The change analysis
// ---------------------------------------------------------------------------
const JOURNALS: SourceRef = { slot: "journals" };
const TB: SourceRef = { slot: "currentTb" };
const PRIOR: SourceRef = { slot: "prior" };
/** Entries dated in the last few days of the year are cut-off candidates. */
const LATE_DAYS = 3;
const MAX_ENTRIES = 3;
const MAX_UNUSUAL = 3;
const MAX_MONTHS = 3;
const MAX_LOOK_DEEPER = 4;

type EntryOnLine = { entry: string; date: string; description: string; amount: number; accounts: string[]; lines: JournalLine[] };

const describes = (account: string, names: Map<string, string>) => `${account} ${names.get(account) ?? ""}`.trim();
/** A description without its numbers, dates and references, to tell one-off entries from recurring ones. */
const pattern = (d: string) => d.toLowerCase().replace(/[0-9]+/g, "#").replace(/[#/.\-–]+/g, "#").replace(/\s+/g, " ").trim();

/** Analyses every statement line with a figure this year or last; lines needing explanation first, by size of change. */
export function analyseChanges(input: AnalysisInput, ratios: KeyRatio[] = keyRatios(input)): ChangeAnalysis[] {
  const { settings, prior, tb, journals, sets, names, rollforwards } = input;
  const withLines = ratiosWithLines(input).filter((r) => ratios.some((k) => k.key === r.key));
  const opening = prior.balances;
  const thisYear = monthlyPostings(journals, sets);
  const lastYear = priorMonthly(prior);
  const plLines = STATEMENT_LINES.filter((l) => l.statement === PL);
  const priorProfit = -round2(plLines.reduce((s, l) => s + balanceOf(prior.trialBalance, sets.of(l.name)), 0));
  const currentProfit = -round2(plLines.reduce((s, l) => s + balanceOf(tb, sets.of(l.name)), 0));

  // Entries by line: the net amount each journal entry posts to the line's accounts.
  const entriesByLine = new Map<string, Map<string, EntryOnLine>>();
  const patternCount = new Map<string, Set<string>>();
  for (const l of journals) {
    const p = pattern(l.description);
    if (!patternCount.has(p)) patternCount.set(p, new Set());
    patternCount.get(p)!.add(l.entry);
    const line = sets.lineOf(l.account);
    if (!line) continue;
    if (!entriesByLine.has(line)) entriesByLine.set(line, new Map());
    const m = entriesByLine.get(line)!;
    const e = m.get(l.entry) ?? { entry: l.entry, date: l.date, description: l.description, amount: 0, accounts: [], lines: [] };
    e.amount = round2(e.amount + l.amount);
    if (!e.accounts.includes(l.account)) e.accounts.push(l.account);
    e.lines.push(l);
    m.set(l.entry, e);
  }
  const entryAccounts = new Map<string, string[]>();
  for (const l of journals) entryAccounts.set(l.entry, [...(entryAccounts.get(l.entry) ?? []), l.account]);
  const suspenseEntries = new Set(journals.filter((l) => sets.suspense.has(l.account)).map((l) => l.entry));
  const lateFrom = addDays(settings.yearEnd, -(LATE_DAYS - 1));

  const analyses = input.fluctuations
    .filter((f) => f.priorYear !== 0 || f.currentYear !== 0)
    .map((f): ChangeAnalysis => {
      const line = lineByName(f.lineItem)!;
      const sign = line.presented === "debit" ? 1 : -1;
      const isPl = line.statement === PL;
      const accounts = [...sets.of(line.name)].sort();
      const drivers: ChangeDriver[] = [];
      // Clauses of the summary, in the order they are told: what the journals miss, what moved the
      // balance (the rollforward, else the accounts), the months, the ratios.
      const gapClauses: string[] = [];
      const rfClauses: string[] = [];
      const monthClauses: string[] = [];
      const ratioClauses: string[] = [];
      const look: string[] = [];
      const explain = f.needsExplanation;

      // ---- Accounts: last year's TB against this year's ------------------------------------------
      const accountDrivers: ChangeDriver[] = [];
      for (const a of accounts) {
        const py = round2(sign * (prior.trialBalance[a] ?? 0));
        const cy = round2(sign * (tb[a] ?? 0));
        if (py === 0 && cy === 0) continue;
        const change = round2(cy - py);
        const share = f.change !== 0 ? Math.round((change / f.change) * 100) : null;
        const m = movement(py, cy);
        const detail =
          py === 0
            ? `New account this year: ${amt(cy)}, with no balance last year${share != null && change !== 0 ? `, ${share}% of the line's change` : ""}.`
            : cy === 0
              ? `Nil at the year-end, from ${amt(py)} last year.`
              : `${capital(m.text)}${share != null && change !== 0 && accounts.length > 1 ? `; ${share}% of the line's change` : ""}.`;
        accountDrivers.push({ kind: "account", label: describes(a, names), priorYear: py, currentYear: cy, change, detail, sources: [PRIOR, TB] });
      }
      if (line.includesProfit) {
        const py = priorProfit;
        const cy = currentProfit;
        accountDrivers.push({
          kind: "account",
          label: "Profit for the year",
          priorYear: py,
          currentYear: cy,
          change: round2(cy - py),
          detail: `The year's profit before closing entries: ${movement(py, cy).text}.`,
          sources: [PRIOR, TB],
        });
      }
      const explained = sum(accountDrivers.map((d) => d.change ?? 0));
      const residual = round2(f.change - explained);
      if (residual !== 0) {
        const tbPrior = round2(f.priorYear + residual);
        accountDrivers.push({
          kind: "account",
          label: "Last year's audited figure against its trial balance",
          priorYear: round2(f.priorYear - tbPrior),
          currentYear: 0,
          change: residual,
          detail: `Last year's audited figure (${signed(f.priorYear)}) differs from last year's trial balance of the accounts now mapped here (${signed(tbPrior)}) by ${amt(residual)}: rounding to the presentation unit or a change in account mapping.`,
          sources: [PRIOR],
        });
      }
      accountDrivers.sort((a, b) => Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0));
      drivers.push(...accountDrivers);

      const real = accountDrivers.filter((d) => d.label !== "Profit for the year" && accounts.some((a) => d.label === describes(a, names)));
      const newAccounts = real.filter((d) => d.priorYear === 0 && d.currentYear !== 0);
      const nilAccounts = real.filter((d) => d.currentYear === 0 && d.priorYear !== 0);
      // The accounts that explain the change, unless the rollforward or the year's profit tells it better.
      let accountClause: string | null = null;
      if (line.includesProfit) {
        const others = accounts
          .map((a) => ({ a, posted: round2(sign * sum(journals.filter((l) => l.account === a).map((l) => l.amount))) }))
          .filter((x) => x.posted !== 0);
        accountClause = `the year's profit of ${signed(currentProfit)}${others.map((x) => ` ${x.posted < 0 ? "less" : "plus"} ${amt(x.posted)} posted to ${describes(x.a, names)}`).join(",")}`;
      } else if (accountDrivers.length > 1 && f.change !== 0) {
        const top = accountDrivers.filter((d) => Math.abs(d.change ?? 0) >= Math.abs(f.change) * 0.2).slice(0, 2);
        // Drivers' changes are their contributions to the line's change: one that works against it
        // (accumulated depreciation against additions) is told as offsetting it.
        const told = (d: ChangeDriver) => `${d.label} ${moved(d.priorYear ?? 0, d.currentYear ?? 0)}`;
        const towards = top.filter((d) => Math.sign(d.change ?? 0) === Math.sign(f.change));
        const against = top.filter((d) => Math.sign(d.change ?? 0) !== Math.sign(f.change));
        if (top.length)
          accountClause =
            towards.length && against.length ? `${towards.map(told).join(" and ")}, partly offset by ${against.map(told).join(" and ")}` : top.map(told).join(" and ");
      }
      // Balances with a rollforward, and retained earnings, get their procedures from those instead.
      const hasRollforward = (line.statement === SOFP && rollforwards.some((r) => r.lineItem === line.name)) || line.name === IMPAIRMENT;
      const topAccount = real.length > 1 && !line.includesProfit && !hasRollforward ? real[0] : undefined;
      if (explain && topAccount && f.change !== 0 && Math.abs(topAccount.change ?? 0) >= Math.abs(f.change) * 0.5) {
        const p = topAccount.priorYear ?? 0;
        const c = topAccount.currentYear ?? 0;
        const rise = Math.abs(c) > Math.abs(p);
        look.push(
          `Obtain the client's explanation for the ${rise ? "rise" : "fall"} in ${topAccount.label} from ${amt(p)} to ${amt(c)}${p ? ` (${pct(((Math.abs(c) - Math.abs(p)) / Math.abs(p)) * 100)})` : ""}, most of the line's change, and agree a sample of its largest postings to source documents.`,
        );
      }
      for (const d of newAccounts.filter((d) => Math.abs(d.currentYear ?? 0) > settings.clearlyTrivial)) {
        look.push(`Obtain an explanation for the new account ${d.label} (${amt(d.currentYear ?? 0)}) and vouch its largest postings to source documents.`);
      }
      for (const d of nilAccounts.filter((d) => Math.abs(d.priorYear ?? 0) > settings.clearlyTrivial)) {
        look.push(`Find out why ${d.label} is nil at the year-end (${amt(d.priorYear ?? 0)} last year) and where the balance went.`);
      }

      // ---- The trial balance against the journal export ---------------------------------------
      for (const a of accounts) {
        const tbMove = round2(sign * ((tb[a] ?? 0) - (opening[a] ?? 0)));
        const posted = round2(sign * sum(journals.filter((l) => l.account === a).map((l) => l.amount)));
        const gap = round2(tbMove - posted);
        if (gap === 0) continue;
        drivers.push({
          kind: "entries",
          label: `${describes(a, names)}: not in the journal export`,
          priorYear: null,
          currentYear: gap,
          change: gap,
          detail: `The trial balance moved by ${signed(tbMove)} on ${describes(a, names)} in the year but the journal export posts only ${signed(posted)}: ${amt(gap)} of the movement has no journal entry behind it.`,
          sources: [TB, JOURNALS, PRIOR],
        });
        gapClauses.push(`${amt(gap)} of it is in the trial balance but not in the journal export (${describes(a, names)})`);
        look.unshift(`Obtain the entries behind the ${amt(gap)} on ${describes(a, names)} that is in the trial balance but not in the journal export, find out why the export missed them, and vouch them to source documents.`);
      }

      // ---- Rollforward movements (the revenue cycle) -------------------------------------------
      const rfs =
        line.name === IMPAIRMENT
          ? rollforwards.filter((r) => r.lineItem === TRADE_RECEIVABLES && /allowance/i.test(r.title))
          : rollforwards.filter((r) => r.lineItem === line.name);
      for (const rf of rfs) {
        const opening = rf.rows.find((r) => /^opening/i.test(r.label))?.rebuilt ?? rf.openingAudited;
        const closing = rf.closingRebuilt;
        const value = (label: string) => rf.rows.find((r) => r.label.toLowerCase() === label.toLowerCase())?.rebuilt ?? 0;
        const rows = rf.rows.filter((r) => !/^(opening|closing)/i.test(r.label) && r.rebuilt !== 0);
        if (line.name === IMPAIRMENT) {
          // The expense is the allowance charge less reversals.
          for (const r of rows.filter((r) => /charge|reversal/i.test(r.label))) {
            drivers.push({
              kind: "movement",
              label: `${rf.title}: ${r.label}`,
              priorYear: null,
              currentYear: r.rebuilt,
              change: null,
              detail: `${r.label} of ${amt(r.rebuilt)} on the loss allowance, which moved from ${amt(opening)} to ${amt(closing)} after write-offs used of ${amt(value("Write-offs used"))}.`,
              sources: [JOURNALS, PRIOR],
            });
          }
          continue;
        }
        const credit = value("Credit sales");
        const receipts = value("Cash receipts");
        for (const r of rows) {
          const l = r.label.toLowerCase();
          let detail = `${r.label} of ${amt(r.rebuilt)} in the year, against an opening balance of ${amt(opening)} and a closing balance of ${amt(closing)}.`;
          if (line.name === REVENUE) {
            detail = `${r.label} of ${amt(r.rebuilt)}: ${pct((r.rebuilt / (closing || 1)) * 100)} of the year's revenue of ${amt(closing)}.`;
            if (l === "credit notes" && credit) detail = `Credit notes of ${amt(r.rebuilt)}: ${pct((r.rebuilt / credit) * 100)} of the year's credit sales of ${amt(credit)}.`;
          } else if (l === "credit sales") {
            detail = `Credit sales of ${amt(r.rebuilt)} invoiced in the year, ${one(r.rebuilt / (opening || 1))} times the opening balance of ${amt(opening)}.`;
          } else if (l === "cash receipts") {
            detail = `Cash receipts of ${amt(r.rebuilt)} collected ${pct((r.rebuilt / (opening + credit || 1)) * 100)} of the opening balance and the year's credit sales (${amt(opening + credit)}); the balance moved from ${amt(opening)} to ${amt(closing)}.`;
          } else if (l === "credit notes" && credit) {
            detail = `Credit notes of ${amt(r.rebuilt)}: ${pct((r.rebuilt / credit) * 100)} of the year's credit sales of ${amt(credit)}.`;
          } else if (l === "write-offs") {
            detail = `Write-offs of ${amt(r.rebuilt)} in the year, against an opening balance of ${amt(opening)}.`;
          } else if (l === "impairment charge") {
            detail = `Impairment charge of ${amt(r.rebuilt)}: the loss allowance moved from ${amt(opening)} to ${amt(closing)} after write-offs used of ${amt(value("Write-offs used"))}.`;
          } else if (l === "unclassified") {
            detail = `${amt(r.rebuilt)} of journal lines the auditor deferred sit in the rollforward as unclassified: the movement they represent is not yet known.`;
            look.push(`Classify the ${amt(r.rebuilt)} of deferred ${rf.title.toLowerCase()} journal lines: find out what each entry represents from its source document.`);
          }
          drivers.push({ kind: "movement", label: `${rf.title}: ${r.label}`, priorYear: null, currentYear: r.rebuilt, change: null, detail, sources: [JOURNALS, PRIOR] });
        }
        if (line.name === TRADE_RECEIVABLES && /gross/i.test(rf.title) && credit) {
          const rate = (receipts / (opening + credit)) * 100;
          rfClauses.push(`gross receivables ${moved(opening, closing)} as receipts of ${amt(receipts)} collected ${pct(rate)} of the opening balance and credit sales of ${amt(credit)}`);
        }
        if (line.name === TRADE_RECEIVABLES && /allowance/i.test(rf.title) && round2(closing - opening) !== 0) {
          rfClauses.push(`the loss allowance ${moved(opening, closing)}`);
        }
      }
      if (line.name === IMPAIRMENT) {
        const charge = drivers.find((d) => d.kind === "movement" && /charge/i.test(d.label));
        if (charge) rfClauses.push(`the loss allowance charge was ${amt(charge.currentYear ?? 0)}`);
      }

      // ---- Months (profit or loss lines) -------------------------------------------------------
      if (isPl) {
        const cur = (thisYear[line.name] ?? Array.from({ length: 12 }, () => 0)).map((v) => round2(sign * v));
        const last = lastYear?.get(line.name)?.map((v) => round2(sign * v)) ?? null;
        const monthAmount = settings.fluctuationAmount / 4;
        const monthPercent = (2 * settings.fluctuationPercent) / 100;
        const lastMonth = Number(settings.yearEnd.slice(5, 7)) - 1;
        const months: ChangeDriver[] = [];
        const busy = (xs: number[] | null) => (xs ?? []).filter((v) => v !== 0).length;
        // A line posted in one month only (a year-end entry) says nothing month by month.
        const yearEndOnly = busy(cur) <= 1 && (!last || busy(last) <= 1);
        if (yearEndOnly) {
          // Nothing to compare.
        } else if (last) {
          const deltas = cur.map((c, i) => ({ i, c, p: last[i], d: round2(Math.abs(c) - Math.abs(last[i])) }));
          const spikes = deltas
            .filter((x) => Math.abs(x.d) >= monthAmount && (x.p === 0 || Math.abs(x.d) / Math.abs(x.p) >= monthPercent))
            .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
            .slice(0, MAX_MONTHS);
          const show = explain && !spikes.some((s) => s.i === lastMonth) ? [...spikes, deltas[lastMonth]] : spikes;
          for (const x of show) {
            const spike = spikes.includes(x);
            months.push({
              kind: "month",
              label: MONTHS[x.i],
              priorYear: x.p,
              currentYear: x.c,
              change: round2(x.c - x.p),
              detail: `${MONTHS[x.i]} postings of ${amt(x.c)} against ${amt(x.p)} last ${MONTHS[x.i]}: ${movement(x.p, x.c).text.replace(/ from .*$/, "")}${spike ? "" : ", in line with the rest of the year"}.`,
              sources: [JOURNALS, PRIOR],
            });
          }
          if (spikes.length) {
            // The year-end month first: it is where cut-off errors show.
            const s = spikes.find((x) => x.i === lastMonth && x.d > 0) ?? spikes[0];
            monthClauses.push(`${MONTHS[s.i]} was ${amt(Math.abs(s.d))} ${s.d > 0 ? "above" : "below"} last ${MONTHS[s.i]} (${amt(s.c)} against ${amt(s.p)})`);
          }
          const yearEndSpike = spikes.find((s) => s.i === lastMonth && s.d > 0);
          if (yearEndSpike) {
            // The last postings of the year that add to the line (for revenue, the last invoices).
            const last3 = [...(entriesByLine.get(line.name)?.values() ?? [])]
              .filter((e) => sign * e.amount > 0 && e.date.slice(0, 7) === settings.yearEnd.slice(0, 7))
              .filter((e) => line.name !== REVENUE || (entryAccounts.get(e.entry) ?? []).some((a) => sets.gross.has(a)))
              .sort((a, b) => b.date.localeCompare(a.date) || b.entry.localeCompare(a.entry))
              .slice(0, 3)
              .map((e) => `${e.entry} ${e.description}, ${longDate(e.date)}`);
            const month = MONTHS[lastMonth];
            const rise = `${month} ${line.name === REVENUE ? "revenue" : "postings"} of ${amt(yearEndSpike.c)} ${line.name === REVENUE ? "is" : "are"} ${amt(yearEndSpike.d)} above last ${month} (${amt(yearEndSpike.p)})`;
            look.unshift(
              line.name === REVENUE
                ? `Test cut-off on the ${month} invoices: ${rise}; agree the last invoices of the year${last3.length ? ` (${last3.join("; ")})` : ""} to delivery notes and check for credit notes raised after the year-end.`
                : `Test cut-off on the ${line.name.toLowerCase()} postings in ${month}: ${rise}; agree the latest${last3.length ? ` (${last3.join("; ")})` : ""} to their support and check that they belong to this year.`,
            );
          } else if (spikes.length && explain) {
            const s = spikes[0];
            look.push(`Obtain an explanation for the ${MONTHS[s.i]} ${line.name.toLowerCase()} of ${amt(s.c)} (${amt(s.p)} last ${MONTHS[s.i]}) and vouch the largest postings of that month.`);
          }
        } else {
          const average = round2(sum(cur) / 12);
          const spikes = cur
            .map((c, i) => ({ i, c, d: round2(Math.abs(c) - Math.abs(average)) }))
            .filter((x) => x.d >= monthAmount && x.d >= Math.abs(average) * 0.5)
            .sort((a, b) => b.d - a.d)
            .slice(0, MAX_MONTHS);
          for (const x of spikes) {
            months.push({
              kind: "month",
              label: MONTHS[x.i],
              priorYear: null,
              currentYear: x.c,
              change: null,
              detail: `${MONTHS[x.i]} postings of ${amt(x.c)} were ${pct((x.d / Math.abs(average || 1)) * 100)} above the year's monthly average of ${amt(average)} (no monthly figures for last year).`,
              sources: [JOURNALS],
            });
          }
          if (spikes.length) {
            const s = spikes[0];
            monthClauses.push(`${MONTHS[s.i]} postings of ${amt(s.c)} were well above the monthly average of ${amt(average)}`);
            if (s.i === lastMonth) look.unshift(`Test cut-off on the ${line.name.toLowerCase()} postings in ${MONTHS[lastMonth]} (${amt(s.c)} against a monthly average of ${amt(average)}).`);
          }
        }
        months.sort((a, b) => Math.abs(b.change ?? b.currentYear ?? 0) - Math.abs(a.change ?? a.currentYear ?? 0));
        drivers.push(...months);
      }

      // ---- Journal entries: the largest and the unusual ----------------------------------------
      const entries = [...(entriesByLine.get(line.name)?.values() ?? [])].map((e) => ({ ...e, amount: round2(sign * e.amount) })).filter((e) => e.amount !== 0);
      const reasonsOf = (e: EntryOnLine) => {
        const r: string[] = [];
        if (e.date > settings.yearEnd || e.date < settings.periodStart) r.push("dated outside the year");
        else if (e.date >= lateFrom) r.push("dated in the last days of the year");
        if (suspenseEntries.has(e.entry)) r.push("posted against a suspense account");
        const recurs = patternCount.get(pattern(e.description))?.size ?? 0;
        if (recurs < 3 && Math.abs(e.amount) >= 1000 && Math.abs(e.amount) % 1000 === 0 && Math.abs(e.amount) > settings.clearlyTrivial) r.push("a round amount");
        if (recurs === 1 && Math.abs(e.amount) > settings.clearlyTrivial) r.push("a one-off description");
        return r;
      };
      const bySize = [...entries].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
      const largest = bySize.slice(0, MAX_ENTRIES);
      const unusual = bySize.filter((e) => !largest.includes(e) && reasonsOf(e).length).slice(0, MAX_UNUSUAL);
      const lateEntries = entries.filter((e) => e.date >= lateFrom && e.date <= settings.yearEnd);
      for (const e of [...largest, ...unusual]) {
        const reasons = reasonsOf(e);
        const i = largest.indexOf(e);
        const rank =
          entries.length === 1 ? "the only entry posted to this line" : i >= 0 ? `the ${["", "second ", "third "][i]}largest of the ${entries.length} entries posted to this line` : "an unusual entry";
        drivers.push({
          kind: "entries",
          label: `${e.entry} ${e.description}`,
          priorYear: null,
          currentYear: e.amount,
          change: null,
          detail: `Posted ${longDate(e.date)}: ${signed(e.amount)} to ${e.accounts.map((a) => describes(a, names)).join(", ")}, ${rank}${reasons.length ? `; ${reasons.join(", ")}` : ""}.`,
          sources: e.lines.map((l) => ({ slot: l.slot, file: l.file, sheet: "Journal lines", row: l.row, entry: l.entry })),
        });
      }
      for (const e of entries.filter((e) => suspenseEntries.has(e.entry))) {
        look.unshift(`Find out what ${e.entry} (${e.description}, ${amt(e.amount)}) posted against suspense represents, and clear it to the right account.`);
      }
      // Entry procedures come after the ratio procedures.
      const entryLook: string[] = [];
      const lateTotal = sum(lateEntries.map((e) => e.amount));
      if (lateEntries.length && Math.abs(lateTotal) > settings.clearlyTrivial && (explain || line.cycle === REVENUE_CYCLE)) {
        const days = `${Number(lateFrom.slice(8, 10))}–${Number(settings.yearEnd.slice(8, 10))} ${MONTHS[Number(settings.yearEnd.slice(5, 7)) - 1]} ${settings.yearEnd.slice(0, 4)}`;
        const first = [...lateEntries].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
        const invoices = line.name === REVENUE || lateEntries.every((e) => (entryAccounts.get(e.entry) ?? []).some((a) => sets.revenue.has(a)));
        entryLook.push(
          invoices
            ? `Test cut-off on the invoices dated ${days} (${lateEntries.length}, net ${amt(lateTotal)}): agree them to delivery notes and check for credit notes raised after the year-end.`
            : lateEntries.length === 1
              ? `Review ${first.entry} (${first.description}, ${amt(first.amount)}) dated ${longDate(first.date)}: agree it to its support and check that it belongs to this year.`
              : `Review the ${lateEntries.length} entries dated ${days} posted to ${line.name} (net ${signed(lateTotal)}), starting with ${first.entry} (${first.description}, ${amt(first.amount)}): agree each to its support and check that it belongs to this year.`,
        );
      }
      // The largest entry: for lines moved by a few big transactions (assets bought, loans drawn,
      // shares issued, dividends, leases, tax), whenever it is sizeable; otherwise only when it
      // explains much of a change that needs explaining.
      const big = entries
        .filter((e) => !/reclassif/i.test(e.description))
        .filter((e) => line.flow !== "borrowings" || (e.amount > 0 && (entryAccounts.get(e.entry) ?? []).some((a) => sets.cash.has(a))))
        .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
      const fewBig = ["borrowings", "depreciating", "amortising", "share-capital", "dividends", "leases", "tax"].includes(line.flow);
      if (big && fewBig && Math.abs(big.amount) >= Math.max(settings.clearlyTrivial, settings.fluctuationAmount / 2)) entryLook.push(procedureFor(line, big));
      else if (big && explain && !hasRollforward && f.change !== 0 && Math.abs(big.amount) >= Math.abs(f.change) * 0.5) entryLook.push(procedureFor(line, big));

      // ---- Ratios linked to the line ------------------------------------------------------------
      for (const r of withLines.filter((r) => r.lines.includes(line.name) && r.priorYear != null && r.currentYear != null)) {
        drivers.push({
          kind: "ratio",
          label: r.name,
          priorYear: r.priorYear,
          currentYear: r.currentYear,
          change: Math.round((r.currentYear! - r.priorYear!) * 10) / 10,
          detail: ratioDetail(r, input),
          sources: [PRIOR, TB],
        });
        if (r.notable) {
          ratioClauses.push(`${r.name.toLowerCase()} ${r.currentYear! > r.priorYear! ? "rose" : "fell"} from ${unitText(r.unit, r.priorYear!)} to ${unitText(r.unit, r.currentYear!)}`);
          if (explain || line.cycle === r.cycle) look.push(ratioProcedure(r));
        }
      }

      look.push(...entryLook);
      if (explain && !look.length) {
        const top = accountDrivers[0];
        look.push(
          top && accountDrivers.length > 1
            ? `Obtain the client's explanation for the change of ${amt(f.change)} on ${line.name}, most of it on ${top.label} (${amt(top.change ?? 0)}), and corroborate it to source documents.`
            : `Obtain the client's explanation for the change of ${amt(f.change)} on ${line.name} and corroborate it to source documents.`,
        );
      }

      const clauses = [...gapClauses, ...(rfClauses.length ? rfClauses : accountClause ? [accountClause] : []), ...monthClauses, ...ratioClauses].slice(0, 3);
      const summary = `${headline(f.priorYear, f.currentYear)}${clauses.length ? `: ${clauses.join("; ")}` : ""}.`;
      return {
        key: `change|${line.name}`,
        statement: f.statement,
        lineItem: line.name,
        cycle: line.cycle,
        priorYear: f.priorYear,
        currentYear: f.currentYear,
        change: f.change,
        changePercent: f.changePercent,
        needsExplanation: f.needsExplanation,
        summary,
        drivers,
        lookDeeper: [...new Set(look)].slice(0, MAX_LOOK_DEEPER),
      };
    });

  return analyses.sort((a, b) => Number(b.needsExplanation) - Number(a.needsExplanation) || Math.abs(b.change) - Math.abs(a.change));
}

function ratioDetail(r: RatioWithLines, input: AnalysisInput): string {
  const py = unitText(r.unit, r.priorYear!);
  const cy = unitText(r.unit, r.currentYear!);
  if (r.key === "ratio|receivable-days") {
    const rev = input.fluctuations.find((f) => f.lineItem === REVENUE);
    const gp = balanceOf(input.prior.trialBalance, input.sets.gross);
    const gc = balanceOf(input.tb, input.sets.gross);
    if (rev && gp) {
      return `Revenue ${movement(rev.priorYear, rev.currentYear).text.replace(/ from .*$/, "")} but gross trade receivables ${movement(gp, gc).text.replace(/ from .*$/, "")}: receivable days ${r.currentYear! >= r.priorYear! ? "up" : "down"} from ${one(r.priorYear!)} to ${one(r.currentYear!)}.`;
    }
  }
  return `${r.name} ${r.currentYear! === r.priorYear! ? "unchanged at" : `${r.currentYear! > r.priorYear! ? "up" : "down"} from ${py} to`} ${cy}${r.notable ? "" : ", broadly in line with last year"}.`;
}

function ratioProcedure(r: RatioWithLines): string {
  const move = `${unitText(r.unit, r.priorYear!)} to ${unitText(r.unit, r.currentYear!)}`;
  switch (r.key) {
    case "ratio|receivable-days":
      return `Review the aged listing and receipts after the year-end for the slowest-paying customers: receivable days moved from ${move}.`;
    case "ratio|allowance-coverage":
      return `Challenge the loss allowance: coverage of gross receivables moved from ${move}; agree the individually assessed balances to correspondence and recompute the provision matrix.`;
    case "ratio|gross-margin":
      return `Obtain an explanation for the gross margin moving from ${move} (prices, product mix, purchase costs) and test cost of sales cut-off.`;
    case "ratio|payable-days":
      return `Search for unrecorded liabilities and review supplier statements: payable days moved from ${move}.`;
    case "ratio|inventory-days":
      return `Review slow-moving inventory and net realisable value: inventory days moved from ${move}.`;
    case "ratio|gearing":
      return `Agree the borrowings to the loan agreements and bank confirmations and check covenants: gearing moved from ${move}.`;
    case "ratio|interest-cover":
      return `Recompute interest on the borrowings and check covenant headroom: interest cover moved from ${move}.`;
    case "ratio|effective-tax-rate":
      return `Reconcile the effective tax rate (${move}) to the statutory rate and agree the tax charge to the tax computation.`;
    default:
      return `Obtain an explanation for ${r.name.toLowerCase()} moving from ${move}.`;
  }
}

/** The procedure for the largest entry on a line, by how the line's postings flow. */
function procedureFor(line: StatementLine, e: { entry: string; date: string; description: string; amount: number }): string {
  const what = `${e.entry} (${e.description}, ${amt(e.amount)} on ${longDate(e.date)})`;
  switch (line.flow) {
    case "borrowings":
      return `Agree the largest new borrowing ${what} to the loan agreement and the bank statement, and check its split between current and non-current.`;
    case "depreciating":
    case "amortising":
      return `Vouch the largest addition ${what} to its invoice or agreement, confirm it is capital and not repairs, and recompute its depreciation from the date it came into use.`;
    case "share-capital":
      return `Agree ${what} to the board minutes, the share register and the bank statement.`;
    case "dividends":
      return `Agree ${what} to the board minutes approving the dividend and check it was paid out of distributable reserves.`;
    case "leases":
      return `Agree ${what} to the lease agreement and recompute the lease liability.`;
    case "tax":
      return `Agree ${what} to the tax computation and recompute it.`;
    default:
      return `Vouch the largest entry ${what} to its source document and check it belongs to this year.`;
  }
}
