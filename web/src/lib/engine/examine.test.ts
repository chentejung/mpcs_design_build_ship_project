import { describe, expect, it } from "vitest";
import { fixture, refusal, run, shape } from "./test-support";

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
