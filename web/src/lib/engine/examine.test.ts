import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { CYCLES, STATEMENT_LINES } from "./catalogue";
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

  it("refuses while opening balances are pending", async () => {
    const f = await fixture("clean");

    const result = await refusal(f, { prior: null });

    expect(result.problems).toEqual([expect.objectContaining({ code: "opening-balances-pending" })]);
  });

  it("refuses when a required file is missing, naming the slot", async () => {
    const f = await fixture("clean");

    const result = await refusal(f, { files: { ...f.files, agedListing: undefined } });

    expect(result.problems).toEqual([expect.objectContaining({ slot: "agedListing", code: "missing-file" })]);
  });

  it("refuses a file that does not fit its schedule template, naming the missing field", async () => {
    const f = await fixture("clean");
    const journals = [
      editWorkbook(f.files.journals![0], (wb) => {
        wb.Sheets["Journal lines"]["A1"].v = "Entry no.";
      }),
    ];

    const result = await refusal(f, { files: { ...f.files, journals } });

    expect(result.problems).toEqual([expect.objectContaining({ slot: "journals", code: "template", message: expect.stringContaining('"Entry number"') })]);
  });

  it("refuses a journal export that misses a month", async () => {
    const f = await fixture("messy");
    const journals = f.files.journals!.filter((j) => j.name !== "journals-2026-07.xlsx");

    const result = await refusal(f, { files: { ...f.files, journals } });

    expect(result.problems).toEqual([expect.objectContaining({ code: "journal-months", message: expect.stringContaining("2026-07") })]);
  });

  it("refuses a trade receivables account without its component", async () => {
    const f = await fixture("clean");

    const result = await refusal(f, { accountMap: { ...f.accountMap, "1150": { lineItem: "Trade receivables" } } });

    expect(result.problems).toEqual([expect.objectContaining({ code: "missing-component", message: expect.stringContaining("1150") })]);
  });
});

describe("examineEngagement: required cycle files", () => {
  it("refuses a run when the line-item schedules or provision matrix are missing, naming each one", async () => {
    const f = await fixture("clean");
    const files = { ...f.files, arSchedule: undefined, revenueSchedule: undefined, provisionMatrix: undefined };

    const result = await refusal(f, { files });

    expect(result.problems.filter((p) => p.code === "missing-file").map((p) => p.slot).sort()).toEqual(["arSchedule", "provisionMatrix", "revenueSchedule"]);
  });
});

describe("examineEngagement: journal-entry tests", () => {
  it("flags a revenue entry posted in the last week as a judgement, without stopping the run", async () => {
    const f = await fixture("clean");
    const journals = [
      editWorkbook(f.files.journals![0], (wb) => {
        const ws = wb.Sheets["Journal lines"];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
        rows.forEach((r, i) => {
          if (r[4] === "Cash sales 12/2026") ws[`B${i + 1}`].v = "2026-12-29";
        });
      }),
    ];

    const result = await run(f, { files: { ...f.files, journals } });

    expect(result.outcome).toBe("statements-examined");
    expect(result.judgementFlags).toEqual([expect.objectContaining({ kind: "journal-entry-test", lineItem: "Revenue", rank: "between" })]);
  });
});

