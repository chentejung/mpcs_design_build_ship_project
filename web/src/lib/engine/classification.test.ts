import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { editWorkbook, fixture, run, shape } from "./test-support";
import type { RunResult } from "./types";

describe("examineEngagement: a suspense account at the year-end", () => {
  it("flags the messy client's suspense balance under the line it is presented in, ranked between clearly trivial and PM", async () => {
    const result = await run(await fixture("messy"));

    expect(result.judgementFlags.find((x) => x.kind === "suspense-balance")).toMatchObject({
      lineItem: "Other payables",
      difference: -1250,
      rank: "between",
      description: expect.stringContaining("not cleared at the year-end: credit balance of 1250"),
    });
  });

  it("raises nothing when the suspense account is clear", async () => {
    const result = await run(await fixture("clean"));

    expect(result.judgementFlags.map((x) => x.kind)).not.toContain("suspense-balance");
  });
});

describe("examineEngagement: trade receivables from the client's schedule", () => {
  const scheduleVsTb = (r: RunResult, movement: string) => r.differences.find((d) => d.kind === "schedule-vs-tb" && d.movement === movement);

  it("works out 1100 and 1150 from last year's audited closing plus the schedule's debits less its credits, agreeing to the TB", async () => {
    const result = await run(await fixture("clean"));

    const gross = result.rollforwards.find((r) => r.title === "Gross trade receivables")!;
    const allowance = result.rollforwards.find((r) => r.title === "Loss allowance")!;
    expect(gross).toMatchObject({ basis: "schedule", closingRebuilt: 43000, closingTb: 43000 });
    expect(gross.rows.map((r) => r.label)).toEqual(["Opening balance (last year's audited)", "Add: debits", "Less: credits", "Closing balance per the schedule"]);
    expect(gross.rows[0].rebuilt + gross.rows[1].rebuilt - gross.rows[2].rebuilt).toBeCloseTo(43000, 2);
    expect(allowance).toMatchObject({ basis: "schedule", closingRebuilt: 6419.05, closingTb: 6419.05 });
    expect(result.differences.map((d) => d.kind)).not.toContain("schedule-vs-tb");
  });

  it("names the receipt in the journal export that the schedule leaves out, and says it explains the whole difference", async () => {
    const f = await fixture("messy");
    const result = await run(f);

    const d = scheduleVsTb(result, "Gross trade receivables")!;
    expect(d.difference).toBe(5490);
    expect(d.reconciliation).toMatchObject({ scheduleOnly: [], amountDiffers: [], explained: 5490, unexplained: 0 });
    expect(d.reconciliation!.journalOnly).toEqual([expect.objectContaining({ account: "1100", amount: -5490, description: expect.stringContaining("Receipt INV-1033") })]);
  });

  it("says no journal line explains it when the TB holds what neither the schedule nor the journal export carries", async () => {
    const result = await run(await fixture("group"));

    const d = scheduleVsTb(result, "Gross trade receivables")!;
    expect(d.difference).toBe(-4430);
    expect(d.reconciliation).toEqual({ journalOnly: [], scheduleOnly: [], amountDiffers: [], explained: 0, unexplained: -4430 });
  });

  it("pairs a line whose amount differs, and lists a line only the schedule has, on the loss allowance too", async () => {
    const f = await fixture("clean");
    const arSchedule = editWorkbook(f.files.arSchedule!, (wb) => {
      const ws = wb.Sheets["Journal lines"];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null });
      const charge = rows.findIndex((r) => r[2] === "1150" && String(r[4]).startsWith("Year-end loss allowance"));
      ws[`G${charge + 1}`] = { t: "n", v: 6119.05 }; // credit typed 100 too high
      XLSX.utils.sheet_add_aoa(ws, [["JE9999", "2026-12-31", "1150", "Loss allowance on trade receivables", "Manual top-up", null, 50]], { origin: -1 });
    });

    const result = await run(f, { files: { ...f.files, arSchedule } });

    const d = scheduleVsTb(result, "Loss allowance")!;
    expect(d.difference).toBe(150);
    expect(d.reconciliation!.amountDiffers).toEqual([expect.objectContaining({ account: "1150", journal: -6019.05, schedule: -6119.05 })]);
    expect(d.reconciliation!.scheduleOnly).toEqual([expect.objectContaining({ entry: "JE9999", amount: -50 })]);
    expect(d.reconciliation).toMatchObject({ journalOnly: [], explained: 150, unexplained: 0 });
  });

  it("runs without any journal-line classification", async () => {
    const f = await fixture("messy");

    const result = await run(f, { classifications: {} });

    expect(result.outcome).toBe("stopped");
    expect(result.differences.map(shape)).toEqual(expect.arrayContaining(f.answerKey.differences.map(shape)));
  });

  it("still records a category the command-line flow confirmed, and flags one confirmed from an AI suggestion", async () => {
    const f = await fixture("messy");
    const [deferred] = f.answerKey.deferredLines;

    const confirmed = await run(f, { classifications: { [deferred.id]: { category: "credit-sale" } } });
    const fromAi = await run(f, { classifications: { [deferred.id]: { category: "credit-sale", aiSuggested: true } } });

    expect(confirmed.classifications.find((c) => c.id === deferred.id)).toMatchObject({ category: "credit-sale", by: "auditor" });
    expect(fromAi.judgementFlags.find((x) => x.kind === "ai-classified-line")).toMatchObject({ difference: 1250, rank: "between" });
  });
});
