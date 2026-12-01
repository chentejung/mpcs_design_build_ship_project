import { describe, expect, it } from "vitest";
import { analyseCashFlows, type Leg } from "./cashFlows";
import { LAYOUT, lineByName, STATEMENT_LINES, STATEMENTS_TEMPLATE } from "./catalogue";
import { matchPresented } from "./statementsComparison";
import { readStatements, type PresentedRow, type PresentedStatements } from "./statementsReader";
import type { StatementFigures } from "./types";
import { fixture, freshFixture, run } from "./test-support";

const SOFP = "Statement of financial position";
const PL = "Statement of profit or loss";
const SOCE = "Statement of changes in equity";
const SCF = "Statement of cash flows";

/** The clean client's statements as the client prepared them, after an edit to the presented figures. */
async function cleanWith(edit: (s: { current: StatementFigures; comparative: StatementFigures }) => void) {
  const f = await freshFixture("clean", { editClientStatements: edit });
  return run(f);
}

const pick = (r: Awaited<ReturnType<typeof run>>) =>
  r.statements.differences.map(({ check, kind, statement, lineItem, difference }) => ({ check, kind, statement, lineItem, difference }));

const transposedRevenue = { check: "face", kind: "statement-amount", statement: PL, lineItem: "Revenue", difference: -18000 };
const rowsOf = (r: Awaited<ReturnType<typeof run>>, statement: string) => r.statements.rows.filter((x) => x.statement === statement);

describe("the statements template (IAS 1, single entity)", () => {
  it("presents the four statements in the template's order, with their sections", async () => {
    const result = await run(await fixture("clean"));

    expect(result.statements.template).toEqual({ name: STATEMENTS_TEMPLATE.name, version: STATEMENTS_TEMPLATE.version });
    expect(rowsOf(result, SOFP).map((r) => [r.label, r.section])).toEqual([
      ["Property, plant and equipment", "Non-current assets"],
      ["Right-of-use assets", "Non-current assets"],
      ["Intangible assets", "Non-current assets"],
      ["Total non-current assets", "Non-current assets"],
      ["Inventories", "Current assets"],
      ["Trade and other receivables", "Current assets"],
      ["Cash and cash equivalents", "Current assets"],
      ["Total current assets", "Current assets"],
      ["Total assets", null],
      ["Share capital", "Equity"],
      ["Retained earnings", "Equity"],
      ["Total equity", "Equity"],
      ["Loans and borrowings", "Non-current liabilities"],
      ["Lease liabilities", "Non-current liabilities"],
      ["Deferred tax liabilities", "Non-current liabilities"],
      ["Total non-current liabilities", "Non-current liabilities"],
      ["Trade and other payables", "Current liabilities"],
      ["Loans and borrowings", "Current liabilities"],
      ["Lease liabilities", "Current liabilities"],
      ["Current tax liabilities", "Current liabilities"],
      ["Provisions", "Current liabilities"],
      ["Total current liabilities", "Current liabilities"],
      ["Total liabilities", null],
      ["Total equity and liabilities", null],
    ]);
    expect(rowsOf(result, PL).map((r) => r.caption)).toEqual([
      "Revenue",
      "Cost of sales",
      "Gross profit",
      "Other income",
      "Distribution costs",
      "Administrative expenses",
      "Impairment loss on trade receivables",
      "Operating profit",
      "Finance income",
      "Finance costs",
      "Net finance costs",
      "Profit before tax",
      "Income tax expense",
      "Profit for the year",
    ]);
    expect(rowsOf(result, SCF).map((r) => r.caption)).toEqual(LAYOUT[SCF].map((c) => c.key));
  });

  it("keeps a caption that appears twice distinct by its key", async () => {
    const result = await run(await fixture("clean"));
    const loans = rowsOf(result, SOFP).filter((r) => r.label === "Loans and borrowings");

    expect(loans.map((r) => [r.caption, r.presented])).toEqual([
      ["Loans and borrowings (non-current)", 34000],
      ["Loans and borrowings (current)", 14000],
    ]);
  });

  it("rebuilds a statement of financial position that balances", async () => {
    const result = await run(await fixture("clean"));
    const rebuilt = (caption: string) => rowsOf(result, SOFP).find((r) => r.caption === caption)!.rebuilt;

    expect(rebuilt("Total assets")).toBe(232644);
    expect(rebuilt("Total equity and liabilities")).toBe(232644);
  });

  it("puts every statement line in one of the cycles, the revenue cycle holding exactly the deep line items", () => {
    expect(STATEMENT_LINES.filter((l) => l.cycle === "Revenue cycle").map((l) => l.name)).toEqual(["Trade receivables", "Revenue", "Impairment loss on trade receivables"]);
    expect(lineByName("Impairment losses on trade receivables")?.name).toBe("Impairment loss on trade receivables");
  });
});

