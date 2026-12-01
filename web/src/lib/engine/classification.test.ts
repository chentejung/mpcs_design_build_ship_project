import { describe, expect, it } from "vitest";
import { fixture, refusal, run, shape } from "./test-support";

describe("examineEngagement: a suspense account at the year-end", () => {
  it("flags the messy client's suspense balance under the line it is presented in, ranked between clearly trivial and PM", async () => {
    const result = await run(await fixture("messy"));

    expect(result.judgementFlags.find((x) => x.kind === "suspense-balance")).toMatchObject({
      lineItem: "Trade and other payables",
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

describe("examineEngagement: classifying trade receivables journal lines", () => {
  it("shows a deferred line as Unclassified in the classifications, the rollforward and a judgement flag", async () => {
    const f = await fixture("messy");
    const [deferred] = f.answerKey.deferredLines;

    const result = await run(f);

    expect(result.classifications.find((c) => c.id === deferred.id)).toMatchObject({ category: "unclassified", by: "deferred", amount: 1250 });
    const gross = result.rollforwards.find((r) => r.title === "Gross trade receivables")!;
    expect(gross.rows.find((r) => r.label === "Unclassified")).toEqual({ label: "Unclassified", rebuilt: 1250, schedule: null });
    expect(result.judgementFlags.find((x) => x.kind === "unclassified-lines")).toMatchObject({ difference: 1250, restsOnUnclassified: true });
  });

  it("uses the auditor's confirmed category instead, which clears the credit sales difference", async () => {
    const f = await fixture("messy");
    const [deferred] = f.answerKey.deferredLines;

    const result = await run(f, { classifications: { [deferred.id]: { category: "credit-sale" } } });

    expect(result.classifications.find((c) => c.id === deferred.id)).toMatchObject({ category: "credit-sale", by: "auditor" });
    expect(result.differences.map(shape)).not.toContainEqual(expect.objectContaining({ movement: "Gross trade receivables: Credit sales" }));
    expect(result.judgementFlags.map((x) => x.kind)).not.toContain("unclassified-lines");
  });

  it("keeps the client's credit-sale claim visible when the auditor accepts the suggested reclassification", async () => {
    const f = await fixture("messy");
    const [deferred] = f.answerKey.deferredLines;

    const result = await run(f, { classifications: { [deferred.id]: { category: "reclassification" } } });
    const movements = result.differences.filter((d) => d.kind === "schedule-movement").map((d) => [d.movement, d.difference]);

    expect(result.classifications.find((c) => c.id === deferred.id)).toMatchObject({ category: "reclassification", by: "auditor" });
    expect(movements).toEqual(expect.arrayContaining([["Gross trade receivables: Credit sales", 1250], ["Gross trade receivables: Reclassifications", -1250]]));
    expect(result.differences.map((d) => d.kind)).not.toContain("cross-check-revenue");
    expect(result.judgementFlags.map((x) => x.kind)).not.toContain("unclassified-lines");
    expect(result.judgementFlags.find((x) => x.kind === "suspense-balance")).toMatchObject({ difference: -1250 });
  });

  it("raises a ranked judgement flag for a line classified from a confirmed AI suggestion", async () => {
    const f = await fixture("messy");
    const [deferred] = f.answerKey.deferredLines;

    const result = await run(f, { classifications: { [deferred.id]: { category: "credit-sale", aiSuggested: true } } });

    expect(result.classifications.find((c) => c.id === deferred.id)).toMatchObject({ by: "ai-confirmed" });
    expect(result.judgementFlags.find((x) => x.kind === "ai-classified-line")).toMatchObject({ difference: 1250, rank: "between" });
  });

  it("refuses the run while a line the rules can't place has neither a category nor a deferral", async () => {
    const f = await fixture("messy");
    const [deferred] = f.answerKey.deferredLines;

    const result = await refusal(f, { classifications: {} });

    expect(result.problems).toEqual([expect.objectContaining({ code: "unclassified-line", message: expect.stringContaining(deferred.id) })]);
  });
});
