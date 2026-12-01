import { describe, expect, it } from "vitest";
import { PL, SCF, SOFP } from "./catalogue";
import { suggestAccountMapping } from "./preparation";
import { buildPriorFromFiles } from "./prior";
import { fixture, run, shape } from "./test-support";
import type { RunResult } from "./types";

const of = (r: RunResult, line: string) => r.changeAnalysis!.find((a) => a.lineItem === line)!;
const ratio = (r: RunResult, key: string) => r.ratios!.find((x) => x.key === key)!;

describe("Meridian Group plc (group): the answer key", () => {
  it("stops with exactly the answer key's differences: the FX revaluation the journals miss and the post-year-end credit note in the listing", async () => {
    const f = await fixture("group");
    const result = await run(f);

    expect(result.outcome).toBe("stopped");
    expect(result.differences.map(shape)).toEqual(expect.arrayContaining(f.answerKey.differences.map(shape)));
    expect(result.differences).toHaveLength(f.answerKey.differences.length);
    expect(result.statements).toMatchObject({ examined: false, differences: [] });
  });

  it("raises exactly the answer key's judgement flags", async () => {
    const f = await fixture("group");
    const result = await run(f);

    expect(result.judgementFlags.map(shape)).toEqual(expect.arrayContaining(f.answerKey.judgementFlags.map(shape)));
    expect(result.judgementFlags).toHaveLength(f.answerKey.judgementFlags.length);
    expect(result.judgementFlags.map((j) => j.kind)).toEqual(expect.arrayContaining(["duplicate-invoice", "journal-entry-test", "revenue-unusual-account", "matrix-arithmetic", "suspense-balance", "ai-classified-line"]));
  });

  it("titles its statements \"Consolidated …\", as a draft while the run is stopped, and they cast and agree across statements", async () => {
    const f = await fixture("group");
    const result = await run(f);

    expect(f.settings).toMatchObject({ group: true, presentationUnit: 1 });
    expect(result.financialStatements!.status).toBe("draft");
    expect(result.financialStatements!.statements.map((s) => s.title)).toEqual([
      "Consolidated statement of financial position as at 31 December 2026",
      "Consolidated statement of profit or loss for the year ended 31 December 2026",
      "Consolidated statement of changes in equity for the year ended 31 December 2026",
      "Consolidated statement of cash flows for the year ended 31 December 2026",
    ]);
    const [sofp, , soce, scf] = result.financialStatements!.statements;
    const v = (s: typeof sofp, label: string, col: "currentYear" | "priorYear") => s.rows.find((x) => x.label === label && x.column === null)?.[col];
    for (const col of ["currentYear", "priorYear"] as const) {
      expect(v(sofp, "Total assets", col), col).toBe(v(sofp, "Total equity and liabilities", col));
      expect(v(scf, "Cash and cash equivalents at 31 December", col), col).toBe(v(sofp, "Cash and cash equivalents", col));
      expect(v(soce, "Balance at 31 December", col), col).toBe(v(sofp, "Total equity", col));
    }
  });

  it("tells the change analysis's stories: revenue up 18% with receivable days 41 to 57, a December spike, a new loan and a new lease", async () => {
    const result = await run(await fixture("group"));

    expect(of(result, "Revenue").summary).toMatch(/^Up 4,249,780 \(18\.0%\) on last year: .*December was 538,150 above last December.*receivable days rose from 41\.0 days to 57\.3 days\.$/);
    expect(of(result, "Revenue").lookDeeper[0]).toMatch(/^Test cut-off on the December invoices: .*INV-4398 - Northpoint E-commerce, 29 December 2026/);
    expect(ratio(result, "ratio|receivable-days")).toMatchObject({ priorYear: 41, currentYear: 57.3 });
    expect(of(result, "Bank loans (non-current)").summary).toMatch(/^New this year at 1,750,000 \(nil last year\)/);
    expect(of(result, "Right-of-use assets").lookDeeper.join(" ")).toContain("New lease: Daventry distribution centre (10 years), 1,850,000 on 1 July 2026");
    expect(of(result, "Trade receivables").summary).toMatch(/^Up [\d,.]+ \([\d.]+%\) on last year: 4,430 of it is in the trial balance but not in the journal export/);
  });
});

