// Collects stop-rule differences and judgement flags. A difference is anything non-zero to the cent;
// a judgement flag is ranked by performance materiality and clearly trivial, and never stops a run.
import { round2, sameCents, sum } from "./money";
import type { Candidate, Difference, EngagementSettings, JudgementFlag, Rank, Reconciliation, SourceRef } from "./types";

export type FindingInput = {
  kind: string;
  lineItem?: string | null;
  movement?: string | null;
  /** Distinguishes flags of the same kind, line item and movement (e.g. an entry number). */
  keySuffix?: string;
  description: string;
  expected: number;
  actual: number;
  sources?: SourceRef[];
  restsOnUnclassified?: boolean;
  candidates?: Candidate[];
  reconciliation?: Reconciliation;
};

export function rankOf(amount: number, settings: Pick<EngagementSettings, "performanceMateriality" | "clearlyTrivial">): Rank {
  const a = Math.abs(amount);
  if (a > settings.performanceMateriality) return "above-pm";
  if (a > settings.clearlyTrivial) return "between";
  return "clearly-trivial";
}

const RANK_ORDER: Rank[] = ["above-pm", "between", "clearly-trivial"];

export class Findings {
  readonly differences: Difference[] = [];
  private readonly flags: Omit<JudgementFlag, "rank">[] = [];

  /** Records a stop-rule difference unless the amounts agree to the cent. */
  difference(f: FindingInput) {
    const d = build(f);
    if (d) this.differences.push({ ...d, candidates: f.candidates ?? [], ...(f.reconciliation ? { reconciliation: f.reconciliation } : {}) });
  }

  /** Records a judgement flag unless the amounts agree to the cent. */
  judgement(f: FindingInput) {
    const d = build(f);
    if (d) this.flags.push(d);
  }

  /** Judgement flags ranked with this run's thresholds, most important first. */
  ranked(settings: EngagementSettings): JudgementFlag[] {
    return this.flags
      .map((f) => ({ ...f, rank: rankOf(f.difference, settings) }))
      .sort((a, b) => RANK_ORDER.indexOf(a.rank) - RANK_ORDER.indexOf(b.rank) || Math.abs(b.difference) - Math.abs(a.difference));
  }
}

function build(f: FindingInput): Omit<Difference, "candidates"> | null {
  const difference = round2(f.actual - f.expected);
  if (difference === 0) return null;
  return {
    key: [f.kind, f.lineItem ?? "", f.movement ?? "", f.keySuffix ?? ""].join("|"),
    kind: f.kind,
    lineItem: f.lineItem ?? null,
    movement: f.movement ?? null,
    description: f.description,
    expected: round2(f.expected),
    actual: round2(f.actual),
    difference,
    sources: (f.sources ?? []).map((src) => Object.fromEntries(Object.entries(src).filter(([, v]) => v !== undefined)) as SourceRef),
    restsOnUnclassified: f.restsOnUnclassified ?? false,
  };
}

// ---------------------------------------------------------------------------
// Difference candidates: the fixed list of explanations code can test.
// ---------------------------------------------------------------------------
type CandidateLine = { entry: string; date: string; amount: number };

export type CandidateContext = {
  lines?: CandidateLine[];
  missingFromSchedule?: CandidateLine[];
  missingFromJournals?: CandidateLine[];
  outsidePeriod?: CandidateLine[];
  unclassified?: number;
  typedClosing?: boolean;
  openingDifference?: number;
  missingMonths?: string[];
};

