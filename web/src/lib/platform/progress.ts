import type { Preparation } from "./preparation";

export type StepState = "done" | "todo" | "locked" | "redo";
export type Step = { slug: string; label: string; state: StepState };

/** The step bar: each preparation step unlocks once the ones before it are done. */
export function preparationSteps(prep: Preparation, runCount: number, lastRunPreparedDifferently: boolean): Step[] {
  const s = (status: "done" | "todo" | "locked"): StepState => status;
  return [
    { slug: "", label: "Setup", state: "done" },
    { slug: "files", label: "Files", state: s(prep.files.status) },
    { slug: "columns", label: "Column mapping", state: s(prep.columns.status) },
    { slug: "accounts", label: "Account mapping", state: s(prep.accounts.status) },
    { slug: "classification", label: "Classification", state: s(prep.classification.status) },
    { slug: "run", label: "Run", state: !prep.ready ? "locked" : runCount === 0 ? "todo" : lastRunPreparedDifferently ? "redo" : "done" },
    { slug: "results", label: "Results", state: runCount ? "done" : "locked" },
    { slug: "history", label: "Run history", state: runCount ? "done" : "locked" },
  ];
}
