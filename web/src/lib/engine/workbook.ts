// Reads client workbooks through the confirmed column mapping, so the engine sees the schedule
// template's field names whatever the client called its columns.
import * as XLSX from "xlsx";
import { round2 } from "./money";
import type { SheetTemplate } from "./templates";
import type { UploadedFile } from "./types";

export type Cell = string | number | boolean | Date | null;

export type TableRow = { row: number; values: Record<string, Cell>; formulas: Record<string, boolean> };
export type Table = { sheet: string; rows: TableRow[] };

/** Thrown for a file that cannot be read; turned into a named problem by the caller. */
export class FileReadError extends Error {}

const toBytes = (data: ArrayBuffer | Uint8Array) => (data instanceof Uint8Array ? data : new Uint8Array(data));

export function openWorkbook(file: UploadedFile): XLSX.WorkBook {
  try {
    return XLSX.read(toBytes(file.data), { type: "array", cellFormula: true });
  } catch {
    throw new FileReadError(`${file.name} could not be read as an Excel workbook.`);
  }
}

/** The expected sheet, or the only sheet when the workbook has exactly one. */
function pickSheet(wb: XLSX.WorkBook, name: string) {
  if (wb.Sheets[name]) return { ws: wb.Sheets[name], sheet: name };
  if (wb.SheetNames.length === 1) return { ws: wb.Sheets[wb.SheetNames[0]], sheet: wb.SheetNames[0] };
  return null;
}

function headerRow(ws: XLSX.WorkSheet): string[] {
  const rows = XLSX.utils.sheet_to_json<Cell[]>(ws, { header: 1, defval: null });
  return (rows[0] ?? []).map((h) => (h == null ? "" : String(h).trim()));
}

/** Template field held by each header: the confirmed mapping, else the header itself. */
function fieldIndex(header: string[], fields: string[], columnMap: Record<string, string>) {
  const fieldOf = (h: string) => columnMap[h] ?? h;
  return Object.fromEntries(fields.map((f) => [f, header.findIndex((h) => h !== "" && fieldOf(h) === f)]));
}

/** Headers of every sheet, for column matching. */
export function headersOf(file: UploadedFile): Record<string, string[]> {
  const wb = openWorkbook(file);
  return Object.fromEntries(wb.SheetNames.map((n) => [n, headerRow(wb.Sheets[n]).filter(Boolean)]));
}

/** The sheet a template sheet resolves to and its headers, or null when absent. */
export function sheetHeaders(file: UploadedFile, template: SheetTemplate) {
  const picked = pickSheet(openWorkbook(file), template.name);
  return picked ? { sheet: picked.sheet, headers: headerRow(picked.ws).filter(Boolean) } : null;
}

/** Problems with one sheet against its template, as plain sentences naming what is wrong. */
export function checkSheet(file: UploadedFile, template: SheetTemplate, columnMap: Record<string, string>): string[] {
  const wb = openWorkbook(file);
  const picked = pickSheet(wb, template.name);
  if (!picked) {
    return template.required === false ? [] : [`${file.name}: missing sheet "${template.name}" (sheets found: ${wb.SheetNames.join(", ")}).`];
  }
  const header = headerRow(picked.ws);
  const index = fieldIndex(header, template.fields, columnMap);
  const missing = template.fields.filter((f) => index[f] < 0);
  return missing.length
    ? [
        `${file.name}: sheet "${picked.sheet}" has no column for ${missing.map((m) => `"${m}"`).join(", ")} (headers found: ${header.filter(Boolean).join(", ")}).`,
      ]
    : [];
}

/**
 * Reads a sheet into rows keyed by template field. Each row carries its Excel row number and,
 * per field, whether the cell holds a formula. Returns null when an optional sheet is absent.
 */
export function readTable(file: UploadedFile, template: SheetTemplate, columnMap: Record<string, string>): Table | null {
  const wb = openWorkbook(file);
  const picked = pickSheet(wb, template.name);
  if (!picked) {
    if (template.required === false) return null;
    throw new FileReadError(`${file.name}: missing sheet "${template.name}".`);
  }
  const ws = picked.ws;
  const wanted = [...template.fields, ...(template.optionalFields ?? [])];
  const index = fieldIndex(headerRow(ws), wanted, columnMap);
  const missing = template.fields.filter((f) => index[f] < 0);
  if (missing.length) throw new FileReadError(`${file.name}: sheet "${picked.sheet}" has no column for ${missing.join(", ")}.`);
  const range = XLSX.utils.decode_range(ws["!ref"] ?? "A1");
  const rows: TableRow[] = [];
  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    const values: Record<string, Cell> = {};
    const formulas: Record<string, boolean> = {};
    let blank = true;
    for (const f of wanted) {
      if (index[f] < 0) {
        values[f] = null;
        continue;
      }
      const cell = ws[XLSX.utils.encode_cell({ r, c: index[f] })] as XLSX.CellObject | undefined;
      values[f] = cell ? ((cell.v as Cell) ?? null) : null;
      formulas[f] = Boolean(cell?.f);
      if (values[f] != null && values[f] !== "") blank = false;
    }
    if (!blank) rows.push({ row: r + 1, values, formulas });
  }
  return { sheet: picked.sheet, rows };
}

/** Blank stays blank (null), never zero; bracketed or leading-minus amounts are negative. */
export function parseAmount(cell: Cell): number | null {
  if (cell == null || typeof cell === "boolean" || cell instanceof Date) return null;
  if (typeof cell === "number") return cell;
  const s = cell.trim();
  if (s === "" || s === "-" || s === "–") return null;
  const negative = /^\(.*\)$/.test(s) || s.startsWith("-");
  const n = Number(s.replace(/[(),\s-]/g, ""));
  if (Number.isNaN(n)) return null;
  return negative ? -n : n;
}

export const parseMoney = (cell: Cell) => {
  const n = parseAmount(cell);
  return n == null ? null : round2(n);
};

export function toIsoDate(cell: Cell): string {
  if (typeof cell === "number") {
    const d = XLSX.SSF.parse_date_code(cell);
    return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
  }
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell ?? "").trim();
}

export const text = (cell: Cell) => (cell == null ? "" : String(cell).trim());