describe("examineEngagement: comparing the client-prepared statements", () => {
  it("compares all four statements when nothing differs", async () => {
    const result = await run(await fixture("clean"));

    expect(new Set(result.statements.rows.map((r) => r.statement))).toEqual(new Set([SOFP, PL, SOCE, SCF]));
    expect(result.statements.rows.find((r) => r.statement === PL && r.caption === "Revenue")).toMatchObject({ presented: 335980, rebuilt: 353980, comparative: 318950, auditedPriorYear: 318950 });
    expect(result.statements.unrecognisedCaptions).toEqual([]);
    expect(result.notes).toEqual([]);
  });

  it("(a) catches a face figure that differs from the rebuilt figure", async () => {
    const result = await cleanWith(({ current }) => {
      current[SOFP].Inventories += 1000; // 34,000 presented as 35,000; the total stays right
    });

    expect(pick(result)).toEqual([{ check: "face", kind: "statement-amount", statement: SOFP, lineItem: "Inventories", difference: 1000 }, transposedRevenue]);
  });

  it("(a) tells the current portion of a repeated caption from the non-current one", async () => {
    const result = await cleanWith(({ current }) => {
      current[SOFP]["Lease liabilities (current)"] += 700;
      current[SOFP]["Lease liabilities (non-current)"] -= 700; // reclassified wrongly; the totals move with them
      current[SOFP]["Total current liabilities"] += 700;
      current[SOFP]["Total non-current liabilities"] -= 700;
    });

    expect(pick(result)).toEqual([
      { check: "face", kind: "statement-amount", statement: SOFP, lineItem: "Lease liabilities (non-current)", difference: -700 },
      { check: "face", kind: "statement-amount", statement: SOFP, lineItem: "Lease liabilities (current)", difference: 700 },
      transposedRevenue,
    ]);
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
      current[SOCE]["Balance at 31 December"] += 1000;
    });

    expect(pick(result)).toEqual(
      expect.arrayContaining([
        { check: "cross-statement", kind: "statement-cross-statement", statement: SOCE, lineItem: "Profit for the year", difference: 1000 },
        { check: "cross-statement", kind: "statement-cross-statement", statement: SOCE, lineItem: "Balance at 31 December", difference: 1000 },
      ]),
    );
  });

  it("(c) catches closing cash on the statement of cash flows that disagrees with the statement of financial position", async () => {
    const result = await cleanWith(({ current }) => {
      current[SCF]["Dividends paid"] -= 500;
      current[SCF]["Net cash from (used in) financing activities"] -= 500;
      current[SCF]["Net increase (decrease) in cash and cash equivalents"] -= 500;
      current[SCF]["Cash and cash equivalents at 31 December"] -= 500;
    });

    expect(pick(result)).toEqual([
      transposedRevenue,
      { check: "face", kind: "statement-amount", statement: SCF, lineItem: "Dividends paid", difference: -500 },
      { check: "cross-statement", kind: "statement-cross-statement", statement: SCF, lineItem: "Cash and cash equivalents at 31 December", difference: -500 },
    ]);
  });

  it("(d) catches a comparative that differs from last year's audited figure", async () => {
    const result = await cleanWith(({ comparative }) => {
      comparative[SOFP].Inventories += 500;
      comparative[SOFP]["Total current assets"] += 500;
      comparative[SOFP]["Total assets"] += 500;
    });

    expect(pick(result)).toEqual(
      expect.arrayContaining([{ check: "comparative", kind: "statement-comparative", statement: SOFP, lineItem: "Inventories", difference: 500 }]),
    );
    expect(pick(result).filter((d) => d.check !== "comparative")).toEqual([transposedRevenue]);
  });
});

