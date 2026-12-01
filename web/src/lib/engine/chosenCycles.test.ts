import { describe, expect, it } from "vitest";
import { CYCLES, REVENUE_CYCLE } from "./catalogue";
import { fixture, refusal, run, shape } from "./test-support";

const ALL_BUT_REVENUE = CYCLES.map((c) => c.name).filter((c) => c !== REVENUE_CYCLE);
const REVENUE_LINES = ["Trade receivables", "Revenue", "Impairment loss on trade receivables"];

describe("examineEngagement: the cycles the auditor chose", () => {
  it("examines every cycle when none is named, the revenue cycle in depth", async () => {
    const f = await fixture("clean");
    const all = await run(f);
    const named = await run(f, { cycles: CYCLES.map((c) => c.name) });

    expect(named).toEqual(all);
    expect(all.coverage.filter((c) => c.cycle === REVENUE_CYCLE).map((c) => c.depth)).toEqual(["deep", "deep", "deep"]);
    expect(all.rollforwards.length).toBeGreaterThan(0);
  });

  it("gives the revenue cycle's lines the trial-balance check only when it is not chosen", async () => {
    const f = await fixture("clean");
    const result = await run(f, { cycles: ALL_BUT_REVENUE });

    expect(result.outcome).toBe("statements-examined");
    expect(result.coverage.filter((c) => c.cycle === REVENUE_CYCLE).map((c) => [c.lineItem, c.depth])).toEqual(REVENUE_LINES.map((l) => [l, "shallow"]));
    expect(result.shallowChecks.filter((s) => REVENUE_LINES.includes(s.lineItem)).map((s) => [s.lineItem, s.difference])).toEqual(REVENUE_LINES.map((l) => [l, 0]));
    expect([result.rollforwards, result.leadSchedules, result.classifications, result.provisionMatrix]).toEqual([[], [], [], null]);
    expect(result.notes).toEqual([expect.stringContaining("revenue cycle was not chosen")]);
    // The statements are still compared and presented in full.
    expect(result.statements.differences.map((d) => d.lineItem)).toEqual(["Revenue"]);
    expect(result.financialStatements!.status).toBe("audited");
  });

  it("does not require the revenue cycle's files when it is not chosen", async () => {
    const f = await fixture("clean");
    const { currentTb, journals, clientStatements } = f.files;

    const result = await run(f, { cycles: ALL_BUT_REVENUE, files: { currentTb, journals, clientStatements } });

    expect(result.outcome).toBe("statements-examined");
  });

  it("requires the revenue cycle's files when it is chosen", async () => {
    const f = await fixture("clean");
    const { currentTb, journals, clientStatements } = f.files;

    const result = await refusal(f, { cycles: [REVENUE_CYCLE], files: { currentTb, journals, clientStatements } });

    expect(result.problems.map((p) => [p.code, p.slot])).toEqual([
      ["missing-file", "agedListing"],
      ["missing-file", "arSchedule"],
      ["missing-file", "revenueSchedule"],
      ["missing-file", "provisionMatrix"],
    ]);
  });

  it("requires journal-line classifications only when the revenue cycle is chosen", async () => {
    const f = await fixture("messy");

    const chosen = await refusal(f, { classifications: {} });
    const unchosen = await run(f, { classifications: {}, cycles: ALL_BUT_REVENUE });

    expect(chosen.problems.map((p) => p.code)).toEqual(["unclassified-line"]);
    // Without the revenue cycle's checks only the late accrual's two lines differ, and the suspense balance is still flagged.
    expect(unchosen.outcome).toBe("stopped");
    expect(unchosen.differences.map(shape)).toEqual(f.answerKey.differences.filter((d) => d.kind === "shallow-rebuilt-vs-tb").map(shape));
    expect(unchosen.judgementFlags.map((x) => x.kind)).toEqual(["suspense-balance"]);
    expect(unchosen.financialStatements!.status).toBe("draft");
  });

  it("refuses a cycle the template does not have", async () => {
    const f = await fixture("clean");

    const result = await refusal(f, { cycles: ["Payroll cycle"] });

    expect(result.problems).toEqual([expect.objectContaining({ code: "settings", message: expect.stringContaining('"Payroll cycle" is not a cycle') })]);
  });
});
