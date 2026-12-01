// Checks and reads an engagement's files; every problem is named, never thrown.
import { CYCLES, lineByName, TRADE_RECEIVABLES } from "./catalogue";
import { readJournalLines, readListing, readProvisionMatrix, readRollforward, readTrialBalance, type JournalLine, type ListingRow, type TbRow } from "./ledger";
import { monthsOf } from "./money";
import type { ScheduleFile } from "./revenueCycle";
import { readStatements, type PresentedStatements } from "./statementsReader";
import { RUN_SLOTS, SLOT_TEMPLATES } from "./templates";
import type { AccountMap, ColumnMaps, EngagementFiles, EngagementSettings, PriorYear, Problem, SlotId, UploadedFile } from "./types";
import { checkSheet, FileReadError } from "./workbook";

export type Loaded = {
  tb: TbRow[];
  tbFile: string;
  journals: JournalLine[];
  /** Null when the revenue cycle is not chosen (its files are not read). */
  listing: { file: string; rows: ListingRow[] } | null;
  arSchedule: ScheduleFile | null;
  revenueSchedule: ScheduleFile | null;
  matrix: { file: string; matrix: ReturnType<typeof readProvisionMatrix>["matrix"]; assessed: ReturnType<typeof readProvisionMatrix>["assessed"] } | null;
  statements: PresentedStatements;
};

export const yearOf = (iso: string) => Number(iso.slice(0, 4));

function guard<T>(slot: SlotId, file: UploadedFile, read: () => T): { value: T } | { problem: Problem } {
  try {
    return { value: read() };
  } catch (e) {
    const message = e instanceof FileReadError ? e.message : `${file.name} could not be read (${(e as Error).message}).`;
    return { problem: { slot, file: file.name, code: e instanceof FileReadError ? "unreadable-file" : "template", message } };
  }
}

/** Problems with one file (or the journal export's files) against its slot's schedule template. */
export async function slotProblems(
  slot: SlotId,
  input: UploadedFile | UploadedFile[],
  columnMap: Record<string, string>,
  settings?: Pick<EngagementSettings, "periodStart" | "yearEnd">,
): Promise<Problem[]> {
  const template = SLOT_TEMPLATES[slot];
  const files = Array.isArray(input) ? input : [input];
  const problems: Problem[] = [];
  if (!files.length) return [{ slot, code: "missing-file", message: `${template.label} is missing: ${template.description}.` }];
  if (template.format === "docx") {
    if (!settings) return [];
    const year = yearOf(settings.yearEnd) - (slot === "priorYearStatements" ? 1 : 0);
    for (const f of files) {
      const r = await readStatements(f, { current: year, comparative: year - 1 });
      problems.push(...r.problems.map((message) => ({ slot, file: f.name, code: (/could not be read/.test(message) ? "unreadable-file" : "template") as Problem["code"], message })));
    }
    return problems;
  }
  for (const f of files) {
    const r = guard(slot, f, () => template.sheets.flatMap((s) => checkSheet(f, s, columnMap)));
    if ("problem" in r) problems.push(r.problem);
    else problems.push(...r.value.map((message) => ({ slot, file: f.name, code: "template" as const, message })));
  }
  if (slot === "journals" && settings && !problems.length) problems.push(...journalMonthProblems(files, columnMap, settings));
  return problems;
}

/** The journal export must cover every month of the period exactly once, with nothing outside it. */
function journalMonthProblems(files: UploadedFile[], columnMap: Record<string, string>, settings: Pick<EngagementSettings, "periodStart" | "yearEnd">): Problem[] {
  const problems: Problem[] = [];
  const filesByMonth = new Map<string, string[]>();
  for (const f of files) {
    const lines = readJournalLines("journals", f, columnMap);
    const outside = lines.filter((l) => !/^\d{4}-\d{2}-\d{2}$/.test(l.date) || l.date < settings.periodStart || l.date > settings.yearEnd);
    if (outside.length) {
      problems.push({
        slot: "journals",
        file: f.name,
        code: "journal-months",
        message: `${f.name}: ${outside.length} journal line(s) are dated outside the period ${settings.periodStart} to ${settings.yearEnd} (e.g. row ${outside[0].row}, "${outside[0].date}").`,
      });
    }
    for (const m of new Set(lines.map((l) => l.date.slice(0, 7)))) filesByMonth.set(m, [...(filesByMonth.get(m) ?? []), f.name]);
  }
  for (const m of monthsOf(settings.periodStart, settings.yearEnd)) {
    const fs = filesByMonth.get(m) ?? [];
    if (!fs.length) problems.push({ slot: "journals", code: "journal-months", message: `The journal export has no lines for ${m}.` });
    if (fs.length > 1) problems.push({ slot: "journals", code: "journal-months", message: `${m} appears in more than one journal file (${fs.join(", ")}).` });
  }
  return problems;
}

const asList = (files: EngagementFiles, slot: SlotId): UploadedFile[] => {
  const v = files[slot as keyof EngagementFiles];
  return v == null ? [] : Array.isArray(v) ? v : [v];
};

/**
 * Reads every file a run needs, or names every problem. A cycle's own files (SlotTemplate.cycle) are
 * required, checked and read only when the cycle is chosen; absent `chosen` means every cycle.
 */
