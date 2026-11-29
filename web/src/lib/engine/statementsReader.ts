// Reads the four primary statements from a Word file: each is the first table after a heading that
// starts with its name; the two amount columns are found by their year headers.
import mammoth from "mammoth";
import { STATEMENT_HEADINGS, STATEMENT_NAMES } from "./catalogue";
import type { StatementName, UploadedFile } from "./types";
import { FileReadError, parseAmount } from "./workbook";

export type PresentedRow = { caption: string; current: number | null; comparative: number | null };
export type PresentedStatements = Record<StatementName, PresentedRow[]>;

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

/** Every problem reading the statements, or the statements. Figures are as presented (in the presentation unit). */
export async function readStatements(
  file: UploadedFile,
  years: { current: number; comparative: number },
): Promise<{ statements: PresentedStatements; problems: [] } | { statements: null; problems: string[] }> {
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
    const rows = [...table[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((r) =>
      [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => text(c[1])),
    );
    const header = rows[0] ?? [];
    const cur = header.indexOf(String(years.current));
    const cmp = header.indexOf(String(years.comparative));
    if (cur < 0 || cmp < 0) {
      problems.push(
        `${file.name}: the ${name.toLowerCase()} needs columns headed ${years.current} and ${years.comparative}; found ${header.filter(Boolean).join(", ") || "none"}.`,
      );
      continue;
    }
    statements[name] = rows
      .slice(1)
      .map((r) => ({ caption: r[0] ?? "", current: parseAmount(r[cur] ?? null), comparative: parseAmount(r[cmp] ?? null) }))
      .filter((r) => r.caption && (r.current != null || r.comparative != null));
  }
  return problems.length ? { statements: null, problems } : { statements, problems: [] };
}
