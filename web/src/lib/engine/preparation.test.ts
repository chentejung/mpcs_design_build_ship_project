import { describe, expect, it } from "vitest";
import { buildPriorFromFiles, checkFile, listUnclassifiedLines, matchColumns, suggestAccountMapping } from "./index";
import { editWorkbook, fixture } from "./test-support";

describe("checkFile", () => {
  it("passes a file that fits its slot's schedule template", async () => {
    const f = await fixture("clean");

    expect(await checkFile("agedListing", f.files.agedListing!)).toEqual([]);
    expect(await checkFile("clientStatements", f.files.clientStatements!, { settings: f.settings })).toEqual([]);
  });

  it("names the fields a client's own headers leave unmatched until a column mapping is confirmed", async () => {
    const f = await fixture("messy");

    const unmapped = await checkFile("journals", f.files.journals!);
    const mapped = await checkFile("journals", f.files.journals!, { columnMap: f.columnMaps.journals, settings: f.settings });

    expect(unmapped).toHaveLength(12);
    expect(unmapped[0].message).toEqual(expect.stringContaining('"Entry number", "Description", "Debit", "Credit"'));
    expect(mapped).toEqual([]);
  });

  it("names a month the journal export covers twice", async () => {
    const f = await fixture("messy");
    const journals = [...f.files.journals!, { ...f.files.journals![2], name: "march-again.xlsx" }];

    const problems = await checkFile("journals", journals, { columnMap: f.columnMaps.journals, settings: f.settings });

    expect(problems).toEqual([expect.objectContaining({ code: "journal-months", message: expect.stringContaining("2026-03 appears in more than one journal file") })]);
  });

  it("names a statement missing from the client's Word file", async () => {
    const f = await fixture("clean");

    const problems = await checkFile("clientStatements", f.files.clientStatements!, { settings: { ...f.settings, yearEnd: "2027-12-31" } });

    expect(problems.map((p) => p.message)).toEqual(expect.arrayContaining([expect.stringContaining("needs columns headed 2027 and 2026")]));
  });

  it("names a file that is not a workbook", async () => {
    const problems = await checkFile("currentTb", { name: "tb.xlsx", data: new TextEncoder().encode("not a workbook") });

    expect(problems).toEqual([expect.objectContaining({ slot: "currentTb", file: "tb.xlsx" })]);
  });
});

describe("matchColumns", () => {
  it("matches the client's journal headers to the template by exact name and synonym", async () => {
    const f = await fixture("messy");

    const match = matchColumns("journals", f.files.journals![0]);

    expect(match.columnMap).toEqual({ "Doc No.": "Entry number", Narrative: "Description", Dr: "Debit", Cr: "Credit" });
    expect(match.matched.filter((m) => m.rule === "exact").map((m) => m.header)).toEqual(["Date", "Account", "Account name"]);
    expect(match.unmatched).toEqual([]);
    expect(match.missingFields).toEqual([]);
  });

  it("returns headers it cannot match and the fields left without a column", async () => {
    const f = await fixture("clean");
    const listing = editWorkbook(f.files.agedListing!, (wb) => {
      wb.Sheets["Aged listing"]["E1"].v = "Mystery column";
    });

    const match = matchColumns("agedListing", listing);

    expect(match.unmatched).toEqual([{ sheet: "Aged listing", header: "Mystery column" }]);
    expect(match.missingFields).toEqual([{ sheet: "Aged listing", field: "Outstanding" }]);
  });
});