describe("examineEngagement: what the run publishes", () => {
  it("reports coverage per statement line and lead schedules for the revenue line items", async () => {
    const result = await run(await fixture("clean"));

    expect(result.coverage.filter((c) => c.depth === "deep").map((c) => c.lineItem).sort()).toEqual(["Impairment loss on trade receivables", "Revenue", "Trade receivables"]);
    // Note lines no account maps to (e.g. Land and buildings for this chart) are not examined.
    expect(result.coverage.filter((c) => c.depth === "not examined").map((c) => c.lineItem)).toEqual(["Land and buildings", "Fixtures and fittings", "Bank overdrafts"]);
    expect(result.coverage.filter((c) => c.depth !== "deep" && c.depth !== "not examined").every((c) => c.depth === "shallow")).toBe(true);
    expect(result.coverage.filter((c) => c.cycle === "Revenue cycle").map((c) => c.depth)).toEqual(["deep", "deep", "deep"]);
    expect(new Set(result.coverage.map((c) => c.cycle))).toEqual(new Set(CYCLES.map((c) => c.name)));
    expect(result.leadSchedules.find((l) => l.lineItem === "Trade receivables")!.accounts.map((a) => [a.account, a.component, a.priorYear])).toEqual([
      ["1100", "gross", 26000],
      ["1150", "loss-allowance", -1500],
    ]);
  });

  it("publishes closing balances closed to retained earnings and the corrected statement figures as next year's prior", async () => {
    const result = await run(await fixture("clean"));
    const closing = result.closingBalances!;

    expect(closing.yearEnd).toBe("2026-12-31");
    // Profit or loss and the dividends account are closed into retained earnings.
    expect(Object.keys(closing.balances).filter((a) => a >= "4000" || a === "3200")).toEqual([]);
    expect(Object.values(closing.balances).reduce((s, v) => s + v, 0)).toBeCloseTo(0, 2);
    expect(closing.statements["Statement of profit or loss"].Revenue).toBe(353980);
    expect(closing.statements["Statement of financial position"]["Cash and cash equivalents"]).toBe(closing.balances["1000"] + closing.balances["1010"]);
    expect(closing.statements["Statement of financial position"]["Trade and other receivables"]).toBe(
      Math.round(closing.balances["1100"] + closing.balances["1150"] + closing.balances["1300"] + closing.balances["1310"]),
    );
    expect(Math.round(-closing.balances["3100"])).toBe(closing.statements["Statement of financial position"]["Retained earnings"]);
  });

  it("publishes no closing balances from a stopped run", async () => {
    const result = await run(await fixture("messy"));

    expect(result.closingBalances).toBeNull();
  });

  it("is plain JSON", async () => {
    const result = await run(await fixture("messy"));

    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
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
    expect(result.fluctuations.find((x) => x.lineItem === "Bank balances")).toMatchObject({ priorYear: 63690, currentYear: 71807, needsExplanation: true });
    expect(result.fluctuations.filter((x) => x.change !== 0).every((x) => x.needsExplanation)).toBe(true);
  });

  it("needs an explanation only for a fluctuation exceeding both the percentage and the amount threshold", async () => {
    const f = await fixture("clean");
    const cash = async (fluctuationPercent: number, fluctuationAmount: number) =>
      (await run(f, { settings: { ...f.settings, fluctuationPercent, fluctuationAmount } })).fluctuations.find((x) => x.lineItem === "Bank balances")!;

    // Bank balances rose from 63,690 to 71,807: by 12.74% and by 8,117.
    expect((await cash(10, 5000)).needsExplanation).toBe(true);
    expect((await cash(15, 5000)).needsExplanation).toBe(false);
    expect((await cash(10, 10000)).needsExplanation).toBe(false);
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
      "suspense-balance": "between",
      "credit-balances": "clearly-trivial",
      "matrix-bucket-gross": "between",
      "allowance-vs-matrix": "between",
      "ageing-accuracy": "between",
    });
    expect(ranks(second)).toEqual({
      "unclassified-lines": "above-pm",
      "suspense-balance": "above-pm",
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

describe("examineEngagement: the shallow checks", () => {
  it("rebuilds every line outside the revenue cycle from opening balances and the full-year journals, and each agrees for the clean client", async () => {
    const result = await run(await fixture("clean"));
    const mapped = new Set(Object.values(result.coverage).filter((c) => c.depth !== "not examined").map((c) => c.lineItem));
    const shallow = STATEMENT_LINES.filter((l) => l.cycle !== "Revenue cycle" && mapped.has(l.name)).map((l) => l.name);

    expect(result.shallowChecks.map((s) => s.lineItem)).toEqual(shallow);
    expect(result.shallowChecks.filter((s) => s.difference !== 0)).toEqual([]);
    // The journal export holds every account's postings for the year: every note line moved on balance
    // but the rent deposit (other receivables) and the suspense account (other payables), untouched
    // all year, and petty cash (cash on hand), topped up by exactly what was spent each month.
    expect(result.shallowChecks.filter((s) => s.movements === 0).map((s) => s.lineItem)).toEqual(["Other receivables", "Cash on hand", "Other payables"]);
  });

  it("stops the messy client on the ledger posting missing from its journal export, on both lines it hit", async () => {
    const result = await run(await fixture("messy"));

    expect(result.shallowChecks.filter((s) => s.difference !== 0).map((s) => [s.lineItem, s.difference])).toEqual([
      ["Accrued expenses", -1850],
      ["Administrative expenses", 1850],
    ]);
  });
});

describe("examineEngagement: account mappings carried forward under an earlier line name", () => {
  it("treats a mapping to the old impairment line name as the current line", async () => {
    const f = await fixture("clean");

    const result = await run(f, { accountMap: { ...f.accountMap, "6100": { lineItem: "Impairment losses on trade receivables" } } });

    expect(result.outcome).toBe("statements-examined");
    expect(result.differences).toEqual([]);
    expect(result.statements.differences.map((d) => d.lineItem)).toEqual(["Revenue"]);
    expect(result.coverage.find((c) => c.lineItem === "Impairment loss on trade receivables")).toMatchObject({ depth: "deep" });
  });
});
