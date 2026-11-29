import { describe, expect, it } from "vitest";
import { cellOf, editWorkbook, fixture, refusal, run, shape } from "./test-support";

describe("examineEngagement: the answer keys", () => {
  it("examines the clean client's statements and finds exactly the transposed Revenue figure", async () => {
    const f = await fixture("clean");
    const result = await run(f);

    expect(result.outcome).toBe("statements-examined");
    expect(result.differences).toEqual([]);
    expect(result.judgementFlags).toEqual([]);
    expect(result.statements.examined).toBe(true);
    expect(result.statements.differences.map(({ kind, statement, lineItem, difference }) => ({ kind, statement, lineItem, difference }))).toEqual(
      f.answerKey.statementDifferences.map(({ kind, statement, lineItem, difference }) => ({ kind, statement, lineItem, difference })),
    );
    expect(result.statements.differences[0].difference).toBe(-18000);
  });

  it("stops the messy client and lists every expected difference, and nothing else", async () => {
    const f = await fixture("messy");
    const result = await run(f);

    expect(result.outcome).toBe("stopped");
    expect(result.differences.map(shape)).toEqual(expect.arrayContaining(f.answerKey.differences.map(shape)));
    expect(result.differences).toHaveLength(f.answerKey.differences.length);
    expect(result.statements).toMatchObject({ examined: false, differences: [] });
  });

  it("raises the messy client's judgement flags, and nothing else", async () => {
    const f = await fixture("messy");
    const result = await run(f);

    expect(result.judgementFlags.map(shape)).toEqual(expect.arrayContaining(f.answerKey.judgementFlags.map(shape)));
    expect(result.judgementFlags).toHaveLength(f.answerKey.judgementFlags.length);
  });
});

describe("examineEngagement: refusing a run whose preparation is incomplete", () => {
  it("refuses when a TB account is unmapped, naming the account, without examining anything", async () => {
    const f = await fixture("clean");
    const accountMap = { ...f.accountMap };
    delete accountMap["2900"];

    const result = await refusal(f, { accountMap });

    expect(result.problems).toEqual([expect.objectContaining({ code: "unmapped-account", message: expect.stringContaining("2900 Suspense") })]);
    expect("differences" in result).toBe(false);
  });
});

describe("examineEngagement: the stop rule is exact", () => {
  it("stops on a 0.01 difference between the aged listing and the trial balance", async () => {
    const f = await fixture("clean");
    const agedListing = editWorkbook(f.files.agedListing!, (wb) => {
      wb.Sheets["Aged listing"]["E2"].v += 0.01;
    });

    const result = await run(f, { files: { ...f.files, agedListing } });

    expect(result.outcome).toBe("stopped");
    expect(result.differences.map(shape)).toEqual([{ kind: "listing-vs-tb", lineItem: "Trade receivables", movement: "Gross trade receivables", difference: 0.01 }]);
    expect(result.statements.examined).toBe(false);
  });

  it("stops on a difference below clearly trivial: clearly trivial never lets a difference pass", async () => {
    const f = await fixture("clean");
    expect(f.settings.clearlyTrivial).toBe(750);
    const revenueSchedule = editWorkbook(f.files.revenueSchedule!, (wb) => {
      const ws = wb.Sheets["Rollforward"];
      ws[cellOf(ws, "Credit sales", "B")].v += 500;
      ws[cellOf(ws, "Closing balance", "B")].v += 500;
    });

    const result = await run(f, { files: { ...f.files, revenueSchedule } });

    expect(result.outcome).toBe("stopped");
    expect(result.differences.map(shape)).toEqual([
      { kind: "schedule-movement", lineItem: "Revenue", movement: "Credit sales", difference: 500 },
      { kind: "rebuilt-vs-schedule", lineItem: "Revenue", movement: null, difference: 500 },
      { kind: "schedule-vs-tb", lineItem: "Revenue", movement: null, difference: 500 },
    ]);
  });

  it("never stops on a fluctuation, however large", async () => {
    const f = await fixture("clean");

    const result = await run(f, { settings: { ...f.settings, fluctuationPercent: 0, fluctuationAmount: 0 } });

    expect(result.outcome).toBe("statements-examined");
    expect(result.differences).toEqual([]);
    expect(result.fluctuations.find((x) => x.lineItem === "Cash and cash equivalents")).toMatchObject({ priorYear: 40000, needsExplanation: true });
    expect(result.fluctuations.find((x) => x.lineItem === "Inventories")).toMatchObject({ priorYear: 30000, currentYear: 30000, change: 0, needsExplanation: false });
  });

  it("needs an explanation only for a fluctuation exceeding both the percentage and the amount threshold", async () => {
    const f = await fixture("clean");
    const cash = async (fluctuationPercent: number, fluctuationAmount: number) =>
      (await run(f, { settings: { ...f.settings, fluctuationPercent, fluctuationAmount } })).fluctuations.find((x) => x.lineItem === "Cash and cash equivalents")!;

    // Cash rose from 40,000: by more than 100% and by more than 50,000.
    expect((await cash(100, 50000)).needsExplanation).toBe(true);
    expect((await cash(1000, 50000)).needsExplanation).toBe(false);
    expect((await cash(100, 500000)).needsExplanation).toBe(false);
  });
});

describe("examineEngagement: thresholds only rank judgement flags", () => {
  it("re-ranks the judgement flags when the thresholds change, leaving every difference and the earlier result unchanged", async () => {
    const f = await fixture("messy");
    const first = await run(f);
    const firstSnapshot = JSON.stringify(first);

    const second = await run(f, { settings: { ...f.settings, performanceMateriality: 1000, clearlyTrivial: 100 } });

    expect(second.outcome).toBe(first.outcome);
    expect(second.differences).toEqual(first.differences);
    const ranks = (r: typeof first) => Object.fromEntries(r.judgementFlags.map((x) => [x.kind, x.rank]));
    expect(ranks(first)).toEqual({
      "unclassified-lines": "between",
      "credit-balances": "clearly-trivial",
      "matrix-bucket-gross": "between",
      "allowance-vs-matrix": "between",
      "ageing-accuracy": "between",
    });
    expect(ranks(second)).toEqual({
      "unclassified-lines": "above-pm",
      "credit-balances": "between",
      "matrix-bucket-gross": "above-pm",
      "allowance-vs-matrix": "between",
      "ageing-accuracy": "above-pm",
    });
    const keyed = (r: typeof first) => r.judgementFlags.map((x) => `${x.key}=${x.difference}`).sort();
    expect(keyed(second)).toEqual(keyed(first));
    expect(second.judgementFlags.map((x) => x.kind).slice(0, 3)).toEqual(["matrix-bucket-gross", "ageing-accuracy", "unclassified-lines"]);
    expect(JSON.stringify(first)).toBe(firstSnapshot);
    expect(second.settings.performanceMateriality).toBe(1000);
  });
});
