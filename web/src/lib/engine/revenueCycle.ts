// The revenue cycle's deterministic checks (ported from the former audit-start scripts). Rebuilds the
// trade receivables rollforwards (gross and loss allowance) from last year's audited closing balance
// plus every journal line of the year, compares them with the TB, the aged listing and, when the
// client provided them, its line-item schedules; re-performs the provision matrix when present;
// rebuilds revenue; and runs the cycle's cross-checks.
import { balanceOf, type AccountSets } from "./accounts";
import { IMPAIRMENT, REVENUE, TRADE_RECEIVABLES } from "./catalogue";
import { candidates, multisetMinus, type CandidateContext, type Findings } from "./findings";
import { groupByEntry, withIds, type AssessedRow, type JournalLine, type ListingRow, type MatrixRow, type RollforwardRow } from "./ledger";
import { daysBetween, round2, sameCents, sum } from "./money";
import type {
  AllowanceCategory,
  ClassifiedLine,
  Classifications,
  EngagementSettings,
  GrossCategory,
  LineCategory,
  ProvisionMatrixReperformance,
  Rollforward,
  SourceRef,
  TradeReceivablesComponent,
} from "./types";

export type ScheduleFile = { file: string; lines: JournalLine[]; rollforwards: Record<string, RollforwardRow[] | null> };

export type CycleInput = {
  settings: EngagementSettings;
  /** Opening balances (last year's audited closing after closing entries), by account. */
  opening: Record<string, number>;
  /** Current TB balances, by account. */
  tb: Record<string, number>;
  tbFile: string;
  journals: JournalLine[];
  sets: AccountSets;
  classifications: Classifications;
  listing: { file: string; rows: ListingRow[] };
  arSchedule: ScheduleFile | null;
  revenueSchedule: ScheduleFile | null;
  matrix: { file: string; matrix: MatrixRow[]; assessed: AssessedRow[] } | null;
};

export type CycleOutput = {
  rollforwards: Rollforward[];
  classifications: ClassifiedLine[];
  provisionMatrix: ProvisionMatrixReperformance | null;
  notes: string[];
};

type Movement = { category: LineCategory | "unclassified"; label: string; sign: 1 | -1 | 0 };

// Amounts are oriented so the balance is positive: debit-positive for gross receivables,
// credit-positive for the loss allowance. sign +1 adds, −1 deducts (shown positive), 0 is signed.
const MOVEMENTS: Record<TradeReceivablesComponent, Movement[]> = {
  gross: [
    { category: "credit-sale", label: "Credit sales", sign: 1 },
    { category: "receipt", label: "Cash receipts", sign: -1 },
    { category: "credit-note", label: "Credit notes", sign: -1 },
    { category: "write-off", label: "Write-offs", sign: -1 },
    { category: "fx", label: "Foreign exchange", sign: 0 },
    { category: "reclassification", label: "Reclassifications", sign: 0 },
    { category: "unclassified", label: "Unclassified", sign: 0 },
  ],
  "loss-allowance": [
    { category: "charge", label: "Impairment charge", sign: 1 },
    { category: "reversal", label: "Reversals", sign: -1 },
    { category: "write-off-used", label: "Write-offs used", sign: -1 },
    { category: "fx", label: "Foreign exchange", sign: 0 },
    { category: "unclassified", label: "Unclassified", sign: 0 },
  ],
};

export const ALLOWED_CATEGORIES: Record<TradeReceivablesComponent, (GrossCategory | AllowanceCategory)[]> = {
  gross: ["credit-sale", "receipt", "credit-note", "write-off", "fx", "reclassification"],
  "loss-allowance": ["charge", "reversal", "write-off-used", "fx"],
};

const TITLES: Record<TradeReceivablesComponent, string> = { gross: "Gross trade receivables", "loss-allowance": "Loss allowance" };
const SHEETS: Record<TradeReceivablesComponent, string> = { gross: "Rollforward", "loss-allowance": "Allowance rollforward" };
const orient = (component: TradeReceivablesComponent, amount: number) => (component === "gross" ? amount : -amount);
const shown = (m: { sign: number }, total: number) => (m.sign === -1 ? round2(-total) : total);
const src = (l: JournalLine): SourceRef => ({ slot: l.slot, file: l.file, sheet: "Journal lines", row: l.row, entry: l.entry });

const BUCKETS = ["Not yet due", "1-30 days", "31-60 days", "61-90 days", "Over 90 days"];
const bucketIndex = (label: string | null) => {
  const s = String(label ?? "").toLowerCase();
  if (/not yet|current|undue/.test(s)) return 0;
  if (/\b1\D{1,5}30\b/.test(s)) return 1;
  if (/\b31\D{1,5}60\b/.test(s)) return 2;
  if (/\b61\D{1,5}90\b/.test(s)) return 3;
  if (/over|more than|>|90\s*\+/.test(s)) return 4;
  return -1;
};

