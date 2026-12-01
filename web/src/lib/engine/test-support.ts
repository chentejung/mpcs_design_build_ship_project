// Test helpers: run the engine on a fixture, and edit a fixture's workbooks as a client would.
import * as XLSX from "xlsx";
import { examineEngagement } from "./examine";
import { buildFixture, type Fixture, type FixtureOptions, type FixtureVariant } from "./fixtures";
import type { EngagementInput, RunRefused, RunResult, UploadedFile } from "./types";

const cache = new Map<string, Promise<Fixture>>();

/**
 * A fixture, built once per variant and unit (tests must not mutate it; use withFixture to vary).
 * Without a unit, the variant's own: whole units, except Meridian (thousands).
 */
export function fixture(variant: FixtureVariant, presentationUnit?: 1 | 1000): Promise<Fixture> {
  const key = `${variant}-${presentationUnit ?? "own"}`;
  if (!cache.has(key)) cache.set(key, buildFixture(variant, presentationUnit ? { presentationUnit } : {}));
  return cache.get(key)!;
}

export const freshFixture = (variant: FixtureVariant, options: FixtureOptions) => buildFixture(variant, options);

/** The engine input for a fixture, with any part replaced. */
export function inputOf(f: Fixture, overrides: Partial<EngagementInput> = {}): EngagementInput {
  return { files: f.files, settings: f.settings, prior: f.prior, columnMaps: f.columnMaps, accountMap: f.accountMap, classifications: f.classifications, ...overrides };
}

export async function run(f: Fixture, overrides: Partial<EngagementInput> = {}): Promise<RunResult> {
  const result = await examineEngagement(inputOf(f, overrides));
  if (result.outcome === "refused") throw new Error(`Run refused: ${result.problems.map((p) => p.message).join("; ")}`);
  return result;
}

export async function refusal(f: Fixture, overrides: Partial<EngagementInput> = {}): Promise<RunRefused> {
  const result = await examineEngagement(inputOf(f, overrides));
  if (result.outcome !== "refused") throw new Error(`Expected the run to be refused, got ${result.outcome}`);
  return result;
}

/** A copy of a workbook after an edit, as if the client had prepared it that way. */
export function editWorkbook(file: UploadedFile, edit: (wb: XLSX.WorkBook) => void): UploadedFile {
  const wb = XLSX.read(file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data), { type: "array", cellFormula: true });
  edit(wb);
  return { name: file.name, data: new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer) };
}

/** The cell address in column `col` of the row whose column A (or `keyCol`) holds `label`. */
export function cellOf(ws: XLSX.WorkSheet, label: string, col: string, keyCol = 0): string {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null });
  const i = rows.findIndex((r) => r[keyCol] === label);
  if (i < 0) throw new Error(`No row labelled ${label}`);
  return `${col}${i + 1}`;
}

/** Comparable shape of a difference or flag, for matching against an answer key. */
export const shape = (f: { kind: string; lineItem: string | null; movement: string | null; difference: number }) => ({
  kind: f.kind,
  lineItem: f.lineItem,
  movement: f.movement,
  difference: f.difference,
});
