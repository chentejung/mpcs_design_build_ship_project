import { describe, expect, it } from "vitest";
import { accountTargets, LAYOUT, mappingOfTarget, PL, SCF, SOCE, SOFP, STATEMENT_HEADINGS, statementTitle, STATEMENTS_TEMPLATE, targetOfMapping } from "./catalogue";
import { castToUnit } from "./financialStatements";
import { settingsProblems } from "./load";
import { matchPresented } from "./statementsComparison";
import type { PresentedRow, PresentedStatements } from "./statementsReader";
import { fixture, run } from "./test-support";
import type { FinancialStatements } from "./types";

const rowOf = (fs: FinancialStatements, statement: string, key: string) => fs.statements.find((s) => s.statement === statement)!.rows.find((r) => r.key === key)!;
const noteOf = (fs: FinancialStatements, key: string) => fs.notes.find((n) => n.key === key)!;

describe("statement titles", () => {
  it("titles a single entity's statements, as at the year-end for the financial position and for the year otherwise", () => {
    expect(statementTitle(SOFP, { yearEnd: "2026-12-31" })).toBe("Statement of financial position as at 31 December 2026");
    expect(statementTitle(PL, { yearEnd: "2026-12-31" })).toBe("Statement of profit or loss for the year ended 31 December 2026");
    expect(statementTitle(SOCE, { yearEnd: "2026-06-30" })).toBe("Statement of changes in equity for the year ended 30 June 2026");
    expect(statementTitle(SCF, { yearEnd: "2026-12-31", group: false })).toBe("Statement of cash flows for the year ended 31 December 2026");
  });

  it("titles a group's statements as consolidated", () => {
    expect(statementTitle(SOFP, { yearEnd: "2026-12-31", group: true })).toBe("Consolidated statement of financial position as at 31 December 2026");
    expect(statementTitle(PL, { yearEnd: "2026-12-31", group: true })).toBe("Consolidated statement of profit or loss for the year ended 31 December 2026");
  });

  it("presents the four statements of a run with titles and year columns, and a group's as consolidated", async () => {
    const f = await fixture("clean");
    const single = (await run(f)).financialStatements!;
    const group = (await run(f, { settings: { ...f.settings, group: true } })).financialStatements!;

    expect(single.statements.map((s) => s.title)).toEqual([
      "Statement of financial position as at 31 December 2026",
      "Statement of profit or loss for the year ended 31 December 2026",
      "Statement of changes in equity for the year ended 31 December 2026",
      "Statement of cash flows for the year ended 31 December 2026",
    ]);
    expect(single.statements.every((s) => s.columns.currentYear === "2026" && s.columns.priorYear === "2025")).toBe(true);
    expect(group.statements.map((s) => s.title.split(" ").slice(0, 3).join(" "))).toEqual([
      "Consolidated statement of",
      "Consolidated statement of",
      "Consolidated statement of",
      "Consolidated statement of",
    ]);
    // Only the titles change: the figures are the same.
    expect(group.statements.map((s) => s.rows)).toEqual(single.statements.map((s) => s.rows));
  });

  it("accepts a group in the settings", () => {
    const f = { periodStart: "2026-01-01", yearEnd: "2026-12-31", presentationUnit: 1 as const, performanceMateriality: 15000, clearlyTrivial: 750, fluctuationPercent: 10, fluctuationAmount: 10000 };
    expect(settingsProblems({ ...f, group: true })).toEqual([]);
    expect(settingsProblems({ ...f, group: false })).toEqual([]);
  });
});

