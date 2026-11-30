import {
  statementLines,
  type ClassifiedLine,
  type CoverageEntry,
  type Difference,
  type Fluctuation,
  type JudgementFlag,
  type LeadSchedule,
  type ProvisionMatrixReperformance,
  type Rollforward,
  type RunResult,
  type ShallowCheck,
} from "@/lib/engine";

/**
 * The cycles the pages group files and results by, and the statements template the client's
 * statements are compared against.
 *
 * TODO(engine CYCLES / STATEMENTS_TEMPLATE): once `@/lib/engine` exports them, replace the two
 * marked lines below with
 *   const SOURCE_CYCLES: { name: string; deep: boolean }[] = CYCLES;
 *   export const STATEMENTS_TEMPLATE_INFO: StatementsTemplateInfo = STATEMENTS_TEMPLATE;
 * (importing `CYCLES` and `STATEMENTS_TEMPLATE` from "@/lib/engine") and delete `derivedCycles`
 * and `DEEP_CYCLES`. Nothing else in the app reads cycles or the template from anywhere else.
 */

export type Cycle = { name: string; deep: boolean; slug: string };
export type StatementsTemplateInfo = { name: string; version: string; basis: string };

/** Cycles examined in depth today; every other cycle gets the trial balance and fluctuation checks. */
const DEEP_CYCLES = new Set(["Revenue cycle"]);

/** Cycles in the order their statement lines first appear, deep cycles first. */
function derivedCycles(): { name: string; deep: boolean }[] {
  const names = [...new Set(statementLines().map((l) => l.cycle))];
  const all = names.map((name) => ({ name, deep: DEEP_CYCLES.has(name) }));
  return [...all.filter((c) => c.deep), ...all.filter((c) => !c.deep)];
}

const SOURCE_CYCLES: { name: string; deep: boolean }[] = derivedCycles(); // TODO(engine CYCLES): = CYCLES

/** Placeholder until the engine publishes the template it compares against. */
export const STATEMENTS_TEMPLATE_INFO: StatementsTemplateInfo = { name: "IFRS single-entity financial statements", version: "2026.1", basis: "IFRS" }; // TODO(engine STATEMENTS_TEMPLATE): = STATEMENTS_TEMPLATE

export const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const CYCLE_LIST: Cycle[] = SOURCE_CYCLES.map((c) => ({ ...c, slug: slugOf(c.name) }));

export const cycleBySlug = (slug: string) => CYCLE_LIST.find((c) => c.slug === slug) ?? null;

/** How a cycle is examined, in the auditor's words. */
export const depthLabel = (c: { deep: boolean }) => (c.deep ? "In-depth examination" : "Trial balance and fluctuation checks");

/**
 * Line item → cycle. A run's coverage is authoritative for that run; the statement lines fill in
 * any line item the coverage doesn't list.
 */
export function cycleOfLineItems(coverage: CoverageEntry[] = []): Map<string, string> {
  const map = new Map(statementLines().map((l) => [l.name, l.cycle]));
  for (const c of coverage) map.set(c.lineItem, c.cycle);
  return map;
}

/** The line items of one cycle, in statement order. */
export function lineItemsOf(cycle: string, coverage: CoverageEntry[] = []): string[] {
  return [...cycleOfLineItems(coverage)].filter(([, c]) => c === cycle).map(([l]) => l);
}

export type CycleResults = {
  cycle: Cycle;
  lineItems: string[];
  coverage: CoverageEntry[];
  differences: Difference[];
  judgementFlags: JudgementFlag[];
  fluctuations: Fluctuation[];
  /** The fluctuations above both thresholds, each needing the auditor's explanation. */
  fluctuationsToExplain: Fluctuation[];
  rollforwards: Rollforward[];
  leadSchedules: LeadSchedule[];
  shallowChecks: ShallowCheck[];
  /** The receivables journal-line classifications, on the cycle that holds trade receivables. */
  classifications: ClassifiedLine[];
  provisionMatrix: ProvisionMatrixReperformance | null;
};

/** Where the receivables classifications and the provision matrix belong. */
const RECEIVABLES = "Trade receivables";

/**
 * A run's results grouped into cycles through its coverage (line item → cycle). Differences and
 * flags with no line item, or one outside every cycle, are engagement-wide.
 */
export function groupByCycle(result: RunResult): { cycles: CycleResults[]; engagementWide: { differences: Difference[]; judgementFlags: JudgementFlag[] } } {
  const cycleOf = cycleOfLineItems(result.coverage);
  const known = new Set(CYCLE_LIST.map((c) => c.name));
  const inCycle = (name: string) => (x: { lineItem: string | null }) => !!x.lineItem && cycleOf.get(x.lineItem) === name;
  const wide = (x: { lineItem: string | null }) => !x.lineItem || !known.has(cycleOf.get(x.lineItem) ?? "");
  const cycles = CYCLE_LIST.map((cycle) => {
    const mine = inCycle(cycle.name);
    const fluctuations = result.fluctuations.filter(mine);
    const holdsReceivables = cycleOf.get(RECEIVABLES) === cycle.name;
    return {
      cycle,
      lineItems: lineItemsOf(cycle.name, result.coverage),
      coverage: result.coverage.filter((c) => c.cycle === cycle.name),
      differences: result.differences.filter(mine),
      judgementFlags: result.judgementFlags.filter(mine),
      fluctuations,
      fluctuationsToExplain: fluctuations.filter((f) => f.needsExplanation),
      rollforwards: result.rollforwards.filter(mine),
      leadSchedules: result.leadSchedules.filter(mine),
      shallowChecks: (result.shallowChecks ?? []).filter(mine),
      classifications: holdsReceivables ? (result.classifications ?? []) : [],
      provisionMatrix: holdsReceivables ? (result.provisionMatrix ?? null) : null,
    };
  });
  return { cycles, engagementWide: { differences: result.differences.filter(wide), judgementFlags: result.judgementFlags.filter(wide) } };
}
