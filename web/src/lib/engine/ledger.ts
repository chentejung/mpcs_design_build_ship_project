// Reads trial balances, journal lines, rollforwards, the aged listing and the provision matrix
// from client workbooks, through the confirmed column mapping.
import { round2 } from "./money";
import { SLOT_TEMPLATES } from "./templates";
import type { SlotId, UploadedFile } from "./types";
import { parseAmount, parseMoney, readTable, text, toIsoDate } from "./workbook";

export type TbRow = { account: string; name: string; lineItem: string | null; balance: number; row: number };

export type JournalLine = {
  entry: string;
  date: string;
  account: string;
  accountName: string;
  description: string;
  /** Debit positive. */
  amount: number;
  slot: SlotId;
  file: string;
  row: number;
};

export type RollforwardRow = { label: string; amount: number | null; row: number; formula: boolean; sheet: string };

export type ListingRow = {
  customer: string;
  invoice: string;
  invoiceDate: string;
  dueDate: string;
  outstanding: number;
  clientBucket: string | null;
  row: number;
};

const sheet = (slot: SlotId, name: string) => SLOT_TEMPLATES[slot].sheets.find((s) => s.name === name)!;

export function readTrialBalance(slot: "currentTb" | "priorYearTb", file: UploadedFile, columnMap: Record<string, string>): TbRow[] {
  return readTable(file, sheet(slot, "Trial balance"), columnMap)!.rows.map(({ row, values }) => ({
    account: text(values.Account),
    name: text(values["Account name"]),
    lineItem: text(values["Line item"]) || null,
    balance: round2((parseAmount(values.Debit) ?? 0) - (parseAmount(values.Credit) ?? 0)),
    row,
  }));
}

export function readJournalLines(slot: "journals" | "arSchedule" | "revenueSchedule", file: UploadedFile, columnMap: Record<string, string>): JournalLine[] {
  return readTable(file, sheet(slot, "Journal lines"), columnMap)!.rows.map(({ row, values }) => ({
    entry: text(values["Entry number"]),
    date: toIsoDate(values.Date),
    account: text(values.Account),
    accountName: text(values["Account name"]),
    description: text(values.Description),
    amount: round2((parseAmount(values.Debit) ?? 0) - (parseAmount(values.Credit) ?? 0)),
    slot,
    file: file.name,
    row,
  }));
}

export function readRollforward(slot: "arSchedule" | "revenueSchedule", file: UploadedFile, sheetName: string, columnMap: Record<string, string>): RollforwardRow[] | null {
  const t = readTable(file, sheet(slot, sheetName), columnMap);
  if (!t) return null;
  return t.rows.map(({ row, values, formulas }) => ({ label: text(values.Movement), amount: parseMoney(values.Amount), row, formula: formulas.Amount ?? false, sheet: t.sheet }));
}

export function readListing(file: UploadedFile, columnMap: Record<string, string>): ListingRow[] {
  return readTable(file, sheet("agedListing", "Aged listing"), columnMap)!.rows.map(({ row, values }) => ({
    customer: text(values.Customer),
    invoice: text(values["Invoice number"]),
    invoiceDate: toIsoDate(values["Invoice date"]),
    dueDate: toIsoDate(values["Due date"]),
    outstanding: parseMoney(values.Outstanding) ?? 0,
    clientBucket: text(values.Bucket) || null,
    row,
  }));
}

export type MatrixRow = { bucket: string; gross: number; rate: number; allowance: number; row: number };
export type AssessedRow = { customer: string; gross: number; allowance: number; row: number };

const rate = (v: unknown) => {
  const n = typeof v === "string" ? parseAmount(v.replace("%", "")) : typeof v === "number" ? v : null;
  if (n == null) return null;
  return n > 1 ? n / 100 : n;
};

export function readProvisionMatrix(file: UploadedFile, columnMap: Record<string, string>) {
  const matrix: MatrixRow[] = readTable(file, sheet("provisionMatrix", "Provision matrix"), columnMap)!.rows.map(({ row, values }) => ({
    bucket: text(values.Bucket),
    gross: parseMoney(values.Gross) ?? 0,
    rate: rate(values.Rate) ?? 0,
    allowance: parseMoney(values.Allowance) ?? 0,
    row,
  }));
  const ia = readTable(file, sheet("provisionMatrix", "Individually assessed"), columnMap);
  const assessed: AssessedRow[] = (ia?.rows ?? []).map(({ row, values }) => ({
    customer: text(values.Customer),
    gross: parseMoney(values.Gross) ?? 0,
    allowance: parseMoney(values.Allowance) ?? 0,
    row,
  }));
  return { matrix, assessed };
}

export function groupByEntry(lines: JournalLine[]) {
  const map = new Map<string, JournalLine[]>();
  for (const l of lines) {
    if (!map.has(l.entry)) map.set(l.entry, []);
    map.get(l.entry)!.push(l);
  }
  return map;
}

/**
 * Line identity: the same journal line keeps its id across runs and between the journal export
 * and the client's schedule — "entry|account|amount", with "#n" for the nth repeat.
 */
export function withIds<T extends { entry: string; account: string; amount: number }>(lines: T[]): (T & { id: string })[] {
  const seen = new Map<string, number>();
  return lines.map((l) => {
    const base = `${l.entry}|${l.account}|${l.amount.toFixed(2)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...l, id: n === 1 ? base : `${base}#${n}` };
  });
}
