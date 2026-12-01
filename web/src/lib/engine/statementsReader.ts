// Reads the four primary statements from a Word file: each is the first table after a heading that
// starts with its name.
//   - Statement of financial position, profit or loss and cash flows: the two amount columns are
//     found by their year headers; a row with a caption and no amounts is a section heading
//     ("Current liabilities"), recorded on the rows below it so repeated captions can be told apart.
//   - Statement of changes in equity: either columnar (Share capital / Retained earnings / Total,
//     one block of rows per year from "Balance at 1 January" to "Balance at 31 December"), or two
//     year columns holding the total only.
import mammoth from "mammoth";
import { EQUITY_COLUMNS, LAYOUT, SECTIONS, SOCE, SOCE_CLOSING, SOCE_OPENING, STATEMENT_HEADINGS, STATEMENT_NAMES } from "./catalogue";
import type { StatementName, UploadedFile } from "./types";
import { FileReadError, parseAmount } from "./workbook";

export type PresentedRow = {
  caption: string;
  /** The section heading above the row, if any. */
  section: string | null;
  /** SOCE: the equity column the figure is in; null for the total column (and other statements). */
  column: string | null;
  current: number | null;
  comparative: number | null;
};
export type PresentedStatements = Record<StatementName, PresentedRow[]>;

/** Caption comparison: case, spacing and punctuation do not matter ("Net increase/(decrease)" = "Net increase (decrease)"). */
export const normCaption = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();

async function toHtml(file: UploadedFile) {
  const bytes = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
  try {
    return (await mammoth.convertToHtml({ buffer: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) })).value;
  } catch {
    throw new FileReadError(`${file.name} could not be read as a Word document.`);
  }
}

const KNOWN_CAPTIONS = Object.fromEntries(
  STATEMENT_NAMES.map((s) => [s, new Set(LAYOUT[s].flatMap((c) => [c.caption, ...(c.aliases ?? []), ...(c.formerly ?? [])]).map(normCaption))]),
) as Record<StatementName, Set<string>>;
const KNOWN_SECTIONS = Object.fromEntries(STATEMENT_NAMES.map((s) => [s, new Set(SECTIONS[s].map(normCaption))])) as Record<StatementName, Set<string>>;

const yearColumn = (header: string[], year: number) => header.findIndex((h) => new RegExp(`(^|\\D)${year}(\\D|$)`).test(h));

type Years = { current: number; comparative: number };

/** A statement laid out with one column per year. */
function readYearColumns(name: StatementName, rows: string[][], years: Years): PresentedRow[] | string {
  const h = rows.findIndex((r) => yearColumn(r, years.current) > 0 && yearColumn(r, years.comparative) > 0);
  if (h < 0) {
    const header = rows[0] ?? [];
    return `the ${name.toLowerCase()} needs columns headed ${years.current} and ${years.comparative}; found ${header.filter(Boolean).join(", ") || "none"}.`;
  }
  const cur = yearColumn(rows[h], years.current);
  const cmp = yearColumn(rows[h], years.comparative);
  const out: PresentedRow[] = [];
  let section: string | null = null;
  for (const r of rows.slice(h + 1)) {
    const caption = r[0] ?? "";
    if (!caption) continue;
    const current = parseAmount(r[cur] ?? null);
    const comparative = parseAmount(r[cmp] ?? null);
    if (current == null && comparative == null) {
      // A heading row; a known caption presented as nil in both years is just a nil line.
      if (KNOWN_SECTIONS[name].has(normCaption(caption)) || !KNOWN_CAPTIONS[name].has(normCaption(caption))) section = caption.replace(/:$/, "");
      continue;
    }
    out.push({ caption, section, column: null, current, comparative });
  }
  return out;
}

const BALANCE = /^balance at\b.*?\b(\d{4})\s*$/i;

