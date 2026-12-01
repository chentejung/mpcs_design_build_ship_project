// Preparation helpers the server calls before a run: checking a file against its slot's schedule
// template, rule-based column matching, rule-based account mapping, and listing the journal lines
// the rules can't classify. Rules only: AI suggestions and the auditor's confirmation happen outside.
import { accountSets } from "./accounts";
import { captionLabel, IMPAIRMENT, lineByName, STATEMENT_LINES, TRADE_RECEIVABLES } from "./catalogue";
import { groupByEntry, readJournalLines, readTrialBalance, type JournalLine, type TbRow } from "./ledger";
import { slotProblems } from "./load";
import { ALLOWED_CATEGORIES, classifyLines } from "./revenueCycle";
import { FIELD_SYNONYMS, SLOT_TEMPLATES } from "./templates";
import type {
  AccountMap,
  AccountMapping,
  ColumnMaps,
  EngagementSettings,
  LineCategory,
  Problem,
  SlotId,
  TradeReceivablesComponent,
  UploadedFile,
} from "./types";
import { FileReadError, sheetHeaders } from "./workbook";

/**
 * Checks a file (or, for the journal export, every monthly file) against its slot's schedule
 * template, through the confirmed column mapping when there is one. With settings, the client's
 * Word statements are checked for all four statements and their year columns, and the journal
 * export for covering every month of the period exactly once.
 */
export function checkFile(
  slot: SlotId,
  file: UploadedFile | UploadedFile[],
  options: { columnMap?: Record<string, string>; settings?: Pick<EngagementSettings, "periodStart" | "yearEnd"> } = {},
): Promise<Problem[]> {
  return slotProblems(slot, file, options.columnMap ?? {}, options.settings);
}

export type ColumnMatch = {
  /** Header → field, ready to confirm and save as the slot's column mapping. */
  columnMap: Record<string, string>;
  matched: { sheet: string; header: string; field: string; rule: "exact" | "synonym" }[];
  unmatched: { sheet: string; header: string }[];
  /** Required template fields no header matched. */
  missingFields: { sheet: string; field: string }[];
  problems: Problem[];
};

const normHeader = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

/** Matches each header of an uploaded file to its slot's template fields: exact names first, then synonyms. */
export function matchColumns(slot: SlotId, file: UploadedFile): ColumnMatch {
  const out: ColumnMatch = { columnMap: {}, matched: [], unmatched: [], missingFields: [], problems: [] };
  for (const template of SLOT_TEMPLATES[slot].sheets) {
    let found: ReturnType<typeof sheetHeaders>;
    try {
      found = sheetHeaders(file, template);
    } catch (e) {
      out.problems.push({ slot, file: file.name, code: "unreadable-file", message: e instanceof FileReadError ? e.message : String(e) });
      return out;
    }
    if (!found) {
      if (template.required !== false) out.problems.push({ slot, file: file.name, code: "template", message: `${file.name}: missing sheet "${template.name}".` });
      continue;
    }
    const fields = [...template.fields, ...(template.optionalFields ?? [])];
    const taken = new Set<string>();
    const pending: string[] = [];
    for (const header of found.headers) {
      const field = fields.find((f) => !taken.has(f) && normHeader(f) === normHeader(header));
      if (field) {
        taken.add(field);
        out.matched.push({ sheet: found.sheet, header, field, rule: "exact" });
        if (header !== field) out.columnMap[header] = field;
      } else pending.push(header);
    }
    for (const header of pending) {
      const field = fields.find((f) => !taken.has(f) && (FIELD_SYNONYMS[f] ?? []).includes(normHeader(header)));
      if (field) {
        taken.add(field);
        out.matched.push({ sheet: found.sheet, header, field, rule: "synonym" });
        out.columnMap[header] = field;
      } else out.unmatched.push({ sheet: found.sheet, header });
    }
    for (const f of template.fields) if (!taken.has(f)) out.missingFields.push({ sheet: found.sheet, field: f });
  }
  return out;
}

export type AccountSuggestion = AccountMapping & { account: string; name: string; rule: "carried-forward" | "tb-line-item" | "account-name" };

const ALLOWANCE_NAME = /allowance|provision|doubtful|impair|expected credit|\becl\b/i;
const NON_CURRENT = /non-?\s?current|long-?\s?term|after (one|1) year/i;
/** The class of property, plant and equipment an account name points to (KPMG's classes, plus motor vehicles). */
const ppeClass = (n: string) =>
  /\bland\b|building|freehold|leasehold/i.test(n)
    ? "Land and buildings"
    : /vehicle|\bmotor\b|\bcars?\b|\bvans?\b|\btrucks?\b/i.test(n)
      ? "Motor vehicles"
      : /fixture|fitting|furniture|office equipment/i.test(n)
        ? "Fixtures and fittings"
        : "Plant and equipment";