describe("suggestAccountMapping", () => {
  it("suggests every account's statement line from the TB's own line item column", async () => {
    const f = await fixture("clean");

    const { suggestions, unmapped } = suggestAccountMapping(f.files.currentTb!);

    expect(unmapped).toEqual([]);
    expect(Object.fromEntries(suggestions.map(({ account, lineItem, component }) => [account, component ? { lineItem, component } : { lineItem }]))).toEqual(f.accountMap);
  });

  it("falls back to account names, leaving accounts no rule can place unmapped", async () => {
    const f = await fixture("clean");
    const tb = editWorkbook(f.files.currentTb!, (wb) => {
      const ws = wb.Sheets["Trial balance"];
      for (const ref of Object.keys(ws)) if (/^C\d+$/.test(ref) && ref !== "C1") ws[ref].v = "";
    });

    const { suggestions, unmapped } = suggestAccountMapping(tb);

    expect(unmapped).toEqual([{ account: "2900", name: "Suspense" }]);
    expect(suggestions.find((s) => s.account === "1150")).toMatchObject({ lineItem: "Trade receivables", component: "loss-allowance", rule: "account-name" });
    expect(suggestions.find((s) => s.account === "6100")).toMatchObject({ lineItem: "Impairment loss on trade receivables" });
    expect(suggestions.find((s) => s.account === "5000")).toMatchObject({ lineItem: "Cost of sales" });
    // Every other account of the realistic chart is placed on the right line by its name alone,
    // including the current and non-current portions of the bank loan and the lease liabilities.
    const { "2900": suspense, ...rest } = f.accountMap;
    expect(suspense).toBeDefined();
    expect(Object.fromEntries(suggestions.map(({ account, lineItem, component }) => [account, component ? { lineItem, component } : { lineItem }]))).toEqual(rest);
  });

  it("carries last year's confirmed mapping forward first", async () => {
    const f = await fixture("clean");

    const { suggestions } = suggestAccountMapping(f.files.currentTb!, { carriedForward: { "2900": { lineItem: "Cash on hand" } } });

    expect(suggestions.find((s) => s.account === "2900")).toMatchObject({ lineItem: "Cash on hand", rule: "carried-forward" });
  });

  it("carries a mapping saved under a line's earlier name forward under its current name", async () => {
    const f = await fixture("clean");

    const { suggestions } = suggestAccountMapping(f.files.currentTb!, { carriedForward: { "6100": { lineItem: "Impairment losses on trade receivables" } } });

    expect(suggestions.find((s) => s.account === "6100")).toMatchObject({ lineItem: "Impairment loss on trade receivables", rule: "carried-forward" });
  });

  it("carries a mapping to a face caption of the FY2026 v1 template to the note line the account's name points to within it", async () => {
    const f = await fixture("clean");
    const carriedForward = {
      "1300": { lineItem: "Prepayments and other receivables" },
      "1310": { lineItem: "Prepayments and other receivables" },
      "2000": { lineItem: "Trade and other payables" },
      "2100": { lineItem: "Trade and other payables" },
      "2200": { lineItem: "Trade and other payables" },
      "2900": { lineItem: "Trade and other payables" },
      "1010": { lineItem: "Cash and cash equivalents" },
      "1520": { lineItem: "Property, plant and equipment" },
      "2300": { lineItem: "Loans and borrowings (current)" },
      "7110": { lineItem: "Finance costs" },
      "8100": { lineItem: "Income tax expense" },
    };

    const { suggestions } = suggestAccountMapping(f.files.currentTb!, { carriedForward });

    expect(Object.fromEntries(suggestions.filter((s) => s.account in carriedForward).map((s) => [s.account, [s.lineItem, s.rule]]))).toEqual({
      "1300": ["Prepayments", "carried-forward"],
      "1310": ["Other receivables", "carried-forward"],
      "2000": ["Trade payables", "carried-forward"],
      "2100": ["Accrued expenses", "carried-forward"],
      "2200": ["Other taxation and social security", "carried-forward"],
      // No name rule places a suspense account: it stays on the line that took the earlier name over.
      "2900": ["Trade payables", "carried-forward"],
      "1010": ["Cash on hand", "carried-forward"],
      "1520": ["Motor vehicles", "carried-forward"],
      "2300": ["Bank loans (current)", "carried-forward"],
      "7110": ["Interest on lease liabilities", "carried-forward"],
      "8100": ["Deferred tax expense", "carried-forward"],
    });
  });

  it("places accounts by name on the note lines the illustrative notes disclose", async () => {
    const f = await fixture("clean");
    const names = ["Freehold land and buildings", "Office furniture and fittings", "Bank overdraft", "Call deposits", "Cash in hand", "VAT payable", "Accrued expenses", "Accounts payable", "Sundry creditors"];
    const tb = editWorkbook(f.files.currentTb!, (wb) => {
      const ws = wb.Sheets["Trial balance"];
      names.forEach((name, i) => {
        ws[`A${i + 2}`] = { t: "s", v: `90${i}` };
        ws[`B${i + 2}`] = { t: "s", v: name };
        ws[`C${i + 2}`] = { t: "s", v: "" };
      });
    });

    const { suggestions } = suggestAccountMapping(tb);

    expect(names.map((n) => suggestions.find((s) => s.name === n)?.lineItem)).toEqual([
      "Land and buildings",
      "Fixtures and fittings",
      "Bank overdrafts",
      "Bank balances",
      "Cash on hand",
      "Other taxation and social security",
      "Accrued expenses",
      "Trade payables",
      "Other payables",
    ]);
  });
});