describe("the statement of changes in equity", () => {
  it("reads the columnar layout: one column per component, one block of rows per year", async () => {
    const f = await fixture("clean");
    const read = await readStatements(f.files.clientStatements!, { current: 2026, comparative: 2025 });
    const row = (caption: string, column: string | null) => read.statements![SOCE].find((r) => r.caption === caption && r.column === column);

    expect(row("Balance at 1 January", "Share capital")).toMatchObject({ current: 50000, comparative: 50000 });
    expect(row("Issue of share capital", "Share capital")).toMatchObject({ current: 10000, comparative: null });
    expect(row("Dividends", "Retained earnings")).toMatchObject({ current: -8000, comparative: -6000 });
    expect(row("Balance at 31 December", null)).toMatchObject({ current: 127821, comparative: 94445 });
  });

  it("rebuilds each column from the equity accounts and agrees with the clean client's", async () => {
    const result = await run(await fixture("clean"));
    const soce = Object.fromEntries(rowsOf(result, SOCE).map((r) => [r.caption, [r.presented, r.rebuilt]]));

    expect(soce["Balance at 1 January (Retained earnings)"]).toEqual([44445, 44445]);
    expect(soce["Profit for the year (Retained earnings)"]).toEqual([31376, 31376]);
    expect(soce["Dividends (Retained earnings)"]).toEqual([-8000, -8000]);
    expect(soce["Balance at 31 December (Retained earnings)"]).toEqual([67821, 67821]);
    expect(soce["Balance at 31 December (Share capital)"]).toEqual([60000, 60000]);
  });

  it("(b) catches a column that does not cast down, and a total column that does not cast across", async () => {
    const result = await cleanWith(({ current }) => {
      current[SOCE]["Balance at 31 December (Retained earnings)"] += 300;
      current[SOCE].Dividends += 200;
    });

    expect(pick(result)).toEqual([
      transposedRevenue,
      { check: "casting", kind: "statement-casting", statement: SOCE, lineItem: "Dividends", difference: 200 },
      { check: "casting", kind: "statement-casting", statement: SOCE, lineItem: "Balance at 31 December (Retained earnings)", difference: 300 },
    ]);
  });

  it("still accepts the total only, in two year columns, leaving the component columns unexamined", async () => {
    const f = await freshFixture("clean", { equityLayout: "years" });
    const result = await run(f);

    expect(pick(result)).toEqual([transposedRevenue]);
    expect(rowsOf(result, SOCE).find((r) => r.caption === "Balance at 31 December")).toMatchObject({ presented: 127821, rebuilt: 127821 });
    expect(rowsOf(result, SOCE).find((r) => r.caption === "Dividends (Retained earnings)")).toMatchObject({ presented: null, rebuilt: -8000 });
  });
});

describe("the statement of cash flows", () => {
  it("rebuilds every caption from the journals, reconciling to cash, and agrees with the clean client's", async () => {
    const result = await run(await fixture("clean"));
    const scf = rowsOf(result, SCF);

    expect(scf.filter((r) => r.presented !== (r.rebuilt === 0 ? null : r.rebuilt)).map((r) => r.caption)).toEqual([]);
    expect(Object.fromEntries(scf.map((r) => [r.caption, r.rebuilt]))).toMatchObject({
      "Acquisition of property, plant and equipment": -30000,
      "Acquisition of intangible assets": -5000,
      "Proceeds from issue of share capital": 10000,
      "Proceeds from loans and borrowings": 20000,
      "Repayment of borrowings": -12000,
      "Dividends paid": -8000,
      "Cash and cash equivalents at 1 January": 64190,
      "Cash and cash equivalents at 31 December": 72307,
    });
    expect(scf.find((r) => r.caption === "Cash and cash equivalents at 31 December")!.rebuilt).toBe(rowsOf(result, SOFP).find((r) => r.caption === "Cash and cash equivalents")!.rebuilt);
  });

  const flowOf = (line: string) => lineByName(line)?.flow ?? null;
  const entry = (...legs: [string, number][]): Leg[] => legs.map(([line, amount]) => ({ line, amount }));

  it("attributes each entry's cash to the lines of its other legs", () => {
    const flows = analyseCashFlows(
      [
        entry(["Lease liabilities (current)", 800], ["Finance costs", 200], ["Cash and cash equivalents", -1000]),
        entry(["Cash and cash equivalents", 5000], ["Loans and borrowings (non-current)", -5000]),
        entry(["Loans and borrowings (current)", 1000], ["Cash and cash equivalents", -1000]),
      ],
      flowOf,
    );

    expect([flows.direct("leases"), flows.direct("interest-paid"), flows.inflows("borrowings"), flows.outflows("borrowings")]).toEqual([-800, -200, 5000, -1000]);
  });

  it("adds back non-cash charges against assets, and leaves out working-capital legs offset by other lines", () => {
    const flows = analyseCashFlows(
      [
        entry(["Administrative expenses", 900], [lineByName("Property, plant and equipment")!.name, -900]),
        entry(["Administrative expenses", 300], ["Intangible assets", -300]),
        // Interest accrued, not paid: it is not a working-capital movement of the operating cycle.
        entry(["Finance costs", 150], ["Trade and other payables", -150]),
        // Dr Trade receivables / Cr Revenue is operating on both sides: nothing to adjust.
        entry(["Trade receivables", 1000], ["Revenue", -1000]),
      ],
      flowOf,
    );

    expect([flows.depreciation, flows.amortisation, flows.excluded("Trade and other payables"), flows.excluded("Trade receivables"), flows.unexplained]).toEqual([900, 300, -150, 0, 0]);
  });

  it("reports an operating amount no caption explains", () => {
    // An equity-settled share-based payment: Dr staff costs, Cr share capital.
    const flows = analyseCashFlows([entry(["Administrative expenses", 400], ["Share capital", -400])], flowOf);

    expect(flows.unexplained).toBe(400);
  });
});