describe("the presented statements of a run", () => {
  it("are audited once the stop rule passed, from the figures the client's statements were compared against", async () => {
    const result = await run(await fixture("clean"));
    const fs = result.financialStatements!;

    expect(fs.status).toBe("audited");
    expect(fs.basis).toMatch(/after the stop rule passed/);
    for (const s of fs.statements) {
      for (const r of s.rows) {
        const compared = result.statements.rows.find((x) => x.statement === s.statement && x.caption === r.key)!;
        expect([s.statement, r.key, r.currentYear, r.priorYear]).toEqual([s.statement, r.key, compared.rebuilt, compared.auditedPriorYear]);
      }
    }
    // The audited figure, not the client's transposed one.
    expect(rowOf(fs, PL, "Revenue")).toMatchObject({ currentYear: 353980, priorYear: 318950, note: null });
  });

  it("are a draft built from the trial balance anyway when the run stopped", async () => {
    const result = await run(await fixture("messy"));
    const fs = result.financialStatements!;

    expect(result.outcome).toBe("stopped");
    expect(fs.status).toBe("draft");
    expect(fs.basis).toMatch(/stopped on 7 difference\(s\).*unresolved differences/);
    expect(rowOf(fs, SOFP, "Total assets").currentYear).toBe(rowOf(fs, SOFP, "Total equity and liabilities").currentYear);
    expect(rowOf(fs, PL, "Revenue").currentYear).toBeGreaterThan(0);
  });

  it("present the template's captions in order, with sections, SOCE columns and totals, leaving out captions nil in both years", async () => {
    const fs = (await run(await fixture("clean"))).financialStatements!;
    const sofp = fs.statements.find((s) => s.statement === SOFP)!;
    const soce = fs.statements.find((s) => s.statement === SOCE)!;

    expect(sofp.rows.map((r) => r.key)).toEqual(LAYOUT[SOFP].map((c) => c.key));
    expect(rowOf(fs, SOFP, "Trade and other receivables")).toMatchObject({ section: "Current assets", kind: "line", note: "Trade and other receivables", currentYear: 41221, priorYear: 29020 });
    expect(rowOf(fs, SOFP, "Total current assets")).toMatchObject({ kind: "total", note: null });
    expect(soce.rows.find((r) => r.key === "Dividends (Retained earnings)")).toMatchObject({ column: "Retained earnings", currentYear: -8000, priorYear: -6000 });
    expect(fs.statements.find((s) => s.statement === PL)!.rows.map((r) => r.key)).not.toContain("Other comprehensive income");
  });

  it("cast: every total adds up from the rows it totals", async () => {
    const fs = (await run(await fixture("clean"))).financialStatements!;
    for (const s of fs.statements) {
      for (const c of LAYOUT[s.statement].filter((x) => x.kind === "total" && !x.legacy)) {
        const total = s.rows.find((r) => r.key === c.key);
        if (!total) continue;
        const parts = (c.kind === "total" ? c.of : []).map((k) => s.rows.find((r) => r.key === k));
        for (const year of ["currentYear", "priorYear"] as const) expect([c.key, total[year]]).toEqual([c.key, parts.reduce((t, r) => t + (r?.[year] ?? 0), 0)]);
      }
    }
  });
});

describe("the disclosure notes", () => {
  it("break trade and other receivables into its note lines, each with its accounts", async () => {
    const fs = (await run(await fixture("clean"))).financialStatements!;
    const note = noteOf(fs, "Trade and other receivables");

    expect(note.statement).toBe(SOFP);
    expect(note.lines.map((l) => [l.label, l.currentYear, l.priorYear, l.accounts.map((a) => a.account)])).toEqual([
      ["Trade receivables", 43000, 26000, ["1100"]],
      ["Loss allowance", -6419, -1500, ["1150"]],
      ["Other receivables", 2000, 2000, ["1310"]],
      ["Prepayments", 2640, 2520, ["1300"]],
    ]);
    expect(note.lines[1].accounts[0]).toEqual({ account: "1150", name: "Loss allowance on trade receivables", currentYear: -6419, priorYear: -1500 });
    expect(note.total).toEqual({ currentYear: rowOf(fs, SOFP, "Trade and other receivables").currentYear, priorYear: rowOf(fs, SOFP, "Trade and other receivables").priorYear });
  });

  it("disclose every caption the template breaks into more than one note line, and refer to it from the face", async () => {
    const fs = (await run(await fixture("clean"))).financialStatements!;

    expect(fs.notes.map((n) => n.key)).toEqual([
      "Property, plant and equipment",
      "Trade and other receivables",
      "Cash and cash equivalents",
      "Loans and borrowings",
      "Lease liabilities",
      "Trade and other payables",
      "Finance costs",
      "Income tax expense",
    ]);
    expect(noteOf(fs, "Trade and other payables").lines.map((l) => [l.label, l.currentYear])).toEqual([
      ["Trade payables", 14540],
      ["Accrued expenses", 3360],
      ["Other taxation and social security", 1200],
      ["Other payables", 0],
    ]);
    // Loans and borrowings presented twice on the face (non-current and current) share one note.
    expect(rowOf(fs, SOFP, "Loans and borrowings (non-current)").note).toBe("Loans and borrowings");
    expect(rowOf(fs, SOFP, "Loans and borrowings (current)").note).toBe("Loans and borrowings");
    expect(noteOf(fs, "Income tax expense").lines.map((l) => [l.label, l.currentYear])).toEqual([
      ["Current tax expense", -9658],
      ["Deferred tax expense", -800],
    ]);
  });

  it("cast to the face: each note's lines add up to its total, each line's accounts to the line, in both years", async () => {
    for (const unit of [1, 1000] as const) {
      const fs = (await run(await fixture("clean", unit))).financialStatements!;
      for (const note of fs.notes) {
        const faces = fs.statements.find((s) => s.statement === note.statement)!.rows.filter((r) => r.note === note.key);
        for (const year of ["currentYear", "priorYear"] as const) {
          expect([note.key, year, note.lines.reduce((t, l) => t + l[year], 0)]).toEqual([note.key, year, note.total[year]]);
          expect([note.key, year, faces.reduce((t, r) => t + (r[year] ?? 0), 0)]).toEqual([note.key, year, note.total[year]]);
          for (const l of note.lines) expect([l.label, l.accounts.reduce((t, a) => t + a[year], 0)]).toEqual([l.label, l[year]]);
        }
      }
    }
  });

  it("round to the presentation unit, the lines furthest from their rounded value taking the difference", async () => {
    const fs = (await run(await fixture("clean", 1000))).financialStatements!;

    // 43,000 − 6,419 + 2,000 + 2,640 = 41,221 → 41 thousand; rounded separately they would make 42.
    expect(noteOf(fs, "Trade and other receivables").lines.map((l) => l.currentYear)).toEqual([43000, -7000, 2000, 3000]);
    expect(castToUnit([1.4, 1.4, 1.4], 1)).toEqual([2, 1, 1]);
    expect(castToUnit([0.4, 0.4], 1, 0)).toEqual([0, 0]);
  });
});