describe("listUnclassifiedLines", () => {
  it("lists the journal lines no rule can classify, with the other side of the entry", async () => {
    const f = await fixture("messy");
    const [deferred] = f.answerKey.deferredLines;

    const { lines } = listUnclassifiedLines({ journals: f.files.journals!, currentTb: f.files.currentTb!, columnMaps: f.columnMaps, accountMap: f.accountMap });

    expect(lines).toEqual([
      expect.objectContaining({
        id: deferred.id,
        component: "gross",
        date: "2026-11-18",
        description: deferred.description,
        amount: 1250,
        otherSide: [{ account: "2900", accountName: "Suspense", description: deferred.description, amount: -1250 }],
      }),
    ]);
    expect(lines[0].allowedCategories).toContain("credit-sale");
  });

  it("suggests a reclassification, not a sale, for receivables moved in from a suspense account, and says why", async () => {
    const f = await fixture("messy");

    const [line] = listUnclassifiedLines({ journals: f.files.journals!, currentTb: f.files.currentTb!, columnMaps: f.columnMaps, accountMap: f.accountMap }).lines;

    expect(line.description).toMatch(/income posted to suspense/i);
    expect(line.suggestion).toEqual({ category: "reclassification", reason: expect.stringContaining("Dr suspense / Cr revenue") });
  });

  it("lists nothing when every line follows a rule", async () => {
    const f = await fixture("clean");

    expect(listUnclassifiedLines({ journals: f.files.journals!, currentTb: f.files.currentTb!, columnMaps: f.columnMaps, accountMap: f.accountMap }).lines).toEqual([]);
  });
});

describe("buildPriorFromFiles", () => {
  it("builds last year's audited position from the uploaded TB and statements, the same as a completed engagement publishes", async () => {
    const f = await fixture("clean");

    const built = await buildPriorFromFiles({ ...f.priorFiles, yearEnd: "2025-12-31", accountMap: f.accountMap });

    expect(built.problems).toEqual([]);
    // Uploaded files carry no monthly postings; a completed engagement publishes them.
    expect(built.prior).toEqual({ ...f.prior, monthly: undefined });
  });

  it("lets a first-year engagement run on it", async () => {
    const f = await fixture("clean");
    const { prior } = await buildPriorFromFiles({ ...f.priorFiles, yearEnd: "2025-12-31", accountMap: f.accountMap });
    const { examineEngagement } = await import("./index");

    const result = await examineEngagement({ files: f.files, settings: f.settings, prior, columnMaps: f.columnMaps, accountMap: f.accountMap, classifications: f.classifications });

    expect(result.outcome).toBe("statements-examined");
  });
});