export type PlacedLine = JournalLine & {
  id: string;
  component: TradeReceivablesComponent;
  category: LineCategory | "unclassified";
  via?: "allowance" | "direct";
  by: ClassifiedLine["by"];
};

export type UnplacedLine = JournalLine & { id: string; component: TradeReceivablesComponent };

/**
 * Classifies every trade receivables journal line by the other side of its entry; the auditor's
 * confirmed classification wins. Lines no rule places and the auditor has not classified are
 * returned as unplaced; deferred lines sit in "Unclassified".
 */
export function classifyLines(journals: JournalLine[], sets: AccountSets, classifications: Classifications) {
  const byEntry = groupByEntry(journals);
  const { gross, allowance, revenue, tax, cash, impairment, fx } = sets;

  function placeByRule(line: JournalLine, component: TradeReceivablesComponent): { category: LineCategory; via?: "allowance" | "direct" } | null {
    const own = component === "gross" ? gross : allowance;
    const others = (byEntry.get(line.entry) ?? []).filter((l) => !own.has(l.account));
    if (!others.length) return null;
    const all = (...ss: Set<string>[]) => others.every((l) => ss.some((s) => s.has(l.account)));
    if (component === "gross") {
      if (all(revenue, tax) && others.some((l) => revenue.has(l.account))) return { category: line.amount > 0 ? "credit-sale" : "credit-note" };
      if (all(cash)) return { category: "receipt" };
      if (all(allowance) && line.amount < 0) return { category: "write-off", via: "allowance" };
      if (all(impairment) && line.amount < 0) return { category: "write-off", via: "direct" };
      if (all(fx)) return { category: "fx" };
      return null;
    }
    if (all(impairment)) return { category: line.amount < 0 ? "charge" : "reversal" };
    if (all(gross) && line.amount > 0) return { category: "write-off-used" };
    if (all(fx)) return { category: "fx" };
    return null;
  }

  const placed: PlacedLine[] = [];
  const unplaced: UnplacedLine[] = [];
  for (const line of withIds(journals.filter((l) => gross.has(l.account) || allowance.has(l.account)))) {
    const component: TradeReceivablesComponent = gross.has(line.account) ? "gross" : "loss-allowance";
    const rule = placeByRule(line, component);
    const c = classifications[line.id];
    if (rule) {
      placed.push({ ...line, component, category: rule.category, via: rule.via, by: "rule" });
      continue;
    }
    unplaced.push({ ...line, component });
    if (c && c.category !== "deferred" && (ALLOWED_CATEGORIES[component] as string[]).includes(c.category)) {
      placed.push({ ...line, component, category: c.category, by: c.aiSuggested ? "ai-confirmed" : "auditor" });
    } else {
      placed.push({ ...line, component, category: "unclassified", by: "deferred" });
    }
  }
  return { placed, unplaced, byEntry };
}