/**
 * Account name → note line, first match wins (so the order matters: "Bank loan interest" is a
 * finance cost, not cash; "Interest on lease liabilities" is a finance cost, not a lease liability).
 */
const NAME_RULES: [RegExp, string | ((name: string) => string)][] = [
  [/impairment|bad debt/i, IMPAIRMENT],
  [/prepayment|prepaid/i, "Prepayments"],
  [/other receivable|sundry receivable|(?<!call |bank |fixed |term |demand )deposit/i, "Other receivables"],
  [/receivable|debtor/i, TRADE_RECEIVABLES],
  [/interest (income|received|receivable)|finance income/i, "Finance income"],
  [/interest on lease|lease interest/i, "Interest on lease liabilities"],
  [/interest|finance (cost|charge)/i, "Interest on bank overdrafts and loans"],
  [/lease liabilit/i, (n) => (NON_CURRENT.test(n) ? "Lease liabilities (non-current)" : "Lease liabilities (current)")],
  [/overdraft/i, "Bank overdrafts"],
  [/loan|borrowing/i, (n) => (NON_CURRENT.test(n) ? "Bank loans (non-current)" : "Bank loans (current)")],
  [/right-of-use|\brou\b/i, "Right-of-use assets"],
  [/accumulated amorti[sz]ation|software|intangible|licen[cs]e|goodwill|patent|trademark/i, "Intangible assets"],
  [/accumulated depreciation|property|plant|machinery|equipment|vehicle|furniture|fixtures|fittings|building|\bland\b|\bppe\b|fixed asset/i, ppeClass],
  [/\bcash\b|\bbank\b|petty cash|call deposit|demand deposit/i, (n) => (/petty|cash (on|in) hand|\btill\b|float/i.test(n) ? "Cash on hand" : "Bank balances")],
  [/inventor|\bstock\b/i, "Inventories"],
  [/\bvat\b|\bgst\b|sales tax|payroll|\bpaye\b|social security|national insurance/i, "Other taxation and social security"],
  [/deferred tax (expense|charge|credit)/i, "Deferred tax expense"],
  [/tax (expense|charge)|^income tax$/i, "Current tax expense"],
  [/deferred tax/i, "Deferred tax liabilities"],
  [/corporation tax|current tax|income tax|tax payable/i, "Current tax liabilities"],
  [/provision|warranty/i, "Provisions"],
  [/accrual|accrued/i, "Accrued expenses"],
  [/trade (payable|creditor)|accounts payable|purchase ledger|^creditors?$/i, "Trade payables"],
  [/payable|creditor/i, "Other payables"],
  [/share capital|ordinary shares|share premium/i, "Share capital"],
  [/retained|accumulated (profit|loss)|dividend/i, "Retained earnings"],
  [/cost of (sales|goods)|purchases/i, "Cost of sales"],
  [/distribution|selling|freight|carriage|delivery|marketing|advertising/i, "Distribution costs"],
  [/other income|sundry income|rental income|sublet|grant income/i, "Other income"],
  [/revenue|\bsales\b|turnover/i, "Revenue"],
  [/administrative|\badmin\b|overhead|salar|wage|utilit|professional|insurance|depreciation|amorti[sz]ation|office|\brent\b/i, "Administrative expenses"],
];

/**
 * Suggests a statement line for every TB account: last year's confirmed mapping first, then the
 * TB's own "Line item" column, then the account name. Accounts no rule places are unmapped.
 */
