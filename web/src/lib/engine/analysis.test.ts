import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { fixture, run } from "./test-support";
import type { ChangeAnalysis, RunResult } from "./types";

const of = (r: RunResult, line: string) => r.changeAnalysis!.find((a) => a.lineItem === line)!;
const sum = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100;

/** Every journal line of a fixture's export (debit positive). */
function journalLines(files: { data: ArrayBuffer | Uint8Array }[]) {
  return files.flatMap((f) => {
    const wb = XLSX.read(f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data), { type: "array" });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets["Journal lines"], { header: 1 }).slice(1);
    return rows.map((r) => ({ date: String(r[1]), account: String(r[2]), amount: Number(r[5] ?? 0) - Number(r[6] ?? 0) }));
  });
}

describe("change analysis", () => {
  it("analyses every line with a figure this year or last, with the fluctuations' figures and thresholds, those needing explanation first", async () => {
    const result = await run(await fixture("clean"));
    const analyses = result.changeAnalysis!;

    expect(analyses.map((a) => a.lineItem).sort()).toEqual(
      result.fluctuations
        .filter((f) => f.priorYear !== 0 || f.currentYear !== 0)
        .map((f) => f.lineItem)
        .sort(),
    );
    for (const a of analyses) {
      const f = result.fluctuations.find((x) => x.lineItem === a.lineItem)!;
      expect(a).toMatchObject({ priorYear: f.priorYear, currentYear: f.currentYear, change: f.change, changePercent: f.changePercent, needsExplanation: f.needsExplanation });
    }
    const flags = analyses.map((a) => a.needsExplanation);
    expect(flags).toEqual([...flags].sort((x, y) => Number(y) - Number(x)));
    const explained = analyses.filter((a) => a.needsExplanation);
    expect(explained.map((a) => Math.abs(a.change))).toEqual(explained.map((a) => Math.abs(a.change)).sort((x, y) => y - x));
    expect(explained.map((a) => a.lineItem)).toEqual(["Revenue", "Retained earnings", "Property, plant and equipment", "Trade receivables"]);
  });

  it("explains each change by its accounts: the account drivers sum to the line's change", async () => {
    for (const variant of ["clean", "messy"] as const) {
      const result = await run(await fixture(variant));
      for (const a of result.changeAnalysis!) {
        expect(sum(a.drivers.filter((d) => d.kind === "account").map((d) => d.change!)), `${variant}: ${a.lineItem}`).toBe(a.change);
      }
    }
  });

  it("states the computed amounts in the summary", async () => {
    const result = await run(await fixture("clean"));

    expect(of(result, "Revenue").summary).toMatch(/^Up 35,030 \(11\.0%\) on last year: 4100 Revenue - services rose by 32,846/);
    expect(of(result, "Retained earnings").summary).toBe("Up 23,375.95 (52.6%) on last year: the year's profit of 31,375.95 less 8,000 posted to 3200 Dividends.");
    expect(of(result, "Trade receivables").summary).toContain("receivable days rose from 29.8 days to 44.3 days");
  });

  it("surfaces Bayside's December revenue against a flat December last year, and points to cut-off", async () => {
    const result = await run(await fixture("messy"));
    const revenue = of(result, "Revenue");

    expect(revenue.drivers.find((d) => d.kind === "month" && d.label === "December")).toMatchObject({ priorYear: 21390, currentYear: 30070, change: 8680 });
    expect(revenue.summary).toContain("December was 8,680 above last December (30,070 against 21,390)");
    expect(revenue.lookDeeper[0]).toMatch(/^Test cut-off on the December invoices: December revenue of 30,070 is 8,680 above last December \(21,390\)/);
  });

  it("surfaces Bayside's lengthening receivable days, linked from revenue and trade receivables", async () => {
    const result = await run(await fixture("messy"));

    for (const line of ["Revenue", "Trade receivables"]) {
      expect(of(result, line).drivers.find((d) => d.kind === "ratio" && d.label === "Receivable days")).toMatchObject({ priorYear: 29.8, currentYear: 45.1 });
    }
    expect(of(result, "Trade receivables").lookDeeper).toContain(
      "Review the aged listing and receipts after the year-end for the slowest-paying customers: receivable days moved from 29.8 days to 45.1 days.",
    );
    expect(result.ratios!.find((r) => r.key === "ratio|receivable-days")).toMatchObject({ priorYear: 29.8, currentYear: 45.1, unit: "days", cycle: "Revenue cycle" });
  });

  it("explains Bayside's administrative expenses by the accrual that is in the trial balance but not in the journal export", async () => {
    const result = await run(await fixture("messy"));
    const admin = of(result, "Administrative expenses");

    expect(admin.needsExplanation).toBe(true);
    expect(admin.drivers.find((d) => d.label === "6220 Professional fees: not in the journal export")).toMatchObject({ kind: "entries", change: -1850 });
    expect(admin.summary).toMatch(/^Up 11,064 \(13\.0%\) on last year: 1,850 of it is in the trial balance but not in the journal export/);
    expect(admin.lookDeeper[0]).toMatch(/^Obtain the entries behind the 1,850 on 6220 Professional fees/);
  });

  it("does not need an explanation for a line under both thresholds, though it is still analysed", async () => {
    const result = await run(await fixture("clean"));
    const payables: ChangeAnalysis = of(result, "Trade and other payables");

    expect(Math.abs(payables.change)).toBeLessThan(result.settings.fluctuationAmount);
    expect(Math.abs(payables.changePercent!)).toBeLessThan(result.settings.fluctuationPercent);
    expect(payables.needsExplanation).toBe(false);
    expect(payables.summary).toMatch(/^Up 490 \(2\.6%\) on last year/);
  });

  it("works without last year's monthly postings, against the year's monthly average", async () => {
    const f = await fixture("messy");
    const result = await run(f, { prior: { ...f.prior, monthly: undefined } });

    expect(result.changeAnalysis!.flatMap((a) => a.drivers).filter((d) => d.kind === "month").every((d) => d.priorYear === null)).toBe(true);
    expect(of(result, "Revenue").drivers.some((d) => d.kind === "month" && d.label === "December")).toBe(false);
  });
});

