// Shared pieces of the synthetic engagements (fixtures.ts: Harbour and Bayside; demoCases.ts:
// Meridian and Northwind): the answer-key and fixture types, deterministic random numbers, money
// helpers, and the writers of workbooks and of the client's Word statements. Uses the `docx` dev
// dependency, so import it from tests and scripts only.
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import * as XLSX from "xlsx";
import { EQUITY_COLUMNS, equityKey, LAYOUT, PL, SCF, SOCE, SOCE_CLOSING, SOCE_OPENING, SOFP, statementTitle } from "./catalogue";
import type { AccountMap, Classifications, ColumnMaps, EngagementFiles, EngagementSettings, PriorYear, StatementFigures, StatementName, UploadedFile } from "./types";

/**
 * clean: Harbour Trading Ltd; messy: Bayside Co; group: Meridian Group plc (consolidated, thousands);
 * first-year: Northwind Foods Ltd (first year on the platform, prior year from uploaded files).
 */
export type FixtureVariant = "clean" | "messy" | "group" | "first-year";

export type ExpectedItem = { kind: string; lineItem: string | null; movement: string | null; difference: number; why: string };
export type ExpectedStatementItem = { kind: string; statement: StatementName; lineItem: string; difference: number; why: string };

export type AnswerKey = {
  variant: FixtureVariant;
  client: string;
  outcome: "stopped" | "statements-examined";
  /** Stop-rule differences, every one of them. */
  differences: ExpectedItem[];
  /** Judgement flags (ranked, never stopping the run). */
  judgementFlags: ExpectedItem[];
  /** Statements comparison differences (only when the statements are examined). */
  statementDifferences: ExpectedStatementItem[];
  /** Journal lines the rules can't place that the ready-made classifications defer. */
  deferredLines: { id: string; description: string; amount: number }[];
  notes: string[];
};

export type Fixture = {
  variant: FixtureVariant;
  client: string;
  settings: EngagementSettings;
  /** This year's (FY2026) files by slot. */
  files: EngagementFiles;
  /** Last year's audited files, for a client's first year on the platform. */
  priorFiles: { priorYearTb: UploadedFile; priorYearStatements: UploadedFile };
  /** Last year's audited position, as a completed FY2025 engagement would publish it (first year: as built from the prior-year files). */
  prior: PriorYear;
  /** True when the client has no completed FY2025 engagement: opening balances come from the prior-year files. */
  firstYear?: boolean;
  /** Confirmed column mappings (only clients with their own journal headers need one). */
  columnMaps: ColumnMaps;
  /** Confirmed account mapping: every TB account. */
  accountMap: AccountMap;
  /** Confirmed classifications of the journal lines the rules can't place. */
  classifications: Classifications;
  answerKey: AnswerKey;
};

export type FixtureOptions = {
  presentationUnit?: 1 | 1000;
  /**
   * Edits the client-prepared statement figures (in the presentation unit) before the Word file is
   * written, as if the client had prepared them that way. Not recorded in the answer key.
   */
  editClientStatements?: (figures: { current: StatementFigures; comparative: StatementFigures }) => void;
  /** The client's statement of changes in equity: columns per component (the template), or the total only in two year columns. */
  equityLayout?: "columns" | "years";
};

export const z = (n: number) => (n === 0 ? 0 : n);
export const round2 = (n: number) => z(Math.round(n * 100) / 100);
export const sum = (xs: number[]) => round2(xs.reduce((s, x) => s + x, 0));
export const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86400000).toISOString().slice(0, 10);
export const mm = (m: number) => String(m).padStart(2, "0");

export function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const unitRound = (n: number, unit: number) => z(Math.sign(n) * Math.round(Math.abs(n) / unit));

/** Presented figures in the presentation unit: lines rounded, totals cast from the presented lines. */
export function present(lines: Record<StatementName, Record<string, number>>, unit: number): StatementFigures {
  const out = {} as StatementFigures;
  for (const name of [PL, SOFP, SOCE, SCF]) {
    out[name] = {};
    // The template has no item of other comprehensive income, so its captions are not presented.
    for (const c of LAYOUT[name].filter((x) => !x.legacy)) {
      if (c.kind === "total") out[name][c.key] = z(c.of.reduce((s, p) => s + (out[name][p] ?? 0), 0));
      else if (c.kind === "carried") out[name][c.key] = out[c.from[0]][c.from[1]];
      else out[name][c.key] = unitRound(lines[name][c.key] ?? 0, unit);
    }
  }
  return out;
}