export function suggestAccountMapping(
  tbFile: UploadedFile,
  options: { columnMap?: Record<string, string>; carriedForward?: AccountMap } = {},
): { suggestions: AccountSuggestion[]; unmapped: { account: string; name: string }[]; problems: Problem[] } {
  let tb: TbRow[];
  try {
    tb = readTrialBalance("currentTb", tbFile, options.columnMap ?? {});
  } catch (e) {
    return { suggestions: [], unmapped: [], problems: [{ slot: "currentTb", file: tbFile.name, code: "template", message: (e as Error).message }] };
  }
  const suggestions: AccountSuggestion[] = [];
  const unmapped: { account: string; name: string }[] = [];
  const component_ = (name: string): TradeReceivablesComponent => (ALLOWANCE_NAME.test(name) ? "loss-allowance" : "gross");
  for (const r of tb) {
    const rule = NAME_RULES.find(([re]) => re.test(r.name))?.[1];
    const byName = typeof rule === "function" ? rule(r.name) : rule;
    /**
     * A mapping under an earlier name that one face caption's note lines replaced (e.g. "Prepayments
     * and other receivables", "Trade and other payables") goes to the note line the account's name
     * points to within the same caption, else to the line that took the name over.
     */
    const resolve = (name: string) => {
      const l = lineByName(name);
      if (!l || l.name.toLowerCase() === name.trim().toLowerCase()) return l?.name;
      const named = byName ? lineByName(byName) : undefined;
      return named && named.statement === l.statement && named.caption === l.caption ? named.name : l.name;
    };
    const carried = options.carriedForward?.[r.account];
    const carriedLine = carried ? resolve(carried.lineItem) : undefined;
    if (carried && carriedLine) {
      const { component, ...rest } = carried;
      suggestions.push({ account: r.account, name: r.name, ...rest, lineItem: carriedLine, ...(carriedLine === TRADE_RECEIVABLES ? { component: component ?? component_(r.name) } : {}), rule: "carried-forward" });
      continue;
    }
    const fromTb = r.lineItem ? resolve(r.lineItem) : undefined;
    const line = fromTb ?? byName;
    if (!line) {
      unmapped.push({ account: r.account, name: r.name });
      continue;
    }
    suggestions.push({
      account: r.account,
      name: r.name,
      lineItem: line,
      ...(line === TRADE_RECEIVABLES ? { component: component_(r.name) } : {}),
      rule: fromTb ? "tb-line-item" : "account-name",
    });
  }
  return { suggestions, unmapped, problems: [] };
}

/** The note lines an account can be mapped to, with the face caption (as presented) and section each rolls up into. */
export const statementLines = () => STATEMENT_LINES.map((l) => ({ name: l.name, statement: l.statement, cycle: l.cycle, caption: captionLabel(l), section: l.section }));

export type UnclassifiedLine = {
  /** Stable line id: "entry|account|amount" ("#n" for repeats). Key classifications by it. */
  id: string;
  component: TradeReceivablesComponent;
  allowedCategories: LineCategory[];
  entry: string;
  date: string;
  account: string;
  accountName: string;
  description: string;
  /** Debit positive. */
  amount: number;
  /** The other lines of the same journal entry. */
  otherSide: { account: string; accountName: string; description: string; amount: number }[];
  /** A category the rules propose but leave to the auditor to confirm, with why. */
  suggestion?: { category: LineCategory; reason: string };
  file: string;
  row: number;
};

/**
 * Journal lines on the trade receivables accounts that no rule can classify, given the confirmed
 * column and account mappings. Each needs a confirmed category or a deferral before a run.
 */
export function listUnclassifiedLines(input: { journals: UploadedFile[]; currentTb: UploadedFile; columnMaps: ColumnMaps; accountMap: AccountMap }): {
  lines: UnclassifiedLine[];
  problems: Problem[];
} {
  let journals: JournalLine[];
  let tb: TbRow[];
  try {
    journals = input.journals.flatMap((f) => readJournalLines("journals", f, input.columnMaps.journals ?? {}));
    tb = readTrialBalance("currentTb", input.currentTb, input.columnMaps.currentTb ?? {});
  } catch (e) {
    return { lines: [], problems: [{ code: "template", message: (e as Error).message }] };
  }
  const sets = accountSets(input.accountMap, tb);
  const { unplaced } = classifyLines(journals, sets, {});
  const byEntry = groupByEntry(journals);
  const strip = (l: JournalLine) => ({ account: l.account, accountName: l.accountName, description: l.description, amount: l.amount });
  /** Receivables moved in from a suspense account: a reclassification, until the auditor knows what the suspense balance was. */
  const suggestionFor = (l: (typeof unplaced)[number]): UnclassifiedLine["suggestion"] => {
    const others = (byEntry.get(l.entry) ?? []).filter((x) => x.account !== l.account);
    if (l.component !== "gross" || !others.length || !others.every((x) => sets.suspense.has(x.account))) return undefined;
    return {
      category: "reclassification",
      reason:
        "The other side of this entry is a suspense account, so the ledger records no sale: the amount was moved from suspense into receivables. Find out what the suspense balance represents. If it is income that was never recorded, propose an adjustment (Dr suspense / Cr revenue) instead of treating it as a credit sale.",
    };
  };
  return {
    lines: unplaced.map((l) => ({
      id: l.id,
      component: l.component,
      allowedCategories: ALLOWED_CATEGORIES[l.component],
      entry: l.entry,
      date: l.date,
      account: l.account,
      accountName: l.accountName,
      description: l.description,
      amount: l.amount,
      otherSide: (byEntry.get(l.entry) ?? []).filter((x) => x.account !== l.account).map(strip),
      file: l.file,
      row: l.row,
      suggestion: suggestionFor(l),
    })),
    problems: [],
  };
}
