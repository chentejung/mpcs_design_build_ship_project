import { describe, expect, it } from "vitest";
import { SLOT_TEMPLATES } from "@/lib/engine";
import { fixture, run } from "@/lib/engine/test-support";
import { CYCLE_LIST, cycleBySlug, depthLabel, groupByCycle } from "./cycles";
import { acceptAttribute, MAX_UPLOAD_BYTES, uploadProblem } from "./uploads";

describe("the cycles adapter", () => {
  it("lists the revenue cycle first, examined in depth, and every other cycle with the shallow checks", () => {
    expect(CYCLE_LIST[0]).toEqual({ name: "Revenue cycle", deep: true, slug: "revenue-cycle" });
    expect(CYCLE_LIST.filter((c) => c.deep).map((c) => c.name)).toEqual(["Revenue cycle"]);
    expect(depthLabel(CYCLE_LIST[0])).toBe("In-depth examination");
    expect(depthLabel(CYCLE_LIST[1])).toBe("Trial balance and change analysis checks");
    expect(cycleBySlug("revenue-cycle")?.name).toBe("Revenue cycle");
    expect(cycleBySlug("nope")).toBeNull();
  });

  it("names a cycle for every revenue file the Files page lists under it", () => {
    const cycleFiles = Object.values(SLOT_TEMPLATES).filter((t) => t.cycle);
    expect(cycleFiles.every((t) => CYCLE_LIST.some((c) => c.name === t.cycle))).toBe(true);
  });
});

describe("grouping a run's results by cycle", () => {
  it("puts the messy client's differences, flags and receivables detail in their cycles, losing none", async () => {
    const result = await run(await fixture("messy"));
    const { cycles, engagementWide } = groupByCycle(result);
    const revenue = cycles.find((c) => c.cycle.name === "Revenue cycle")!;

    const counted = cycles.reduce((n, c) => n + c.differences.length, 0) + engagementWide.differences.length;
    expect(counted).toBe(result.differences.length);
    expect(cycles.reduce((n, c) => n + c.judgementFlags.length, 0) + engagementWide.judgementFlags.length).toBe(result.judgementFlags.length);
    expect(revenue.lineItems).toEqual(expect.arrayContaining(["Trade receivables", "Revenue", "Impairment loss on trade receivables"]));
    expect(revenue.rollforwards.length).toBeGreaterThan(0);
    expect(revenue.classifications).toEqual(result.classifications);
    expect(cycles.filter((c) => !c.cycle.deep).every((c) => c.classifications.length === 0 && c.provisionMatrix === null)).toBe(true);
    expect(cycles.flatMap((c) => c.fluctuations)).toHaveLength(result.fluctuations.length);
  });

  it("puts the messy client's late accrual in the cycles of the two lines it hit", async () => {
    const result = await run(await fixture("messy"));
    const { cycles } = groupByCycle(result);
    const lineItemsWithDifferences = (name: string) => cycles.find((c) => c.cycle.name === name)!.differences.map((d) => d.lineItem);

    expect(lineItemsWithDifferences("Purchases and payables cycle")).toContain("Trade and other payables");
    expect(lineItemsWithDifferences("Overheads cycle")).toContain("Administrative expenses");
  });

  it("gives the other cycles their trial balance checks", async () => {
    const result = await run(await fixture("clean"));
    const { cycles } = groupByCycle(result);
    const shallow = cycles.filter((c) => !c.cycle.deep).flatMap((c) => c.shallowChecks);
    expect(shallow).toHaveLength(result.shallowChecks.length);
  });
});

describe("upload checks", () => {
  const additional = SLOT_TEMPLATES.additional;

  it("accepts spreadsheets, Word documents and PDFs as additional resources, several at once", () => {
    expect(acceptAttribute(additional)).toBe(".xlsx,.docx,.pdf");
    expect(uploadProblem(additional, [{ name: "minutes.pdf", size: 10 }, { name: "contract.DOCX", size: 10 }, { name: "notes.xlsx", size: 10 }])).toBeNull();
    expect(uploadProblem(additional, [{ name: "photo.png", size: 10 }])).toBe("photo.png isn't a .xlsx, .docx or .pdf file.");
  });

  it("keeps the examined slots to their one format", () => {
    expect(uploadProblem(SLOT_TEMPLATES.currentTb, [{ name: "tb.pdf", size: 10 }])).toBe("tb.pdf isn't a .xlsx file.");
    expect(uploadProblem(SLOT_TEMPLATES.currentTb, [{ name: "a.xlsx", size: 1 }, { name: "b.xlsx", size: 1 }])).toBe("Current trial balance takes one file.");
  });

  it("refuses an empty choice and anything over 4 MB, in English", () => {
    expect(uploadProblem(additional, [])).toBe("Choose a file first.");
    expect(uploadProblem(additional, [{ name: "big.pdf", size: MAX_UPLOAD_BYTES + 1 }])).toMatch(/at most 4 MB/);
  });
});