export const JOURNAL_HEADERS = ["Entry number", "Date", "Account", "Account name", "Description", "Debit", "Credit"];

export type SheetSpec = [name: string, aoa: unknown[][], edit?: (ws: XLSX.WorkSheet) => void];
export function book(name: string, sheets: SheetSpec[]): UploadedFile {
  const wb = XLSX.utils.book_new();
  for (const [sheet, aoa, edit] of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    if (edit) edit(ws);
    XLSX.utils.book_append_sheet(wb, ws, sheet);
  }
  return { name, data: new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer) };
}

/** The client's Word statements: the four primary statements, each a table under its titled heading. */
export async function statementsDocx(
  name: string,
  title: string,
  years: [string, string],
  current: StatementFigures,
  comparative: StatementFigures,
  unitNote: string,
  equityLayout: "columns" | "years" = "columns",
  group = false,
): Promise<UploadedFile> {
  const fmt = (v: number) => (v === 0 ? "-" : v < 0 ? `(${Math.abs(v).toLocaleString("en-GB")})` : v.toLocaleString("en-GB"));
  const cell = (t: string, right = false, bold = false, width = 2000) =>
    new TableCell({
      width: { size: right ? width : 5000, type: WidthType.DXA },
      children: [new Paragraph({ alignment: right ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: t, bold })] })],
    });
  const heading = (t: string, columns: number) => new TableRow({ children: [cell(t, false, true), ...Array.from({ length: columns }, () => cell("", true))] });

  // Statement of financial position, profit or loss and cash flows: one column per year, section headings above their captions.
  const yearTable = (s: StatementName) => {
    const rows = [new TableRow({ children: [cell(""), cell(years[0], true, true), cell(years[1], true, true)] })];
    let section: string | undefined;
    for (const c of LAYOUT[s].filter((x) => !x.column && !x.legacy)) {
      const a = current[s][c.key] ?? 0;
      const b = comparative[s][c.key] ?? 0;
      if (a === 0 && b === 0) continue;
      if (c.section && c.section !== section && (s === SOFP || s === SCF)) rows.push(heading(c.section, 2));
      section = c.section ?? section;
      rows.push(new TableRow({ children: [cell(c.caption, false, c.kind === "total"), cell(fmt(a), true, c.kind === "total"), cell(fmt(b), true, c.kind === "total")] }));
    }
    return new Table({ rows });
  };

  // Statement of changes in equity: columns per component, one block of rows per year.
  const equityTable = () => {
    const columns = [...EQUITY_COLUMNS, undefined];
    const rows = [new TableRow({ children: [cell(""), ...EQUITY_COLUMNS.map((c) => cell(c, true, true, 1600)), cell("Total equity", true, true, 1600)] })];
    const captions = [SOCE_OPENING, "Profit for the year", "Dividends", "Issue of share capital", SOCE_CLOSING];
    for (const [year, figures] of [[years[1], comparative], [years[0], current]] as const) {
      for (const caption of captions) {
        const values = columns.map((col) => figures[SOCE][equityKey(caption, col)] ?? 0);
        const balance = caption === SOCE_OPENING || caption === SOCE_CLOSING;
        if (!balance && values.every((v) => v === 0)) continue;
        rows.push(new TableRow({ children: [cell(balance ? `${caption} ${year}` : caption, false, balance), ...values.map((v) => cell(fmt(v), true, balance, 1600))] }));
      }
    }
    return new Table({ rows });
  };

  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title)] }),
          new Paragraph({ children: [new TextRun(unitNote)] }),
          ...[SOFP, PL, SOCE, SCF].flatMap((s) => [
            new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(statementTitle(s, { yearEnd: `${years[0]}-12-31`, group }))] }),
            s === SOCE && equityLayout === "columns" ? equityTable() : yearTable(s),
          ]),
        ],
      },
    ],
  });
  return { name, data: new Uint8Array(await Packer.toBuffer(doc)) };
}
