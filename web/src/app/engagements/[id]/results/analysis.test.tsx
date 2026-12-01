import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChangeAnalysis, DisclosureNote, FinancialStatements, KeyRatio, PresentedStatement } from "@/lib/engine";
import { ChangeAnalysisView, DisclosureNotes, FinancialStatementsView, NotInThisRun, RatiosTable } from "./analysis";

const sofp: PresentedStatement = {
  statement: "Statement of financial position",
  title: "Statement of financial position as at 31 December 2026",
  columns: { currentYear: "2026", priorYear: "2025" },
  rows: [
    { key: "Trade receivables", label: "Trade receivables", section: "Current assets", column: null, kind: "line", note: "Trade and other receivables", currentYear: 182000, priorYear: 150000 },
    { key: "Cash and cash equivalents", label: "Cash and cash equivalents", section: "Current assets", column: null, kind: "line", note: null, currentYear: 40000, priorYear: 0 },
    { key: "Total current assets", label: "Total current assets", section: "Current assets", column: null, kind: "total", note: null, currentYear: 222000, priorYear: 150000 },
    { key: "Loans and borrowings (current)", label: "Loans and borrowings", section: "Current liabilities", column: null, kind: "line", note: null, currentYear: -18000, priorYear: null },
  ],
};

const soce: PresentedStatement = {
  statement: "Statement of changes in equity",
  title: "Statement of changes in equity for the year ended 31 December 2026",
  columns: { currentYear: "2026", priorYear: "2025" },
  rows: [
    { key: "Balance at 1 January (Share capital)", label: "Balance at 1 January", section: null, column: "Share capital", kind: "line", note: null, currentYear: 100000, priorYear: null },
    { key: "Balance at 1 January (Retained earnings)", label: "Balance at 1 January", section: null, column: "Retained earnings", kind: "line", note: null, currentYear: 50000, priorYear: null },
    { key: "Balance at 1 January", label: "Balance at 1 January", section: null, column: null, kind: "total", note: null, currentYear: 150000, priorYear: null },
    { key: "Balance at 31 December (Share capital)", label: "Balance at 31 December", section: null, column: "Share capital", kind: "total", note: null, currentYear: 100000, priorYear: null },
    { key: "Balance at 31 December", label: "Balance at 31 December", section: null, column: null, kind: "total", note: null, currentYear: 175000, priorYear: null },
  ],
};

const note: DisclosureNote = {
  key: "Trade and other receivables",
  title: "Trade and other receivables",
  statement: "Statement of financial position",
  lines: [
    {
      label: "Trade receivables – gross",
      currentYear: 190000,
      priorYear: 155000,
      accounts: [{ account: "1100", name: "Trade debtors control", currentYear: 190000, priorYear: 155000 }],
    },
    {
      label: "Trade receivables – loss allowance",
      currentYear: -8000,
      priorYear: -5000,
      accounts: [{ account: "1150", name: "Allowance for credit losses", currentYear: -8000, priorYear: -5000 }],
    },
  ],
  total: { currentYear: 182000, priorYear: 150000 },
};

const fs = (status: FinancialStatements["status"]): FinancialStatements => ({
  status,
  basis: "Rebuilt from the trial balance after the stop rule passed; before proposed adjustments.",
  statements: [sofp, soce],
  notes: [note],
});

describe("FinancialStatementsView", () => {
  it("shows the client above each title, the year columns and bracketed negatives", () => {
    const html = renderToStaticMarkup(<FinancialStatementsView fs={fs("audited")} clientName="Harbour Trading Ltd" unit={1} currency="GBP" />);
    expect(html).toContain("Harbour Trading Ltd");
    expect(html).toContain("Statement of financial position as at 31 December 2026");
    expect(html.indexOf("Harbour Trading Ltd")).toBeLessThan(html.indexOf(">Statement of financial position as at"));
    expect(html).toContain(">2026<");
    expect(html).toContain(">2025<");
    expect(html).toContain("(18,000)");
    expect(html).toContain("182,000");
    expect(html).toContain("Current assets");
    expect(html).toContain("Audited");
    expect(html).not.toContain("Draft");
    expect(html).toContain("before proposed adjustments");
  });

  it("links a caption to its disclosure note", () => {
    const html = renderToStaticMarkup(<FinancialStatementsView fs={fs("audited")} clientName="Harbour" unit={1} currency="GBP" />);
    expect(html).toContain('href="#note-trade-and-other-receivables"');
  });

  it("marks a stopped run's statements as a draft", () => {
    const html = renderToStaticMarkup(<FinancialStatementsView fs={fs("draft")} clientName="Bayside Co" unit={1} currency="GBP" />);
    expect(html).toContain("Draft — rests on unresolved differences");
    expect(html).not.toContain("Audited");
  });

  it("presents the statement of changes in equity as a matrix of equity columns and the total", () => {
    const html = renderToStaticMarkup(<FinancialStatementsView fs={fs("audited")} clientName="Harbour" unit={1} currency="GBP" />);
    const equity = html.slice(html.indexOf("Statement of changes in equity for"));
    expect(equity).toContain(">Share capital<");
    expect(equity).toContain(">Retained earnings<");
    expect(equity).toContain(">Total<");
    // One row per caption, not one per column.
    expect(equity.match(/Balance at 1 January/g)).toHaveLength(1);
    expect(equity).toContain("175,000");
  });

  it("shows thousands when presented in thousands", () => {
    const html = renderToStaticMarkup(<FinancialStatementsView fs={fs("audited")} clientName="Harbour" unit={1000} currency="GBP" />);
    expect(html).toContain("GBP thousands");
    expect(html).toContain(">182<");
    expect(html).toContain("(18)");
  });
});