export function candidates(difference: number, ctx: CandidateContext): Candidate[] {
  const abs = Math.abs(difference);
  const out: Candidate[] = [];
  const entries = (ls: CandidateLine[]) => [...new Set(ls.map((l) => l.entry))].slice(0, 8);
  const seen = new Set<string>();
  const lines = (ctx.lines ?? []).filter((l) => {
    const k = `${l.entry}|${l.amount}|${l.date}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const single = lines.filter((l) => sameCents(Math.abs(l.amount), abs));
  if (single.length) out.push({ test: "single-line", matched: true, note: "A single line equals the difference.", entries: entries(single) });
  const flip = lines.filter((l) => sameCents(2 * Math.abs(l.amount), abs));
  if (flip.length) out.push({ test: "sign-flip", matched: true, note: "The difference is twice a line, consistent with a line posted with the wrong sign.", entries: entries(flip) });
  if (abs >= 9 && Number.isInteger(round2(abs)) && round2(abs) % 9 === 0) {
    out.push({ test: "transposition", matched: true, note: "The difference is divisible by 9, consistent with transposed digits." });
  }
  const lists: [string, CandidateLine[], string][] = [
    ["missing-from-schedule", ctx.missingFromSchedule ?? [], "Journal export lines on these accounts that are not on the client's schedule."],
    ["missing-from-journals", ctx.missingFromJournals ?? [], "Schedule lines that are not in the journal export."],
    ["outside-period", ctx.outsidePeriod ?? [], "Lines dated outside the period."],
  ];
  for (const [test, ls, note] of lists) {
    if (!ls.length) continue;
    const total = sum(ls.map((l) => l.amount));
    out.push({ test, matched: sameCents(Math.abs(total), abs) || ls.some((l) => sameCents(Math.abs(l.amount), abs)), amount: total, note, entries: entries(ls) });
  }
  if (ctx.unclassified && !sameCents(ctx.unclassified, 0)) {
    out.push({ test: "unclassified-lines", matched: sameCents(Math.abs(ctx.unclassified), abs), amount: ctx.unclassified, note: "Lines the auditor deferred sit in Unclassified." });
  }
  if (ctx.missingMonths?.length) out.push({ test: "missing-month", matched: false, note: `Months of the period with no lines in the journal export: ${ctx.missingMonths.join(", ")}.` });
  if (ctx.typedClosing) out.push({ test: "typed-closing", matched: false, note: "The schedule's closing balance is a typed number, not a formula." });
  if (ctx.openingDifference && !sameCents(ctx.openingDifference, 0)) {
    out.push({
      test: "opening-balance",
      matched: sameCents(Math.abs(ctx.openingDifference), abs),
      amount: ctx.openingDifference,
      note: "The schedule's opening balance differs from last year's audited closing.",
    });
  }
  // Two or more causes together: each part's signed effect on the client's figure.
  const parts = [
    ctx.missingFromSchedule?.length ? { test: "missing-from-schedule", effect: -sum(ctx.missingFromSchedule.map((l) => l.amount)) } : null,
    ctx.missingFromJournals?.length ? { test: "missing-from-journals", effect: sum(ctx.missingFromJournals.map((l) => l.amount)) } : null,
    ctx.outsidePeriod?.length ? { test: "outside-period", effect: sum(ctx.outsidePeriod.map((l) => l.amount)) } : null,
    ctx.openingDifference && !sameCents(ctx.openingDifference, 0) ? { test: "opening-balance", effect: ctx.openingDifference } : null,
  ].filter((p): p is { test: string; effect: number } => p != null);
  for (let mask = 1; mask < 1 << parts.length; mask++) {
    const subset = parts.filter((_, i) => mask & (1 << i));
    if (subset.length < 2) continue;
    if (sameCents(sum(subset.map((p) => p.effect)), difference)) {
      out.push({ test: "combination", matched: true, note: `Together, ${subset.map((p) => `${p.test} (${p.effect})`).join(" + ")} explain the whole difference.` });
      break;
    }
  }
  // Divisible by 9 is a one-in-nine coincidence; drop it when another cause explains the amount.
  const explained = out.some((c) => c.matched && !["transposition", "typed-closing", "missing-month"].includes(c.test));
  return explained ? out.filter((c) => c.test !== "transposition") : out;
}

/** Lines of a that are not in b, matched by line id (multiset difference). */
export function multisetMinus<T extends { id: string }>(a: T[], b: T[]): T[] {
  const counts = new Map<string, number>();
  for (const l of b) counts.set(l.id, (counts.get(l.id) ?? 0) + 1);
  return a.filter((l) => {
    const n = counts.get(l.id) ?? 0;
    if (n > 0) {
      counts.set(l.id, n - 1);
      return false;
    }
    return true;
  });
}