describe("section-aware caption matching", () => {
  const row = (caption: string, section: string | null, current: number): PresentedRow => ({ caption, section, column: null, current, comparative: null });
  const sofp = (rows: PresentedRow[]) => ({ [SOFP]: rows, [PL]: [], [SOCE]: [], [SCF]: [] }) as PresentedStatements;
  const keys = (rows: PresentedRow[]) => Object.fromEntries([...matchPresented(sofp(rows), SOFP).matched].map(([k, r]) => [k, r.current]));

  it("matches a repeated caption by the section heading above it, whatever order the client presents them in", () => {
    expect(keys([row("Trade and other payables", "Current liabilities", 1), row("Loans and borrowings", "Current liabilities", 2), row("Loans and borrowings", "Non-current liabilities", 3)])).toEqual({
      "Trade and other payables": 1,
      "Loans and borrowings (current)": 2,
      "Loans and borrowings (non-current)": 3,
    });
  });

  it("tolerates punctuation and case in section headings and captions", () => {
    expect(keys([row("LOANS AND BORROWINGS", "Non current liabilities", 3), row("loans and borrowings", "Current liabilities:", 2)])).toEqual({
      "Loans and borrowings (non-current)": 3,
      "Loans and borrowings (current)": 2,
    });
  });

  it("falls back to the template's order when there are no section headings", () => {
    expect(keys([row("Loans and borrowings", null, 3), row("Loans and borrowings", null, 2)])).toEqual({ "Loans and borrowings (non-current)": 3, "Loans and borrowings (current)": 2 });
  });

  it("leaves the non-current caption unpresented when only the current one is shown under its heading", () => {
    const { matched, unmatched } = matchPresented(sofp([row("Lease liabilities", "Current liabilities", 5)]), SOFP);

    expect([...matched.keys()]).toEqual(["Lease liabilities (current)"]);
    expect(unmatched).toEqual([]);
  });

  it("reads the section headings of the client's Word file", async () => {
    const f = await fixture("clean");
    const read = await readStatements(f.files.clientStatements!, { current: 2026, comparative: 2025 });

    expect(read.statements![SOFP].filter((r) => r.caption === "Loans and borrowings").map((r) => [r.section, r.current])).toEqual([
      ["Non-current liabilities", 34000],
      ["Current liabilities", 14000],
    ]);
  });
});

describe("examineEngagement: presentation unit", () => {
  it("rounds rebuilt figures to thousands, then requires an exact match", async () => {
    const f = await fixture("clean", 1000);
    const result = await run(f);

    // 353,980 presented as 345 (thousands) instead of 354: the transposition, in currency units.
    expect(pick(result).filter((d) => d.check === "face")).toEqual([{ ...transposedRevenue, difference: -9000 }]);
    expect(f.answerKey.statementDifferences.map((d) => d.difference)).toEqual([-9000]);
    // Trade and other receivables of 41,221 (trade receivables net of the loss allowance 36,580.95,
    // other receivables 2,000, prepayments 2,640) rounds to 41 thousand and agrees.
    expect(result.statements.rows.find((r) => r.statement === SOFP && r.caption === "Trade and other receivables")).toMatchObject({ presented: 41000, rebuilt: 41000 });
  });

  it("flags a figure one unit away from the rounded rebuilt figure", async () => {
    const f = await freshFixture("clean", {
      presentationUnit: 1000,
      editClientStatements: ({ current }) => {
        current[SOFP]["Trade and other receivables"] -= 1; // 40 instead of 41 thousand
        current[SOFP]["Total current assets"] -= 1;
        current[SOFP]["Total assets"] -= 1;
      },
    });
    const result = await run(f);

    expect(pick(result).filter((d) => d.check === "face")).toEqual([
      { check: "face", kind: "statement-amount", statement: SOFP, lineItem: "Trade and other receivables", difference: -1000 },
      { ...transposedRevenue, difference: -9000 },
    ]);
  });
});