export function examineRevenueCycle(input: CycleInput, findings: Findings): CycleOutput {
  const { settings, sets, journals, listing } = input;
  const { gross, allowance, revenue, cash, impairment, tax } = sets;
  const { placed, byEntry } = classifyLines(journals, sets, input.classifications);
  const notes: string[] = [];
  const TB_SRC: SourceRef = { slot: "currentTb", file: input.tbFile };
  const JOURNALS_SRC: SourceRef = { slot: "journals" };
  const PRIOR_SRC: SourceRef = { slot: "prior" };

  const unclassifiedOf = (component: TradeReceivablesComponent) =>
    sum(placed.filter((c) => c.component === component && c.category === "unclassified").map((c) => orient(component, c.amount)));

  // -------------------------------------------------------------------------
  // Judgement on classification: lines confirmed from an AI suggestion.
  // -------------------------------------------------------------------------
  for (const c of placed.filter((p) => p.by === "ai-confirmed")) {
    findings.judgement({
      kind: "ai-classified-line",
      lineItem: TRADE_RECEIVABLES,
      movement: TITLES[c.component],
      keySuffix: c.id,
      description: `Journal line ${c.entry} (${c.description}) was classified as ${c.category} from an AI suggestion the auditor confirmed.`,
      expected: 0,
      actual: orient(c.component, c.amount),
      sources: [src(c)],
    });
  }

  // -------------------------------------------------------------------------
  // Invoices posted twice (existence): credit sales in different entries with the same description
  // and the same amount. Each copy after the first is the amount at risk.
  // -------------------------------------------------------------------------
  const sales = new Map<string, PlacedLine[]>();
  for (const c of placed.filter((p) => p.component === "gross" && p.category === "credit-sale")) {
    const k = `${c.description.trim().toLowerCase()}|${c.amount.toFixed(2)}`;
    sales.set(k, [...(sales.get(k) ?? []), c]);
  }
  for (const copies of sales.values()) {
    const entries = [...new Set(copies.map((c) => c.entry))];
    if (entries.length < 2) continue;
    const first = copies[0];
    findings.judgement({
      kind: "duplicate-invoice",
      lineItem: TRADE_RECEIVABLES,
      keySuffix: entries.join(","),
      description: `"${first.description}" for ${first.amount} is posted to trade receivables ${entries.length} times (entries ${entries.join(", ")}): agree it to the invoice register and the customer's statement, and reverse any copy that is not a separate sale.`,
      expected: first.amount,
      actual: sum(copies.map((c) => c.amount)),
      sources: copies.map(src),
    });
  }

  // -------------------------------------------------------------------------
  // Trade receivables rollforwards
  // -------------------------------------------------------------------------
  const rollforwards: Rollforward[] = [];
  const byComponent: Partial<Record<TradeReceivablesComponent, Rollforward>> = {};
  const schedLines = input.arSchedule ? withIds(input.arSchedule.lines) : [];
  for (const component of ["gross", "loss-allowance"] as const) {
    const own = component === "gross" ? gross : allowance;
    const title = TITLES[component];
    const sheet = SHEETS[component];
    const audited = orient(component, balanceOf(input.opening, own));
    const tbClosing = orient(component, balanceOf(input.tb, own));
    const lines = placed.filter((c) => c.component === component);
    if (!own.size) continue;
    const rf = input.arSchedule ? input.arSchedule.rollforwards[sheet] : null;
    const scheduleSrc = (r?: RollforwardRow): SourceRef => ({ slot: "arSchedule", file: input.arSchedule?.file, sheet, row: r?.row });

    if (input.arSchedule && !rf && (audited || tbClosing || lines.length)) {
      findings.difference({
        kind: "schedule-missing",
        lineItem: TRADE_RECEIVABLES,
        movement: title,
        description: `The trade receivables schedule has no "${sheet}" sheet although the ledger has ${title.toLowerCase()} accounts.`,
        expected: tbClosing,
        actual: 0,
        sources: [scheduleSrc()],
      });
    }

    const row = (label: string) => rf?.find((r) => r.label.toLowerCase() === label.toLowerCase());
    const schedOpening = row("Opening balance");
    const schedClosing = row("Closing balance");
    const journalLines = withIds(journals).filter((l) => own.has(l.account)).map((l) => ({ ...l, amount: orient(component, l.amount) }));
    const scheduleLines = schedLines.filter((l) => own.has(l.account)).map((l) => ({ ...l, amount: orient(component, l.amount) }));
    const missingFromSchedule = rf ? multisetMinus(journalLines, scheduleLines) : [];
    const missingFromJournals = rf ? multisetMinus(scheduleLines, journalLines) : [];
    const outsidePeriod = scheduleLines.filter((l) => l.date < settings.periodStart || l.date > settings.yearEnd);
    const openingDifference = rf ? round2((schedOpening?.amount ?? 0) - audited) : 0;
    const ctx: CandidateContext = {
      lines: [...journalLines, ...missingFromJournals],
      missingFromSchedule,
      missingFromJournals,
      outsidePeriod,
      unclassified: unclassifiedOf(component),
      typedClosing: Boolean(schedClosing && !schedClosing.formula),
      openingDifference,
    };

    if (rf) {
      findings.difference({
        kind: "opening-balance",
        lineItem: TRADE_RECEIVABLES,
        movement: title,
        description: `${title} opening balance on the schedule does not agree with last year's audited closing balance.`,
        expected: audited,
        actual: schedOpening?.amount ?? 0,
        sources: [scheduleSrc(schedOpening), PRIOR_SRC],
        candidates: candidates(openingDifference, {}),
      });
    }

    let rebuiltClosing = audited;
    const rows: Rollforward["rows"] = [{ label: "Opening balance", rebuilt: audited, schedule: rf ? (schedOpening?.amount ?? null) : null }];
    for (const m of MOVEMENTS[component]) {
      const ls = lines.filter((c) => c.category === m.category);
      const total = sum(ls.map((c) => orient(component, c.amount)));
      rebuiltClosing = round2(rebuiltClosing + total);
      const r = row(m.label);
      rows.push({ label: m.label, rebuilt: shown(m, total), schedule: r?.amount ?? null });
      if (m.category === "unclassified") {
        findings.judgement({
          kind: "unclassified-lines",
          lineItem: TRADE_RECEIVABLES,
          movement: title,
          description: `${ls.length} ${title.toLowerCase()} journal line(s) are Unclassified: the auditor deferred them, so the rebuilt rollforward carries them as "Unclassified".`,
          expected: 0,
          actual: total,
          sources: ls.map(src),
          restsOnUnclassified: true,
        });
        continue;
      }
      if (!rf) continue;
      const movementLines = ls.map((c) => ({ ...c, amount: orient(component, c.amount) }));
      findings.difference({
        kind: "schedule-movement",
        lineItem: TRADE_RECEIVABLES,
        movement: `${title}: ${m.label}`,
        description: `${m.label} on the ${title.toLowerCase()} rollforward does not agree with the journal lines classified as ${m.label.toLowerCase()}.`,
        expected: shown(m, total),
        actual: r?.amount ?? 0,
        sources: [scheduleSrc(r), ...ls.slice(0, 20).map(src)],
        restsOnUnclassified: unclassifiedOf(component) !== 0,
        candidates: candidates(round2((r?.amount ?? 0) - shown(m, total)), { ...ctx, lines: [...movementLines, ...(ctx.lines ?? [])] }),
      });
    }
    rows.push({ label: "Closing balance", rebuilt: rebuiltClosing, schedule: rf ? (schedClosing?.amount ?? null) : null });

    if (rf) {
      const known = new Set(["opening balance", "closing balance", ...MOVEMENTS[component].map((m) => m.label.toLowerCase())]);
      const unknownRows = rf.filter((r) => !known.has(r.label.toLowerCase()) && r.amount != null);
      for (const r of unknownRows) {
        findings.difference({
          kind: "schedule-unknown-movement",
          lineItem: TRADE_RECEIVABLES,
          movement: `${title}: ${r.label}`,
          keySuffix: r.label,
          description: `The schedule has a movement "${r.label}" that is not in the schedule template; its lines should be classified into a template movement.`,
          expected: 0,
          actual: r.amount ?? 0,
          sources: [scheduleSrc(r)],
        });
      }
      // The schedule's own arithmetic: its closing should follow from its opening and movements.
      const schedArith = round2(
        (schedOpening?.amount ?? 0) +
          MOVEMENTS[component].reduce((s, m) => {
            const r = row(m.label);
            return s + (r?.amount == null ? 0 : m.sign === -1 ? -r.amount : r.amount);
          }, 0) +
          unknownRows.reduce((s, r) => s + (r.amount ?? 0), 0),
      );
      findings.difference({
        kind: "schedule-arithmetic",
        lineItem: TRADE_RECEIVABLES,
        movement: title,
        description: `${title} closing balance on the schedule does not follow from the schedule's own opening balance and movements.`,
        expected: schedArith,
        actual: schedClosing?.amount ?? 0,
        sources: [scheduleSrc(schedClosing)],
        candidates: candidates(round2((schedClosing?.amount ?? 0) - schedArith), { typedClosing: ctx.typedClosing }),
      });
      findings.difference({
        kind: "rebuilt-vs-schedule",
        lineItem: TRADE_RECEIVABLES,
        movement: title,
        description: `${title} closing balance on the schedule does not agree with last year's audited closing plus the year's journal lines.`,
        expected: rebuiltClosing,
        actual: schedClosing?.amount ?? 0,
        sources: [scheduleSrc(schedClosing)],
        restsOnUnclassified: unclassifiedOf(component) !== 0,
        candidates: candidates(round2((schedClosing?.amount ?? 0) - rebuiltClosing), ctx),
      });
      findings.difference({
        kind: "schedule-vs-tb",
        lineItem: TRADE_RECEIVABLES,
        movement: title,
        description: `${title} closing balance on the schedule does not agree with the trial balance.`,
        expected: tbClosing,
        actual: schedClosing?.amount ?? 0,
        sources: [scheduleSrc(schedClosing), TB_SRC],
        candidates: candidates(round2((schedClosing?.amount ?? 0) - tbClosing), ctx),
      });
    }
    findings.difference({
      kind: "rebuilt-vs-tb",
      lineItem: TRADE_RECEIVABLES,
      movement: title,
      description: `${title} on the trial balance does not equal last year's audited closing plus the year's journal lines (the journal export and the TB disagree).`,
      expected: rebuiltClosing,
      actual: tbClosing,
      sources: [TB_SRC, JOURNALS_SRC, PRIOR_SRC],
      candidates: candidates(round2(tbClosing - rebuiltClosing), { lines: journalLines }),
    });

    const result: Rollforward = {
      title,
      lineItem: TRADE_RECEIVABLES,
      rows,
      openingAudited: audited,
      closingRebuilt: rebuiltClosing,
      closingSchedule: rf ? (schedClosing?.amount ?? null) : null,
      closingTb: tbClosing,
      closingListing: null,
    };
    rollforwards.push(result);
    byComponent[component] = result;
  }

  // -------------------------------------------------------------------------
  // Aged listing: agrees with the TB; credit balances, cut-off, ageing accuracy
  // -------------------------------------------------------------------------
  const LISTING_SRC = (row?: number): SourceRef => ({ slot: "agedListing", file: listing.file, sheet: "Aged listing", row });
  const listingTotal = sum(listing.rows.map((r) => r.outstanding));
  const grossTb = balanceOf(input.tb, gross);
  if (byComponent.gross) byComponent.gross.closingListing = listingTotal;
  findings.difference({
    kind: "listing-vs-tb",
    lineItem: TRADE_RECEIVABLES,
    movement: TITLES.gross,
    description: "The aged receivables listing total does not agree with gross trade receivables on the trial balance (the subledger and the ledger disagree).",
    expected: grossTb,
    actual: listingTotal,
    sources: [LISTING_SRC(), TB_SRC],
    candidates: candidates(round2(listingTotal - grossTb), { lines: listing.rows.map((r) => ({ entry: r.invoice, date: r.invoiceDate, amount: r.outstanding })) }),
  });
  const bucketOf = (dueDate: string) => {
    const dpd = daysBetween(dueDate, settings.yearEnd);
    return dpd <= 0 ? 0 : dpd <= 30 ? 1 : dpd <= 60 ? 2 : dpd <= 90 ? 3 : 4;
  };
  const byCustomer = new Map<string, number>();
  for (const r of listing.rows) byCustomer.set(r.customer, round2((byCustomer.get(r.customer) ?? 0) + r.outstanding));
  const creditCustomers = [...byCustomer].filter(([, v]) => v < 0);
  if (creditCustomers.length) {
    findings.judgement({
      kind: "credit-balances",
      lineItem: TRADE_RECEIVABLES,
      description: `Customer(s) with credit balances in the aged listing: ${creditCustomers.map(([c, v]) => `${c} (${v})`).join(", ")}. Credit balances are contract liabilities or other payables and are not netted against trade receivables (IFRS 15.105-108; IAS 32.42).`,
      expected: 0,
      actual: sum(creditCustomers.map(([, v]) => v)),
      sources: listing.rows.filter((r) => creditCustomers.some(([c]) => c === r.customer)).map((r) => LISTING_SRC(r.row)),
    });
  }
  const afterYe = listing.rows.filter((r) => r.invoiceDate > settings.yearEnd);
  if (afterYe.length) {
    findings.judgement({
      kind: "listing-after-year-end",
      lineItem: TRADE_RECEIVABLES,
      description: `Invoices dated after the year-end are in the year-end aged listing: ${afterYe.map((r) => r.invoice).join(", ")}.`,
      expected: 0,
      actual: sum(afterYe.map((r) => r.outstanding)),
      sources: afterYe.map((r) => LISTING_SRC(r.row)),
    });
  }
  const misaged = listing.rows.filter((r) => r.clientBucket != null && bucketIndex(r.clientBucket) !== bucketOf(r.dueDate));
  if (misaged.length) {
    findings.judgement({
      kind: "ageing-accuracy",
      lineItem: TRADE_RECEIVABLES,
      description: `${misaged.length} invoice(s) sit in the wrong ageing bucket when re-aged from their due date at the year-end (e.g. ${misaged
        .slice(0, 3)
        .map((r) => `${r.invoice}: client "${r.clientBucket}", re-aged "${BUCKETS[bucketOf(r.dueDate)]}"`)
        .join("; ")}).`,
      expected: 0,
      actual: sum(misaged.map((r) => r.outstanding)),
      sources: misaged.slice(0, 20).map((r) => LISTING_SRC(r.row)),
    });
  }

  // -------------------------------------------------------------------------
  // Provision matrix re-performance (optional file)
  // -------------------------------------------------------------------------
  let provisionMatrix: ProvisionMatrixReperformance | null = null;
  const allowanceClosing = orient("loss-allowance", balanceOf(input.tb, allowance));
  if (input.matrix) {
    const { matrix, assessed, file } = input.matrix;
    const mSrc = (row?: number, sheet = "Provision matrix"): SourceRef => ({ slot: "provisionMatrix", file, sheet, row });
    const iaNames = new Set(assessed.map((r) => r.customer.toLowerCase()));
    // Credit balances are reclassified (not receivables), so they stay out of the expected credit loss.
    const computed = BUCKETS.map((_, i) =>
      sum(listing.rows.filter((r) => r.outstanding > 0 && !iaNames.has(r.customer.toLowerCase()) && bucketOf(r.dueDate) === i).map((r) => r.outstanding)),
    );
    const rows = matrix.map((m) => ({ ...m, index: bucketIndex(m.bucket) }));
    for (const m of rows) {
      if (m.index < 0) {
        findings.judgement({
          kind: "matrix-unknown-bucket",
          lineItem: TRADE_RECEIVABLES,
          movement: m.bucket,
          keySuffix: m.bucket,
          description: `Provision matrix bucket "${m.bucket}" does not match a standard ageing bucket (${BUCKETS.join(", ")}).`,
          expected: 0,
          actual: m.gross,
          sources: [mSrc(m.row)],
        });
        continue;
      }
      findings.judgement({
        kind: "matrix-bucket-gross",
        lineItem: TRADE_RECEIVABLES,
        movement: BUCKETS[m.index],
        description: `Provision matrix gross for "${m.bucket}" does not agree with the aged listing re-aged at the year-end (individually assessed customers excluded).`,
        expected: computed[m.index],
        actual: m.gross,
        sources: [mSrc(m.row), LISTING_SRC()],
      });
      findings.judgement({
        kind: "matrix-arithmetic",
        lineItem: TRADE_RECEIVABLES,
        movement: BUCKETS[m.index],
        description: `Provision matrix allowance for "${m.bucket}" is not gross × rate.`,
        expected: round2(m.gross * m.rate),
        actual: m.allowance,
        sources: [mSrc(m.row)],
      });
    }
    for (const r of assessed) {
      findings.judgement({
        kind: "individually-assessed-gross",
        lineItem: TRADE_RECEIVABLES,
        movement: r.customer,
        keySuffix: r.customer,
        description: `Individually assessed gross for ${r.customer} does not agree with that customer's balance in the aged listing.`,
        expected: byCustomer.get(r.customer) ?? 0,
        actual: r.gross,
        sources: [mSrc(r.row, "Individually assessed")],
      });
    }
    const rateOf = (i: number) => rows.find((m) => m.index === i)?.rate ?? null;
    const reperformedBucket = (i: number) => round2(computed[i] * (rateOf(i) ?? 0));
    const reperformed = round2(sum(BUCKETS.map((_, i) => reperformedBucket(i))) + sum(assessed.map((r) => r.allowance)));
    const clientTotal = round2(sum(matrix.map((m) => m.allowance)) + sum(assessed.map((r) => r.allowance)));
    findings.judgement({
      kind: "allowance-vs-matrix",
      lineItem: TRADE_RECEIVABLES,
      movement: TITLES["loss-allowance"],
      description:
        "The loss allowance in the ledger does not agree with the provision matrix re-performed on the aged listing (re-aged bucket totals × the client's rates + individually assessed allowances).",
      expected: reperformed,
      actual: allowanceClosing,
      sources: [mSrc(), LISTING_SRC(), TB_SRC],
    });
    findings.judgement({
      kind: "matrix-total-vs-ledger",
      lineItem: TRADE_RECEIVABLES,
      movement: TITLES["loss-allowance"],
      description: "The client's own provision matrix total does not agree with the loss allowance in the ledger.",
      expected: clientTotal,
      actual: allowanceClosing,
      sources: [mSrc(), TB_SRC],
    });
    provisionMatrix = {
      buckets: BUCKETS.map((b, i) => ({
        bucket: b,
        listingGross: computed[i],
        matrixGross: rows.find((m) => m.index === i)?.gross ?? null,
        rate: rateOf(i),
        reperformedAllowance: reperformedBucket(i),
        clientAllowance: rows.find((m) => m.index === i)?.allowance ?? null,
      })),
      individuallyAssessed: assessed.map((r) => ({ customer: r.customer, gross: r.gross, listingBalance: byCustomer.get(r.customer) ?? 0, allowance: r.allowance })),
      reperformedTotal: reperformed,
      clientTotal,
      ledgerAllowance: allowanceClosing,
    };
  } else if (allowance.size && allowanceClosing !== 0) {
    notes.push("The ledger has a loss allowance but no provision matrix was uploaded. Ask the client how the expected credit loss was measured (IFRS 9.5.5.15).");
  } else if (!allowance.size && grossTb > 0) {
    notes.push("Trade receivables carry no loss allowance at all. IFRS 9 requires lifetime expected credit losses (simplified approach); ask the client for its ECL assessment.");
  }

  // -------------------------------------------------------------------------
  // Revenue: rebuilt from the journals, against the TB and (optional) revenue schedule
  // -------------------------------------------------------------------------
  const revLines = withIds(journals.filter((l) => revenue.has(l.account)));
  const revMovement = (l: JournalLine) => {
    const entry = byEntry.get(l.entry) ?? [];
    const r = -l.amount; // revenue is credit-positive
    if (entry.some((x) => gross.has(x.account))) return r >= 0 ? "Credit sales" : "Credit notes";
    if (entry.some((x) => cash.has(x.account))) return r >= 0 ? "Cash sales" : "Credit notes";
    return "Other";
  };
  const REV_MOVES = [
    { label: "Credit sales", sign: 1 },
    { label: "Cash sales", sign: 1 },
    { label: "Credit notes", sign: -1 },
    { label: "Other", sign: 0 },
  ];
  const revTotals = Object.fromEntries(REV_MOVES.map((m) => [m.label, sum(revLines.filter((l) => revMovement(l) === m.label).map((l) => -l.amount))]));
  const revRebuilt = sum(Object.values(revTotals));
  const revTb = -balanceOf(input.tb, revenue);
  const rs = input.revenueSchedule;
  const rf = rs?.rollforwards["Rollforward"] ?? null;
  const rRow = (label: string) => rf?.find((r) => r.label.toLowerCase() === label.toLowerCase());
  const revSrc = (r?: RollforwardRow): SourceRef => ({ slot: "revenueSchedule", file: rs?.file, sheet: "Rollforward", row: r?.row });
  const revRows: Rollforward["rows"] = [{ label: "Opening balance", rebuilt: 0, schedule: rf ? (rRow("Opening balance")?.amount ?? null) : null }];
  let revCtx: CandidateContext = {};
  if (rs && rf) {
    const jl = revLines.map((l) => ({ ...l, amount: -l.amount }));
    const sl = withIds(rs.lines.filter((l) => revenue.has(l.account))).map((l) => ({ ...l, amount: -l.amount }));
    revCtx = { lines: jl, missingFromSchedule: multisetMinus(jl, sl), missingFromJournals: multisetMinus(sl, jl), outsidePeriod: sl.filter((l) => l.date < settings.periodStart || l.date > settings.yearEnd) };
    findings.difference({
      kind: "opening-balance",
      lineItem: REVENUE,
      description: "Revenue schedule opening balance should be nil (an income statement line item starts each year at zero).",
      expected: 0,
      actual: rRow("Opening balance")?.amount ?? 0,
      sources: [revSrc(rRow("Opening balance"))],
    });
  }
  for (const m of REV_MOVES) {
    const value = m.sign === -1 ? round2(-revTotals[m.label]) : revTotals[m.label];
    const r = rRow(m.label);
    revRows.push({ label: m.label, rebuilt: value, schedule: r?.amount ?? null });
    if (!rf) continue;
    findings.difference({
      kind: "schedule-movement",
      lineItem: REVENUE,
      movement: m.label,
      description: `${m.label} on the revenue schedule does not agree with the revenue journal lines.`,
      expected: value,
      actual: r?.amount ?? 0,
      sources: [revSrc(r)],
      candidates: candidates(round2((r?.amount ?? 0) - value), revCtx),
    });
  }
  const close = rRow("Closing balance");
  revRows.push({ label: "Closing balance", rebuilt: revRebuilt, schedule: rf ? (close?.amount ?? null) : null });
  if (rf) {
    findings.difference({
      kind: "rebuilt-vs-schedule",
      lineItem: REVENUE,
      description: "Revenue closing balance on the schedule does not agree with the year's revenue journal lines.",
      expected: revRebuilt,
      actual: close?.amount ?? 0,
      sources: [revSrc(close)],
      candidates: candidates(round2((close?.amount ?? 0) - revRebuilt), { ...revCtx, typedClosing: Boolean(close && !close.formula) }),
    });
    findings.difference({
      kind: "schedule-vs-tb",
      lineItem: REVENUE,
      description: "Revenue closing balance on the schedule does not agree with the trial balance.",
      expected: revTb,
      actual: close?.amount ?? 0,
      sources: [revSrc(close), TB_SRC],
      candidates: candidates(round2((close?.amount ?? 0) - revTb), revCtx),
    });
  }
  findings.difference({
    kind: "rebuilt-vs-tb",
    lineItem: REVENUE,
    description: "Revenue on the trial balance does not equal the year's revenue journal lines.",
    expected: revRebuilt,
    actual: revTb,
    sources: [TB_SRC, JOURNALS_SRC],
  });
  rollforwards.push({ title: "Revenue", lineItem: REVENUE, rows: revRows, openingAudited: 0, closingRebuilt: revRebuilt, closingSchedule: rf ? (close?.amount ?? null) : null, closingTb: revTb, closingListing: null });

  // Cross-check: credit sales less credit notes on receivables against the receivables side of
  // every revenue entry (revenue plus any sales tax on those entries).
  if (byComponent.gross) {
    const g = byComponent.gross.rows;
    const arNetSales = round2((g.find((r) => r.label === "Credit sales")?.rebuilt ?? 0) - (g.find((r) => r.label === "Credit notes")?.rebuilt ?? 0));
    const revEntries = [...byEntry.values()].filter((ls) => ls.some((l) => revenue.has(l.account)) && ls.some((l) => gross.has(l.account)));
    const revenueSide = sum(revEntries.flatMap((ls) => ls.filter((l) => revenue.has(l.account) || tax.has(l.account)).map((l) => -l.amount)));
    findings.difference({
      kind: "cross-check-revenue",
      lineItem: REVENUE,
      description: "Credit sales less credit notes on trade receivables do not agree with the revenue (and sales tax) posted in the same entries.",
      expected: revenueSide,
      actual: arNetSales,
      sources: [JOURNALS_SRC],
      restsOnUnclassified: unclassifiedOf("gross") !== 0,
      candidates: candidates(round2(arNetSales - revenueSide), { unclassified: unclassifiedOf("gross") }),
    });

    // Cross-check: cash receipts credited to receivables against the cash side of the same entries.
    const receipts = placed.filter((c) => c.component === "gross" && c.category === "receipt");
    const arSide = round2(-sum(receipts.map((c) => c.amount)));
    const entries = new Set(receipts.map((c) => c.entry));
    const cashSide = sum([...entries].flatMap((e) => (byEntry.get(e) ?? []).filter((l) => cash.has(l.account)).map((l) => l.amount)));
    findings.difference({
      kind: "cross-check-cash-receipts",
      lineItem: TRADE_RECEIVABLES,
      movement: "Cash receipts",
      description: "Cash receipts credited to trade receivables do not agree with the cash debited in the same entries.",
      expected: cashSide,
      actual: arSide,
      sources: [JOURNALS_SRC],
    });
  }

  // Revenue credited against anything other than receivables, cash or sales tax (ISA 240).
  for (const [entryNo, ls] of byEntry) {
    if (!ls.some((l) => revenue.has(l.account))) continue;
    const others = ls.filter((l) => !revenue.has(l.account) && !gross.has(l.account) && !cash.has(l.account) && !tax.has(l.account));
    if (!others.length) continue;
    findings.judgement({
      kind: "revenue-unusual-account",
      lineItem: REVENUE,
      keySuffix: entryNo,
      description: `Entry ${entryNo} posts revenue against ${others.map((o) => `${o.account} ${o.accountName}`).join(", ")} rather than trade receivables, cash or sales tax.`,
      expected: 0,
      actual: sum(others.map((o) => o.amount)),
      sources: ls.map(src),
    });
  }

  // Journal entry tests (ISA 240): late, round or undocumented revenue entries.
  const lastWeek = new Date(Date.parse(settings.yearEnd) - 7 * 86400000).toISOString().slice(0, 10);
  for (const [entryNo, ls] of byEntry) {
    const revenueLines = ls.filter((l) => revenue.has(l.account));
    if (!revenueLines.length) continue;
    const amount = sum(revenueLines.map((l) => -l.amount));
    const reasons: string[] = [];
    if (ls[0].date > lastWeek) reasons.push("posted in the last week of the period");
    if (Math.abs(amount) >= 5000 && Math.abs(amount) % 1000 === 0) reasons.push("round amount");
    if (!/\b(inv|invoice|cn|credit note|receipt|sale)/i.test(ls.map((l) => l.description).join(" "))) reasons.push("no document reference in the description");
    if (reasons.length >= 2 || (reasons.includes("posted in the last week of the period") && Math.abs(amount) >= settings.clearlyTrivial)) {
      findings.judgement({
        kind: "journal-entry-test",
        lineItem: REVENUE,
        keySuffix: entryNo,
        description: `Revenue entry ${entryNo} (${ls[0].date}): ${reasons.join(", ")}.`,
        expected: 0,
        actual: amount,
        sources: ls.map(src),
      });
    }
  }

  // Impairment loss: allowance charge − reversals + direct write-offs = the P&L line.
  const allow = byComponent["loss-allowance"]?.rows ?? [];
  const charge = allow.find((r) => r.label === "Impairment charge")?.rebuilt ?? 0;
  const reversals = allow.find((r) => r.label === "Reversals")?.rebuilt ?? 0;
  const directWriteOffs = sum(placed.filter((c) => c.component === "gross" && c.category === "write-off" && c.via === "direct").map((c) => -c.amount));
  const impairmentExpected = round2(charge - reversals + directWriteOffs);
  findings.difference({
    kind: "cross-check-impairment",
    lineItem: IMPAIRMENT,
    description: "Impairment losses on trade receivables in the trial balance do not equal the allowance charge less reversals plus direct write-offs.",
    expected: impairmentExpected,
    actual: balanceOf(input.tb, impairment),
    sources: [TB_SRC, JOURNALS_SRC],
    restsOnUnclassified: unclassifiedOf("loss-allowance") !== 0,
    candidates: candidates(round2(balanceOf(input.tb, impairment) - impairmentExpected), { unclassified: unclassifiedOf("loss-allowance") }),
  });
  if (!sameCents(unclassifiedOf("loss-allowance"), 0)) notes.push("Some loss allowance lines are Unclassified, so the impairment cross-check rests on them.");

  return {
    rollforwards,
    classifications: placed.map((c) => ({
      id: c.id,
      component: c.component,
      category: c.category,
      by: c.by,
      entry: c.entry,
      date: c.date,
      account: c.account,
      description: c.description,
      amount: c.amount,
    })),
    provisionMatrix,
    notes,
  };
}
