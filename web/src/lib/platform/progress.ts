import type { Preparation, StepStatus } from "./preparation";

export type StepState = StepStatus;
export type Step = { slug: string; label: string; state: StepState };

/** Each state in the auditor's words. */
export const STEP_STATE_TEXT: Record<StepState, string> = {
  done: "Done",
  review: "Needs your review",
  todo: "To do",
  redo: "Redo: something earlier changed",
  locked: "Locked",
  skipped: "Not needed for the chosen cycles",
};

export type LatestRun = { started_at: string; file_version_ids: string[] } | null;

/**
 * Whether the latest run was prepared differently from today: a newer file version, a step
 * confirmed after it started, or the cycles chosen again since.
 */
export function runIsStale(prep: Preparation, run: LatestRun): boolean {
  if (!run) return false;
  const used = new Set(run.file_version_ids);
  if (prep.basis.some((v) => !used.has(v))) return true;
  const started = Date.parse(run.started_at);
  const steps = [prep.columns, prep.accounts, ...(prep.classification.needed ? [prep.classification] : [])];
  return [...steps.map((s) => s.confirmation?.confirmed_at), prep.cycles.choice?.confirmed_at].some((at) => !!at && Date.parse(at) > started);
}

/** The preparation steps before a run, in order (the run page lists where each stands). */
export const PREPARATION_SLUGS = ["files", "cycles", "cycle-files", "columns", "accounts", "classification"];

/**
 * The engagement's steps in order, for the status bar and the Previous / Next buttons. A step
 * unlocks once the ones before it are done; the run stays locked until every step is done.
 */
export function preparationSteps(prep: Preparation, runCount: number, latestRun: LatestRun): Step[] {
  const run: StepState = !prep.ready ? "locked" : runCount === 0 ? "todo" : runIsStale(prep, latestRun) ? "redo" : "done";
  return [
    { slug: "", label: "Setup", state: "done" },
    { slug: "files", label: "Engagement files", state: prep.engagementFiles.status },
    { slug: "cycles", label: "Cycles", state: prep.cycles.status },
    { slug: "cycle-files", label: "Cycle files", state: prep.cycleFiles.status },
    { slug: "columns", label: "Column mapping", state: prep.columns.status },
    { slug: "accounts", label: "Account mapping", state: prep.accounts.status },
    { slug: "classification", label: "Classification", state: prep.classification.status },
    { slug: "run", label: "Run", state: run },
    { slug: "results", label: "Results", state: runCount ? "done" : "locked" },
    { slug: "history", label: "Run history", state: runCount ? "done" : "locked" },
  ];
}

/** The steps either side of one step, and whether the auditor may move on from it. */
export function neighbours(steps: Step[], slug: string): { previous: Step | null; next: Step | null; canAdvance: boolean } {
  const i = steps.findIndex((s) => s.slug === slug);
  const current = steps[i];
  const previous = i > 0 ? steps[i - 1] : null;
  const next = i >= 0 && i < steps.length - 1 ? steps[i + 1] : null;
  // After a run, Next goes to the results even while the run itself could be redone.
  const canAdvance = !!current && !!next && (current.state === "done" || current.state === "skipped" || (current.slug === "run" && next.state !== "locked"));
  return { previous, next, canAdvance };
}