describe("last year's figures recorded under the FY2026 v1 captions", () => {
  it("still give the comparatives of a caption that replaced them", async () => {
    const f = await fixture("clean");
    const old = structuredClone(f.prior);
    const sofp = old.statements[SOFP] as Record<string, number>;
    const scf = old.statements[SCF] as Record<string, number>;
    // FY2026 v1 kept trade receivables and prepayments and other receivables apart.
    sofp["Trade receivables"] = 24500;
    sofp["Prepayments and other receivables"] = sofp["Trade and other receivables"] - 24500;
    delete sofp["Trade and other receivables"];
    scf["Change in trade receivables"] = scf["Change in trade and other receivables"] + 120;
    scf["Change in prepayments and other receivables"] = -120;
    delete scf["Change in trade and other receivables"];

    const result = await run(f, { prior: old });

    expect(STATEMENTS_TEMPLATE.version).toBe("FY2026 v2");
    expect(result.statements.differences.map((d) => d.lineItem)).toEqual(["Revenue"]);
    expect(rowOf(result.financialStatements!, SOFP, "Trade and other receivables").priorYear).toBe(29020);
  });

  it("are read from a client's statements that still present them separately", () => {
    const row = (caption: string, current: number): PresentedRow => ({ caption, section: "Current assets", column: null, current, comparative: null });
    const presented = { [SOFP]: [row("Inventories", 1), row("Trade receivables", 30), row("Prepayments and other receivables", 5)], [PL]: [], [SOCE]: [], [SCF]: [] } as PresentedStatements;
    const { matched, unmatched } = matchPresented(presented, SOFP);

    expect(matched.get("Trade and other receivables")).toMatchObject({ current: 35, comparative: null });
    expect(unmatched).toEqual([]);
  });

  it("are found under older and consolidated headings", () => {
    const matches = (statement: keyof typeof STATEMENT_HEADINGS, heading: string) => STATEMENT_HEADINGS[statement].some((re) => re.test(heading));

    expect(matches(PL, "Statement of profit or loss and other comprehensive income for the year ended 31 December 2025")).toBe(true);
    expect(matches(PL, "Consolidated statement of profit or loss for the year ended 31 December 2026")).toBe(true);
    expect(matches(SOFP, "Consolidated statement of financial position as at 31 December 2026")).toBe(true);
    expect(matches(SCF, "Consolidated statement of cash flows for the year ended 31 December 2026")).toBe(true);
  });
});

describe("account-mapping targets", () => {
  it("are the note lines, grouped by the face caption they are presented in", () => {
    const receivables = accountTargets().filter((t) => t.note === "Trade and other receivables");

    expect(receivables.map((t) => [t.target, t.mapping])).toEqual([
      ["Trade receivables – gross", { lineItem: "Trade receivables", component: "gross" }],
      ["Trade receivables – loss allowance", { lineItem: "Trade receivables", component: "loss-allowance" }],
      ["Other receivables", { lineItem: "Other receivables" }],
      ["Prepayments", { lineItem: "Prepayments" }],
    ]);
    const targets = accountTargets().map((t) => t.target);
    expect(new Set(targets).size).toBe(targets.length);
    expect(accountTargets().filter((t) => t.note === "Loans and borrowings").map((t) => [t.target, t.section])).toEqual([
      ["Bank loans (non-current)", "Non-current liabilities"],
      ["Bank loans (current)", "Current liabilities"],
      ["Bank overdrafts", "Current liabilities"],
    ]);
  });

  it("map back and forth, earlier target labels and line names included", () => {
    for (const t of accountTargets()) {
      expect(mappingOfTarget(t.target)).toEqual(t.mapping);
      expect(targetOfMapping(t.mapping)).toBe(t.target);
    }
    expect(mappingOfTarget("Trade receivables (gross)")).toEqual({ lineItem: "Trade receivables", component: "gross" });
    expect(mappingOfTarget("Trade receivables (loss allowance)")).toEqual({ lineItem: "Trade receivables", component: "loss-allowance" });
    expect(mappingOfTarget("Prepayments and other receivables")).toEqual({ lineItem: "Prepayments" });
    expect(targetOfMapping({ lineItem: "Prepayments and other receivables" })).toBe("Prepayments");
    expect(targetOfMapping({ lineItem: "Trade and other payables" })).toBe("Trade payables");
    expect(targetOfMapping({ lineItem: "Loans and borrowings (current)" })).toBe("Bank loans (current)");
    expect(mappingOfTarget("Nonsense")).toBeNull();
  });
});