describe("DisclosureNotes", () => {
  it("lists the accounts classified under each note line, with an anchor for the note", () => {
    const html = renderToStaticMarkup(<DisclosureNotes notes={[note]} unit={1} />);
    expect(html).toContain('id="note-trade-and-other-receivables"');
    expect(html).toContain("Trade receivables – loss allowance");
    expect(html).toContain("1150");
    expect(html).toContain("Allowance for credit losses");
    expect(html).toContain("(8,000)");
    expect(html.indexOf("Trade receivables – gross")).toBeLessThan(html.indexOf("1100"));
    expect(html).toContain("Total");
  });
});

const analysis = (over: Partial<ChangeAnalysis>): ChangeAnalysis => ({
  key: "x",
  statement: "Statement of profit or loss",
  lineItem: "Revenue",
  cycle: "Revenue cycle",
  priorYear: -150000,
  currentYear: -168000,
  change: -18000,
  changePercent: 12,
  needsExplanation: false,
  summary: "Up 18,000 (12.0%).",
  drivers: [],
  lookDeeper: [],
  ...over,
});

const ratios: KeyRatio[] = [
  { key: "dso", name: "Receivable days", formula: "Trade receivables (gross) ÷ revenue × 365", unit: "days", priorYear: 38.2, currentYear: 45.1, comment: "Customers are paying more slowly.", cycle: "Revenue cycle" },
  { key: "gm", name: "Gross margin", formula: "Gross profit ÷ revenue", unit: "percent", priorYear: 31.25, currentYear: 29.9, comment: "Margin fell.", cycle: "Purchases and payables cycle" },
];

describe("ChangeAnalysisView", () => {
  const analyses = [
    analysis({ key: "a", lineItem: "Administrative expenses", cycle: "Overheads cycle", summary: "Barely moved." }),
    analysis({
      key: "b",
      lineItem: "Trade receivables",
      statement: "Statement of financial position",
      needsExplanation: true,
      summary: "Up 32,000 (21.3%): credit sales rose while receipts lagged.",
      drivers: [{ kind: "movement", label: "Credit sales", priorYear: 900000, currentYear: 940000, change: 40000, detail: "Credit sales rose by 40,000.", sources: [] }],
      lookDeeper: ["Ask why December receipts fell.", "Test cutoff on December invoices."],
    }),
  ];

  it("lists the lines needing explanation first, with their drivers and where to look deeper", () => {
    const html = renderToStaticMarkup(<ChangeAnalysisView analyses={analyses} ratios={ratios} settings={{ fluctuationPercent: 10, fluctuationAmount: 10000 }} />);
    expect(html).toContain("Initial analytical review");
    expect(html.indexOf("Trade receivables")).toBeLessThan(html.indexOf("Administrative expenses"));
    expect(html).toContain("Needs explanation");
    expect(html).toContain("credit sales rose while receipts lagged");
    expect(html).toContain("Credit sales rose by 40,000.");
    expect(html).toContain("Look deeper");
    expect(html).toContain("Test cutoff on December invoices.");
    expect(html).toContain("(18,000)");
    expect(html).toContain("10%");
    expect(html).toContain("Receivable days");
    expect(html).toContain("45 days");
    expect(html).toContain("31.3%");
  });

  it("shows only one cycle's lines and ratios when asked", () => {
    const html = renderToStaticMarkup(<ChangeAnalysisView analyses={analyses} ratios={ratios} cycleName="Revenue cycle" />);
    expect(html).toContain("Initial analytical review: Revenue cycle");
    expect(html).toContain("Trade receivables");
    expect(html).not.toContain("Administrative expenses");
    expect(html).toContain("Receivable days");
    expect(html).not.toContain("Gross margin");
  });

  it("says so when the run predates the analysis", () => {
    const html = renderToStaticMarkup(<ChangeAnalysisView analyses={undefined} />);
    expect(html).toContain("This run has no initial analytical review: runs recorded before the examination produced it have none.");
  });
});

describe("RatiosTable and NotInThisRun", () => {
  it("renders each ratio in its unit with its formula and comment", () => {
    const html = renderToStaticMarkup(<RatiosTable ratios={ratios} />);
    expect(html).toContain("Trade receivables (gross) ÷ revenue × 365");
    expect(html).toContain("38 days");
    expect(html).toContain("29.9%");
    expect(html).toContain("Margin fell.");
  });

  it("writes the note for an older run", () => {
    expect(renderToStaticMarkup(<NotInThisRun what="presented statements" />)).toContain("This run has no presented statements: runs recorded before the examination produced it have none.");
  });
});