export async function loadFiles(
  files: EngagementFiles,
  columnMaps: ColumnMaps,
  settings: EngagementSettings,
  chosen?: Set<string>,
): Promise<{ loaded: Loaded; problems: [] } | { loaded: null; problems: Problem[] }> {
  const problems: Problem[] = [];
  const read = (slot: SlotId) => {
    const cycle = SLOT_TEMPLATES[slot].cycle;
    return !cycle || !chosen || chosen.has(cycle);
  };
  for (const slot of RUN_SLOTS.filter(read)) {
    const list = asList(files, slot);
    if (!list.length) {
      if (SLOT_TEMPLATES[slot].required) problems.push({ slot, code: "missing-file", message: `${SLOT_TEMPLATES[slot].label} is missing: ${SLOT_TEMPLATES[slot].description}.` });
      continue;
    }
    problems.push(...(await slotProblems(slot, list, columnMaps[slot] ?? {}, settings)));
  }
  if (problems.length) return { loaded: null, problems };

  const map = (slot: SlotId) => columnMaps[slot] ?? {};
  const year = yearOf(settings.yearEnd);
  const statements = await readStatements(files.clientStatements!, { current: year, comparative: year - 1 });
  const schedule = (slot: "arSchedule" | "revenueSchedule", sheets: string[]): ScheduleFile | null => {
    const f = files[slot];
    if (!f) return null;
    return { file: f.name, lines: readJournalLines(slot, f, map(slot)), rollforwards: Object.fromEntries(sheets.map((s) => [s, readRollforward(slot, f, s, map(slot))])) };
  };
  return {
    loaded: {
      tb: readTrialBalance("currentTb", files.currentTb!, map("currentTb")),
      tbFile: files.currentTb!.name,
      journals: files.journals!.flatMap((f) => readJournalLines("journals", f, map("journals"))),
      listing: read("agedListing") ? { file: files.agedListing!.name, rows: readListing(files.agedListing!, map("agedListing")) } : null,
      arSchedule: read("arSchedule") ? schedule("arSchedule", ["Rollforward", "Allowance rollforward"]) : null,
      revenueSchedule: read("revenueSchedule") ? schedule("revenueSchedule", ["Rollforward"]) : null,
      matrix:
        read("provisionMatrix") && files.provisionMatrix ? { file: files.provisionMatrix.name, ...readProvisionMatrix(files.provisionMatrix, map("provisionMatrix")) } : null,
      statements: statements.statements!,
    },
    problems: [],
  };
}

/** Every TB account (and every account with an opening balance) must map to a known statement line. */
export function accountMapProblems(tb: { account: string; name: string }[], prior: PriorYear | null, accountMap: AccountMap): Problem[] {
  const problems: Problem[] = [];
  const names = new Map(tb.map((r) => [r.account, r.name]));
  const accounts = new Set([...tb.map((r) => r.account), ...Object.entries(prior?.balances ?? {}).filter(([, v]) => v !== 0).map(([a]) => a)]);
  for (const a of [...accounts].sort()) {
    const m = accountMap[a];
    const label = `Account ${a}${names.get(a) ? ` ${names.get(a)}` : ""}`;
    if (!m) {
      problems.push({ code: "unmapped-account", message: `${label} is not mapped to a statement line.` });
      continue;
    }
    const line = lineByName(m.lineItem);
    if (!line) {
      problems.push({ code: "unknown-line-item", message: `${label} is mapped to "${m.lineItem}", which is not a statement line of the template.` });
      continue;
    }
    if (line.name === TRADE_RECEIVABLES && m.component !== "gross" && m.component !== "loss-allowance") {
      problems.push({ code: "missing-component", message: `${label} is mapped to Trade receivables without saying whether it is gross receivables or the loss allowance.` });
    }
  }
  return problems;
}

export function settingsProblems(s: EngagementSettings): Problem[] {
  const out: string[] = [];
  const date = /^\d{4}-\d{2}-\d{2}$/;
  if (!date.test(s.periodStart ?? "")) out.push("Period start must be a date like 2026-01-01.");
  if (!date.test(s.yearEnd ?? "")) out.push("Year-end must be a date like 2026-12-31.");
  if (date.test(s.periodStart ?? "") && date.test(s.yearEnd ?? "") && s.periodStart > s.yearEnd) out.push("Period start must be before the year-end.");
  if (s.presentationUnit !== 1 && s.presentationUnit !== 1000) out.push("Presentation unit must be 1 or 1000.");
  if (!(s.performanceMateriality > 0)) out.push("Performance materiality must be a positive number.");
  if (!(s.clearlyTrivial > 0)) out.push("Clearly trivial must be a positive number.");
  if (s.clearlyTrivial >= s.performanceMateriality) out.push("Clearly trivial must be below performance materiality.");
  if (!(s.fluctuationPercent >= 0) || !(s.fluctuationAmount >= 0)) out.push("Fluctuation thresholds must be zero or more.");
  // A group only changes the statement titles ("Consolidated …"): the client provides a consolidated TB.
  if (s.group != null && typeof s.group !== "boolean") out.push("Group must be true or false.");
  return out.map((message) => ({ code: "settings", message }));
}

/** The cycles chosen for a run must be cycles of the template. */
export function cycleProblems(cycles: string[] | undefined): Problem[] {
  if (cycles == null) return [];
  if (!Array.isArray(cycles)) return [{ code: "settings", message: "The chosen cycles must be a list of cycle names." }];
  const known = new Set(CYCLES.map((c) => c.name));
  return cycles.filter((c) => !known.has(c)).map((c) => ({ code: "settings", message: `"${c}" is not a cycle of the statements template (${CYCLES.map((x) => x.name).join(", ")}).` }));
}
