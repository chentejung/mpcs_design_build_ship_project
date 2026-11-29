import { describe, expect, it } from "vitest";
import type { StatementFigures } from "./types";
import { fixture, freshFixture, run } from "./test-support";

const SOFP = "Statement of financial position";
const PL = "Statement of profit or loss";
const SOCE = "Statement of changes in equity";

/** The clean client's statements as the client prepared them, after an edit to the presented figures. */
async function cleanWith(edit: (s: { current: StatementFigures; comparative: StatementFigures }) => void) {
  const f = await freshFixture("clean", { editClientStatements: edit });
  return run(f);
}

const pick = (r: Awaited<ReturnType<typeof run>>) =>
  r.statements.differences.map(({ check, kind, statement, lineItem, difference }) => ({ check, kind, statement, lineItem, difference }));

const transposedRevenue = { check: "face", kind: "statement-amount", statement: PL, lineItem: "Revenue", difference: -18000 };

describe("examineEngagement: comparing the client-prepared statements", () => {
  it("compares all four statements when nothing differs", async () => {
    const result = await run(await fixture("clean"));

    expect(new Set(result.statements.rows.map((r) => r.statement))).toEqual(new Set([SOFP, PL, SOCE, "Statement of cash flows"]));
    expect(result.statements.rows.find((r) => r.statement === PL && r.caption === "Revenue")).toMatchObject({ presented: 335980, rebuilt: 353980, comparative: 380000, auditedPriorYear: 380000 });
    expect(result.statements.unrecognisedCaptions).toEqual([]);
  });

  it("(a) catches a face figure that differs from the rebuilt figure", async () => {
    const result = await cleanWith(({ current }) => {
      current[SOFP].Inventories += 1000; // 30,000 presented as 31,000; the total stays right
    });

    expect(pick(result)).toEqual([{ check: "face", kind: "statement-amount", statement: SOFP, lineItem: "Inventories", difference: 1000 }, transposedRevenue]);
  });

  it("(b) catches a total that does not add up as presented", async () => {
    const result = await cleanWith(({ current }) => {
      current[SOFP]["Total assets"] += 1000;
    });

    expect(pick(result)).toEqual([{ check: "casting", kind: "statement-casting", statement: SOFP, lineItem: "Total assets", difference: 1000 }, transposedRevenue]);
  });

  it("(c) catches statements that disagree with each other", async () => {
    const result = await cleanWith(({ current }) => {
      current[SOCE]["Profit for the year"] += 1000;
      current[SOCE]["Total equity at 31 December"] += 1000;
    });

    expect(pick(result)).toEqual(
      expect.arrayContaining([
        { check: "cross-statement", kind: "statement-cross-statement", statement: SOCE, lineItem: "Profit for the year", difference: 1000 },
        { check: "cross-statement", kind: "statement-cross-statement", statement: SOCE, lineItem: "Total equity at 31 December", difference: 1000 },
      ]),
    );
  });

  it("(d) catches a comparative that differs from last year's audited figure", async () => {
    const result = await cleanWith(({ comparative }) => {
      comparative[SOFP].Inventories += 500;
      comparative[SOFP]["Total assets"] += 500;
    });

    expect(pick(result)).toEqual(
      expect.arrayContaining([{ check: "comparative", kind: "statement-comparative", statement: SOFP, lineItem: "Inventories", difference: 500 }]),
    );
    expect(pick(result).filter((d) => d.check !== "comparative")).toEqual([transposedRevenue]);
  });
});

describe("examineEngagement: presentation unit", () => {
  it("rounds rebuilt figures to thousands, then requires an exact match", async () => {
    const f = await fixture("clean", 1000);
    const result = await run(f);

    // 353,980 presented as 345 (thousands) instead of 354: the transposition, in currency units.
    expect(pick(result).filter((d) => d.check === "face")).toEqual([{ ...transposedRevenue, difference: -9000 }]);
    expect(f.answerKey.statementDifferences.map((d) => d.difference)).toEqual([-9000]);
    // Trade receivables of 36,580.95 rounds to 37 thousand and agrees.
    expect(result.statements.rows.find((r) => r.statement === SOFP && r.caption === "Trade receivables")).toMatchObject({ presented: 37000, rebuilt: 37000 });
  });

  it("flags a figure one unit away from the rounded rebuilt figure", async () => {
    const f = await freshFixture("clean", {
      presentationUnit: 1000,
      editClientStatements: ({ current }) => {
        current[SOFP]["Trade receivables"] -= 1; // 36 instead of 37 thousand
        current[SOFP]["Total assets"] -= 1;
      },
    });
    const result = await run(f);

    expect(pick(result).filter((d) => d.check === "face")).toEqual([
      { check: "face", kind: "statement-amount", statement: SOFP, lineItem: "Trade receivables", difference: -1000 },
      { ...transposedRevenue, difference: -9000 },
    ]);
  });
});