describe("Northwind Foods Ltd (first year): the answer key", () => {
  it("passes the stop rule and finds exactly the client's presentation errors on its statements", async () => {
    const f = await fixture("first-year");
    const result = await run(f);

    expect(result.outcome).toBe("statements-examined");
    expect(result.differences).toEqual([]);
    const pick = (d: { kind: string; statement: string; lineItem: string; difference: number }) => [d.kind, d.statement, d.lineItem, d.difference];
    expect(result.statements.differences.map(pick)).toEqual(expect.arrayContaining(f.answerKey.statementDifferences.map(pick)));
    expect(result.statements.differences).toHaveLength(f.answerKey.statementDifferences.length);
    expect(result.statements.differences.map((d) => d.check).sort()).toEqual(["casting", "comparative", "comparative", "cross-statement", "face", "face", "face"]);
    expect(result.statements.unrecognisedCaptions).toEqual([]);
  });

  it("raises exactly the answer key's judgement flags", async () => {
    const f = await fixture("first-year");
    const result = await run(f);

    expect(result.judgementFlags.map(shape)).toEqual(expect.arrayContaining(f.answerKey.judgementFlags.map(shape)));
    expect(result.judgementFlags).toHaveLength(f.answerKey.judgementFlags.length);
  });

  it("presents audited statements of a single entity, and publishes its closing balances", async () => {
    const f = await fixture("first-year");
    const result = await run(f);

    expect(result.financialStatements!.status).toBe("audited");
    expect(result.financialStatements!.statements[0].title).toBe("Statement of financial position as at 31 December 2026");
    expect(result.closingBalances).not.toBeNull();
    expect(result.notes).toEqual([]);
  });

  it("is a first year: its fixture's prior is what the uploaded prior-year TB and statements give, and the run on them agrees", async () => {
    const f = await fixture("first-year");
    expect(f.firstYear).toBe(true);
    const built = await buildPriorFromFiles({ ...f.priorFiles, yearEnd: "2025-12-31", accountMap: f.accountMap, presentationUnit: 1 });
    if (!built.prior) throw new Error(JSON.stringify(built.problems));

    expect(built.prior.balances).toEqual(f.prior.balances);
    expect(built.prior.trialBalance).toEqual(f.prior.trialBalance);
    for (const s of [SOFP, PL, SCF]) expect(built.prior.statements[s]).toEqual(f.prior.statements[s]);
    const fromFiles = await run(f, { prior: built.prior });
    expect(fromFiles.statements.differences.map((d) => d.key)).toEqual((await run(f)).statements.differences.map((d) => d.key));
  });

  it("gets every account's note line suggested from its TB, so its first-year mapping is a confirmation", async () => {
    for (const v of ["first-year", "group"] as const) {
      const f = await fixture(v);
      const { suggestions, unmapped } = suggestAccountMapping(f.files.currentTb!);
      expect(unmapped, v).toEqual([]);
      const suggested = Object.fromEntries(suggestions.map(({ account, lineItem, component }) => [account, component ? { lineItem, component } : { lineItem }]));
      expect(suggested, v).toEqual(Object.fromEntries(Object.entries(f.accountMap).filter(([a]) => a in suggested)));
      expect(Object.keys(suggested).length, v).toBeGreaterThan(40);
    }
  });

  it("tells the change analysis's stories: margin squeeze, a new van lease", async () => {
    const result = await run(await fixture("first-year"));

    expect(of(result, "Revenue").summary).toMatch(/^Up 393,970 \(11\.1%\) on last year: .*gross margin fell from 29\.0% to 26\.0%/);
    expect(of(result, "Right-of-use assets").lookDeeper.join(" ")).toContain("New lease: four refrigerated vans (4 years), 186,000 on 1 March 2026");
  });
});
