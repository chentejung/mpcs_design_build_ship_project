// Upload slots and their schedule templates (ported from the former audit-start cycle manifests
// cycles/shared.json and cycles/revenue.json). Field names are what the engine reads; a client file
// with other headers works once its column mapping is confirmed.
import type { SlotId } from "./types";

export type SheetTemplate = {
  name: string;
  fields: string[];
  optionalFields?: string[];
  /** False when the sheet may be absent. */
  required?: boolean;
};

export type SlotTemplate = {
  id: SlotId;
  label: string;
  description: string;
  /** "any": additional resources accept xlsx, docx and pdf. */
  format: "xlsx" | "docx" | "any";
  /** Every file the examination asks for is required; only additional resources are optional. */
  required: boolean;
  /** Required only in the first year on the platform, when there is no completed prior engagement. */
  firstYearOnly?: boolean;
  /** The cycle whose page lists this file; absent for engagement-level files (TB, full-year journals, statements). */
  cycle?: string;
  /** Reference files only: stored and listed, never read by a run. */
  reference?: boolean;
  /** The journal export slot takes one file per month. */
  multiple?: boolean;
  /** Line item whose folder the file belongs to, for cycle files. */
  lineItem?: string;
  sheets: SheetTemplate[];
};

const TB_SHEET: SheetTemplate = { name: "Trial balance", fields: ["Account", "Account name", "Debit", "Credit"], optionalFields: ["Line item"] };
const JOURNAL_SHEET: SheetTemplate = {
  name: "Journal lines",
  fields: ["Entry number", "Date", "Account", "Account name", "Description", "Debit", "Credit"],
};

export const SLOT_TEMPLATES: Record<SlotId, SlotTemplate> = {
  currentTb: {
    id: "currentTb",
    label: "Current trial balance",
    description: "The client's current-year trial balance (before closing entries)",
    format: "xlsx",
    required: true,
    sheets: [TB_SHEET],
  },
  journals: {
    id: "journals",
    label: "Journal export",
    description: "The full-year journal export: one workbook, or one per month, covering every month exactly once",
    format: "xlsx",
    required: true,
    multiple: true,
    sheets: [JOURNAL_SHEET],
  },
  agedListing: {
    id: "agedListing",
    label: "Aged receivables listing",
    description: "Aged receivables listing at year-end, one row per open invoice",
    format: "xlsx",
    required: true,
    cycle: "Revenue cycle",
    lineItem: "Trade receivables",
    sheets: [{ name: "Aged listing", fields: ["Customer", "Invoice number", "Invoice date", "Due date", "Outstanding"], optionalFields: ["Bucket"] }],
  },
  clientStatements: {
    id: "clientStatements",
    label: "Client-prepared statements",
    description: "The client-prepared financial statements for this year (Word, fixed template, all four statements)",
    format: "docx",
    required: true,
    sheets: [],
  },
  arSchedule: {
    id: "arSchedule",
    label: "Trade receivables line-item schedule",
    description: "Trade receivables line-item schedule: journal lines and rollforwards",
    format: "xlsx",
    required: true,
    cycle: "Revenue cycle",
    lineItem: "Trade receivables",
    sheets: [
      JOURNAL_SHEET,
      { name: "Rollforward", fields: ["Movement", "Amount"] },
      { name: "Allowance rollforward", fields: ["Movement", "Amount"], required: false },
    ],
  },
  revenueSchedule: {
    id: "revenueSchedule",
    label: "Revenue line-item schedule",
    description: "Revenue line-item schedule: journal lines and rollforward",
    format: "xlsx",
    required: true,
    cycle: "Revenue cycle",
    lineItem: "Revenue",
    sheets: [JOURNAL_SHEET, { name: "Rollforward", fields: ["Movement", "Amount"] }],
  },
  provisionMatrix: {
    id: "provisionMatrix",
    label: "Provision matrix",
    description: "The client's loss allowance calculation (provision matrix)",
    format: "xlsx",
    required: true,
    cycle: "Revenue cycle",
    lineItem: "Trade receivables",
    sheets: [
      { name: "Provision matrix", fields: ["Bucket", "Gross", "Rate", "Allowance"] },
      { name: "Individually assessed", fields: ["Customer", "Gross", "Allowance"], required: false },
    ],
  },
  priorYearTb: {
    id: "priorYearTb",
    label: "Prior-year audited trial balance",
    description: "Last year's audited trial balance (before closing entries); only when there is no completed prior engagement",
    format: "xlsx",
    required: false,
    firstYearOnly: true,
    sheets: [TB_SHEET],
  },
  priorYearStatements: {
    id: "priorYearStatements",
    label: "Prior-year audited statements",
    description: "Last year's audited financial statements (Word); only when there is no completed prior engagement",
    format: "docx",
    required: false,
    firstYearOnly: true,
    sheets: [],
  },
  additional: {
    id: "additional",
    label: "Additional resources",
    description: "Optional reference files for the team (for example board minutes, contracts or correspondence); the examination does not read them",
    format: "any",
    required: false,
    multiple: true,
    reference: true,
    sheets: [],
  },
};

/** Slots a run reads, in the order problems are reported. */
export const RUN_SLOTS: SlotId[] = ["currentTb", "journals", "agedListing", "clientStatements", "arSchedule", "revenueSchedule", "provisionMatrix"];

/** Column header synonyms (normalised) → template field, for rule-based column matching. */
export const FIELD_SYNONYMS: Record<string, string[]> = {
  "Entry number": ["entry no", "entry", "journal number", "journal no", "je number", "je no", "doc no", "document number", "document no", "voucher no", "reference", "ref"],
  Date: ["posting date", "transaction date", "txn date", "entry date", "gl date"],
  Account: ["account code", "account number", "account no", "acct", "acct no", "gl code", "gl account", "nominal code", "code"],
  "Account name": ["account description", "account title", "nominal name", "gl account name", "name"],
  Description: ["narrative", "narration", "memo", "details", "particulars", "text"],
  Debit: ["dr", "debit amount", "debits"],
  Credit: ["cr", "credit amount", "credits"],
  "Line item": ["fs line", "fs caption", "statement line", "mapping", "caption"],
  Customer: ["customer name", "debtor", "client", "account name"],
  "Invoice number": ["invoice no", "invoice", "inv no", "document number", "doc no", "reference"],
  "Invoice date": ["inv date", "document date", "date"],
  "Due date": ["due", "payment due", "due on"],
  Outstanding: ["balance", "amount outstanding", "outstanding amount", "open amount", "amount due", "balance due"],
  Bucket: ["ageing bucket", "aging bucket", "age band", "ageing", "aging", "days past due"],
  Movement: ["item", "description", "label"],
  Amount: ["value", "total"],
  Gross: ["gross amount", "gross balance", "balance"],
  Rate: ["loss rate", "ecl rate", "provision rate", "%"],
  Allowance: ["loss allowance", "ecl", "provision", "allowance amount"],
};
