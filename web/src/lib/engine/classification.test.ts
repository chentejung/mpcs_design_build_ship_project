import { describe, expect, it } from "vitest";
import { fixture, refusal, run, shape } from "./test-support";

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
