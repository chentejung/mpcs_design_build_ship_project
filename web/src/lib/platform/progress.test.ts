import { describe, expect, it } from "vitest";
import { stepStatus, type Preparation } from "./preparation";
import { neighbours, preparationSteps, runIsStale } from "./progress";
import type { StepConfirmation } from "./workspace";

const confirmed = (step: StepConfirmation["step"], basis: string[], at: string): StepConfirmation => ({ step, basis, confirmed_by: "u1", confirmed_at: at });

describe("a confirmable step's status", () => {
  const basis = ["v1", "v2"];

  it("needs review when the rules resolved everything but nobody confirmed it", () => {
    expect(stepStatus({ unlocked: true, resolved: true, confirmation: null, basis })).toBe("review");
  });

  it("is to do when something still needs a choice", () => {
    expect(stepStatus({ unlocked: true, resolved: false, confirmation: null, basis })).toBe("todo");
  });

  it("is done once confirmed against today's newest file versions, in any order", () => {
    expect(stepStatus({ unlocked: true, resolved: true, confirmation: confirmed("columns", ["v2", "v1"], "2026-11-30T10:00:00Z"), basis })).toBe("done");
  });

  it("is redo when a new file version arrived since it was confirmed", () => {
    expect(stepStatus({ unlocked: true, resolved: true, confirmation: confirmed("columns", ["v1", "v0"], "2026-11-30T10:00:00Z"), basis })).toBe("redo");
  });

  it("is redo when the previous step was confirmed again after it", () => {
    const c = confirmed("accounts", basis, "2026-11-30T10:00:00Z");
    expect(stepStatus({ unlocked: true, resolved: true, confirmation: c, basis, previousConfirmedAt: "2026-11-30T11:00:00Z" })).toBe("redo");
    expect(stepStatus({ unlocked: true, resolved: true, confirmation: c, basis, previousConfirmedAt: "2026-11-30T09:00:00Z" })).toBe("done");
  });

  it("is locked until the previous step is done, unless it was confirmed before (then redo)", () => {
    expect(stepStatus({ unlocked: false, resolved: false, confirmation: null, basis })).toBe("locked");
    expect(stepStatus({ unlocked: false, resolved: false, confirmation: confirmed("accounts", basis, "2026-11-30T10:00:00Z"), basis })).toBe("redo");
  });
});

function prep(over: Partial<Record<"files" | "columns" | "accounts" | "classification", string>> = {}, basis = ["v1"], at = "2026-11-30T10:00:00Z"): Preparation {
  const step = (s: string, name: StepConfirmation["step"]) => ({ status: s as never, resolved: s !== "todo", confirmation: s === "done" ? confirmed(name, basis, at) : null });
  const columns = over.columns ?? "done";
  const accounts = over.accounts ?? "done";
  const classification = over.classification ?? "done";
  const files = (over.files ?? "done") as "done" | "todo";
  return {
    opening: "completed-engagement",
    slots: [],
    basis,
    files: { status: files },
    columns: { ...step(columns, "columns"), slots: [] },
    accounts: { ...step(accounts, "accounts"), rows: [], targets: [] },
    classification: { ...step(classification, "classification"), rows: [], problems: [] },
    ready: files === "done" && classification === "done",
  };
}

describe("the step bar", () => {
  it("keeps the run locked until every step is done", () => {
    const steps = preparationSteps(prep({ accounts: "review", classification: "locked" }), 0, null);
    expect(steps.find((s) => s.slug === "run")!.state).toBe("locked");
    expect(steps.find((s) => s.slug === "accounts")!.state).toBe("review");
  });

  it("asks for a run once everything is confirmed, and a re-run after a new file version", () => {
    expect(preparationSteps(prep(), 0, null).find((s) => s.slug === "run")!.state).toBe("todo");
    const run = { started_at: "2026-11-30T12:00:00Z", file_version_ids: ["v1"] };
    expect(preparationSteps(prep(), 1, run).find((s) => s.slug === "run")!.state).toBe("done");
    expect(runIsStale(prep({}, ["v2"]), run)).toBe(true);
  });

  it("marks the run for redoing when a step was confirmed after it started", () => {
    expect(runIsStale(prep({}, ["v1"], "2026-11-30T13:00:00Z"), { started_at: "2026-11-30T12:00:00Z", file_version_ids: ["v1"] })).toBe(true);
  });
});

describe("Previous and Next", () => {
  it("enables Next only when the step is done", () => {
    const steps = preparationSteps(prep({ columns: "review", accounts: "locked", classification: "locked" }), 0, null);
    expect(neighbours(steps, "files")).toMatchObject({ canAdvance: true, next: { slug: "columns" }, previous: { slug: "" } });
    expect(neighbours(steps, "columns")).toMatchObject({ canAdvance: false, next: { slug: "accounts" } });
  });

  it("leads from the run to the results once there is a run, even when it should be redone", () => {
    const run = { started_at: "2026-11-30T12:00:00Z", file_version_ids: ["v0"] };
    const steps = preparationSteps(prep(), 1, run);
    expect(steps.find((s) => s.slug === "run")!.state).toBe("redo");
    expect(neighbours(steps, "run")).toMatchObject({ canAdvance: true, next: { slug: "results" } });
    expect(neighbours(preparationSteps(prep(), 0, null), "run").canAdvance).toBe(false);
  });

  it("has no Previous on setup and no Next on the run history", () => {
    const steps = preparationSteps(prep(), 1, { started_at: "2026-11-30T12:00:00Z", file_version_ids: ["v1"] });
    expect(neighbours(steps, "").previous).toBeNull();
    expect(neighbours(steps, "history").next).toBeNull();
  });
});