describe("key ratios", () => {
  it("works out each ratio this year and last, with a comment and the cycle it informs", async () => {
    const result = await run(await fixture("clean"));
    const ratios = Object.fromEntries(result.ratios!.map((r) => [r.key, r]));

    expect(Object.keys(ratios)).toEqual([
      "ratio|gross-margin",
      "ratio|operating-margin",
      "ratio|receivable-days",
      "ratio|allowance-coverage",
      "ratio|payable-days",
      "ratio|inventory-days",
      "ratio|current-ratio",
      "ratio|gearing",
      "ratio|interest-cover",
      "ratio|effective-tax-rate",
    ]);
    // Gross receivables 26,000 and 43,000 over revenue 318,950 and 353,980.
    expect(ratios["ratio|receivable-days"]).toMatchObject({ priorYear: 29.8, currentYear: 44.3 });
    expect(ratios["ratio|receivable-days"].comment).toMatch(/^Up from 29\.8 days to 44\.3 days: customers are paying more slowly/);
    // Loss allowance 1,500 and 6,419.05 over gross receivables.
    expect(ratios["ratio|allowance-coverage"]).toMatchObject({ priorYear: 5.8, currentYear: 14.9, unit: "percent" });
    expect(ratios["ratio|effective-tax-rate"]).toMatchObject({ priorYear: 25, currentYear: 25 });
    expect(ratios["ratio|effective-tax-rate"].comment).toBe("Broadly unchanged: 25.0% last year, 25.0% this year.");
    for (const r of result.ratios!) expect(r.comment.length).toBeGreaterThan(0);
  });

  it("skips a ratio whose inputs are missing", async () => {
    const f = await fixture("clean");
    // No account is mapped to Cost of sales or Inventories: margins and the purchases ratios lose their inputs.
    const accountMap = { ...f.accountMap };
    const prior = structuredClone(f.prior);
    for (const s of Object.values(prior.statements)) {
      delete s["Cost of sales"];
      delete s["Inventories"];
    }
    // Move the accounts to lines that keep the TB and statements whole for the run.
    accountMap["5000"] = { lineItem: "Administrative expenses" };
    accountMap["1200"] = { lineItem: "Prepayments and other receivables" };
    const result = await run(f, { accountMap, prior });
    const keys = result.ratios!.map((r) => r.key);

    expect(keys).not.toContain("ratio|gross-margin");
    expect(keys).not.toContain("ratio|payable-days");
    expect(keys).not.toContain("ratio|inventory-days");
    expect(keys).toContain("ratio|receivable-days");
    expect(keys).toContain("ratio|operating-margin");
  });
});

describe("closing balances", () => {
  it("publish this year's postings by line and month, summing to the year's postings per line", async () => {
    const f = await fixture("clean");
    const result = await run(f);
    const monthly = result.closingBalances!.monthly!;
    const lines = journalLines(f.files.journals!);

    for (const [line, months] of Object.entries(monthly)) {
      expect(months).toHaveLength(12);
      const accounts = Object.entries(f.accountMap)
        .filter(([, m]) => m.lineItem === line)
        .map(([a]) => a);
      expect(sum(months), line).toBe(sum(lines.filter((l) => accounts.includes(l.account)).map((l) => l.amount)));
    }
    expect(monthly["Revenue"][11]).toBe(-30070);
    expect(Object.keys(monthly)).toContain("Trade receivables");
  });

  it("the fixtures' last year carries FY2025's monthly postings, which sum to last year's movement per line", async () => {
    const f = await fixture("messy");
    const monthly = f.prior.monthly!;

    // Revenue: last year's audited figure is the year's credit postings.
    expect(-sum(monthly["Revenue"])).toBe(f.prior.statements["Statement of profit or loss"]["Revenue"]);
    expect(monthly["Revenue"][11]).toBe(-21390);
  });
});