/** The columnar statement of changes in equity: one block of rows per year, one column per component. */
function readEquityColumns(rows: string[][], years: Years): PresentedRow[] | string {
  const h = rows.findIndex((r) => r.some((c) => /^total/i.test(c)) && r.some((c) => /share capital|retained earnings|accumulated/i.test(c)));
  if (h < 0) return "the statement of changes in equity needs a header row naming its columns (Share capital, Retained earnings, Total).";
  const header = rows[h];
  const columns: { index: number; column: string | null }[] = [
    { index: header.findIndex((c) => /share capital/i.test(c)), column: EQUITY_COLUMNS[0] },
    { index: header.findIndex((c) => /retained earnings|accumulated (profits?|losses?|deficit)/i.test(c)), column: EQUITY_COLUMNS[1] },
    { index: header.findIndex((c) => /^total/i.test(c)), column: null },
  ].filter((c) => c.index > 0);
  const body = rows.slice(h + 1).filter((r) => r[0]);
  const yearOf = (r: string[]) => Number(r[0].match(BALANCE)?.[1] ?? NaN);
  const block = (year: number) => {
    const balances = body.map((r, i) => ({ i, year: yearOf(r) })).filter((b) => !Number.isNaN(b.year));
    const own = balances.filter((b) => b.year === year);
    if (!own.length) return null;
    const closing = own[own.length - 1].i;
    // The opening is the year's own "Balance at 1 January" row, else last year's closing row.
    const opening = own.length > 1 ? own[0].i : balances.filter((b) => b.year === year - 1).pop()?.i;
    if (opening == null || opening >= closing) return null;
    return { opening: body[opening], closing: body[closing], movements: body.slice(opening + 1, closing).filter((r) => Number.isNaN(yearOf(r))) };
  };
  const current = block(years.current);
  const comparative = block(years.comparative);
  if (!current || !comparative) {
    return `the statement of changes in equity needs a block of rows for each of ${years.comparative} and ${years.current}, from "Balance at 1 January" to "Balance at 31 December".`;
  }
  const out = new Map<string, PresentedRow>();
  const put = (caption: string, r: string[], which: "current" | "comparative") => {
    for (const c of columns) {
      const k = `${normCaption(caption)}|${c.column}`;
      const row = out.get(k) ?? { caption, section: null, column: c.column, current: null, comparative: null };
      row[which] = parseAmount(r[c.index] ?? null);
      out.set(k, row);
    }
  };
  for (const [which, b] of [["current", current], ["comparative", comparative]] as const) {
    put(SOCE_OPENING, b.opening, which);
    for (const m of b.movements) put(m[0], m, which);
    put(SOCE_CLOSING, b.closing, which);
  }
  return [...out.values()].filter((r) => r.current != null || r.comparative != null);
}

/** Every problem reading the statements, or the statements. Figures are as presented (in the presentation unit). */
export async function readStatements(file: UploadedFile, years: Years): Promise<{ statements: PresentedStatements; problems: [] } | { statements: null; problems: string[] }> {
  let html: string;
  try {
    html = await toHtml(file);
  } catch (e) {
    return { statements: null, problems: [(e as Error).message] };
  }
  const headings = [...html.matchAll(/<(h\d|p)[^>]*>([\s\S]*?)<\/\1>/g)];
  const problems: string[] = [];
  const statements = {} as PresentedStatements;
  for (const name of STATEMENT_NAMES) {
    const heading = headings.find((h) => STATEMENT_HEADINGS[name].some((p) => p.test(text(h[2]))));
    if (!heading) {
      problems.push(`${file.name}: no heading for the ${name.toLowerCase()}.`);
      continue;
    }
    const after = html.slice(heading.index! + heading[0].length);
    const table = after.match(/<table[^>]*>([\s\S]*?)<\/table>/);
    if (!table) {
      problems.push(`${file.name}: no table under the ${name.toLowerCase()}.`);
      continue;
    }
    const rows = [...table[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => text(c[1])));
    const columnar = name === SOCE && rows.some((r) => r.some((c) => /^total/i.test(c)) && r.some((c) => /share capital|retained earnings|accumulated/i.test(c)));
    const read = columnar ? readEquityColumns(rows, years) : readYearColumns(name, rows, years);
    if (typeof read === "string") problems.push(`${file.name}: ${read}`);
    else statements[name] = read;
  }
  return problems.length ? { statements: null, problems } : { statements, problems: [] };
}
