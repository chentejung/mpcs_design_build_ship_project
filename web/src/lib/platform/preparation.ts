import type { SupabaseClient } from "@supabase/supabase-js";
import {
  accountTargets as engineTargets,
  checkFile,
  listUnclassifiedLines,
  mappingOfTarget,
  matchColumns,
  RUN_SLOTS,
  SLOT_TEMPLATES,
  suggestAccountMapping,
  targetOfMapping,
  type AccountMap,
  type AccountMapping,
  type ColumnMaps,
  type Problem,
  type SlotId,
  type SlotTemplate,
  type UnclassifiedLine,
  type UploadedFile,
} from "@/lib/engine";
import {
  downloadVersion,
  latestFileVersions,
  loadAccountMap,
  loadClassifications,
  loadColumnMaps,
  loadConfirmations,
  loadCycleChoice,
  type CycleChoice,
  type FileVersion,
  type StepConfirmation,
} from "./workspace";
import { CLASSIFYING_CYCLE, normaliseCycles } from "./cycles";
import type { TargetGroup } from "./notes";

export type { TargetGroup } from "./notes";

/**
 * done: confirmed by the auditor for the current inputs; review: everything is resolved by rules or
 * carried-forward mappings, but nobody has confirmed it yet; todo: something needs a choice; redo:
 * confirmed earlier, but a file or an earlier step changed since; locked: an earlier step isn't done;
 * skipped: not needed for the chosen cycles.
 */
export type StepStatus = "done" | "review" | "todo" | "redo" | "locked" | "skipped";

export type SlotState = { template: SlotTemplate; required: boolean; version: FileVersion | null; problems: Problem[] };

/** One header of one file (a header repeated on several sheets is one row: the mapping is per header). */
export type ColumnRow = { slot: SlotId; sheet: string; sheets: string[]; header: string; field: string | null; source: "confirmed" | "exact" | "synonym" | null };
export type ColumnSlot = { slot: SlotId; label: string; fields: string[]; rows: ColumnRow[]; done: boolean; problems: Problem[] };

export type AccountRow = { account: string; name: string; target: string | null; source: "confirmed" | "rule" | null };
export type LineRow = UnclassifiedLine & { category: string | null; source: string | null };

export type OpeningState = "completed-engagement" | "prior-year-files" | "pending";

/** A confirmable step: whether nothing needs a choice, and the auditor's confirmation if any. */
export type StepState = { status: StepStatus; resolved: boolean; confirmation: StepConfirmation | null };

export type Preparation = {
  opening: OpeningState;
  /**
   * Every slot the examination reads: the engagement files (the prior-year ones only when needed)
   * and the chosen cycles' files; never additional resources.
   */
  slots: SlotState[];
  /** The newest file version of each examined slot: what a confirmation is made against. */
  basis: string[];
  /** The engagement files every cycle shares. */
  engagementFiles: { status: "done" | "todo" };
  /** The cycles the auditor chose (null until chosen), in presentation order. */
  cycles: { status: StepStatus; chosen: string[] | null; choice: CycleChoice | null };
  /** The chosen cycles' own files; skipped when none of them asks for any. */
  cycleFiles: { status: StepStatus };
  /** Every file is in and the cycles are chosen: the mapping steps can start. */
  files: { status: "done" | "todo" };
  columns: StepState & { slots: ColumnSlot[] };
  accounts: StepState & { rows: AccountRow[]; targets: string[] };
  /** Only when the cycle holding trade receivables is chosen; otherwise skipped. */
  classification: StepState & { needed: boolean; rows: LineRow[]; problems: Problem[] };
  ready: boolean;
};

const PRIOR_SLOTS: SlotId[] = ["priorYearTb", "priorYearStatements"];

/**
 * The slots in play: the engagement files (the prior-year ones unless last year was completed on the
 * platform) and the files of the chosen cycles. Before any cycle is chosen, only the engagement files.
 */
export function slotsInPlay(chosen: readonly string[] | null, opening: OpeningState): SlotId[] {
  const picked = new Set(chosen ?? []);
  const run = RUN_SLOTS.filter((s) => {
    const cycle = SLOT_TEMPLATES[s].cycle;
    return !cycle || picked.has(cycle);
  });
  return [...run, ...(opening === "completed-engagement" ? [] : PRIOR_SLOTS)];
}

/** Where the two file steps and the cycle choice stand, from which slots have a file. */
export function fileSteps(o: { slots: Pick<SlotState, "template" | "required" | "version">[]; opening: OpeningState; chosen: readonly string[] | null }) {
  const missing = (s: Pick<SlotState, "template" | "required" | "version">) => s.required && !s.version;
  const engagement: "done" | "todo" = o.opening === "pending" || o.slots.some((s) => !s.template.cycle && missing(s)) ? "todo" : "done";
  const cycles: StepStatus = o.chosen?.length ? "done" : engagement === "done" ? "todo" : "locked";
  const own = o.slots.filter((s) => s.template.cycle);
  const cycleFiles: StepStatus = engagement !== "done" || cycles !== "done" ? "locked" : !own.some((s) => s.required) ? "skipped" : own.some(missing) ? "todo" : "done";
  const files: "done" | "todo" = engagement === "done" && cycles === "done" && (cycleFiles === "done" || cycleFiles === "skipped") ? "done" : "todo";
  return { engagement, cycles, cycleFiles, files };
}

const sorted = (a: string[]) => [...a].sort();
const sameBasis = (a: string[], b: string[]) => {
  const [x, y] = [sorted(a), sorted(b)];
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/**
 * A confirmable step's status. A confirmation is current when it was made against today's newest
 * file versions, no earlier than the previous step's confirmation, and saved every choice the step
 * now shows (`saved: false` when a row has no saved choice, e.g. one this step did not list then).
 */
export function stepStatus(o: { unlocked: boolean; resolved: boolean; confirmation: StepConfirmation | null; basis: string[]; previousConfirmedAt?: string | null; saved?: boolean }): StepStatus {
  const c = o.confirmation;
  const current =
    !!c && o.saved !== false && sameBasis(c.basis, o.basis) && (!o.previousConfirmedAt || Date.parse(c.confirmed_at) >= Date.parse(o.previousConfirmedAt));
  if (!o.unlocked) return c ? "redo" : "locked";
  if (o.resolved) return current ? "done" : c ? "redo" : "review";
  return c ? "redo" : "todo";
}

/** Whether a slot must have a file: every examined slot, the prior-year ones only while there is no completed prior engagement. */
export const isRequired = (t: SlotTemplate, opening: OpeningState) => !t.reference && (t.required || (!!t.firstYearOnly && opening !== "completed-engagement"));

/** Account-mapping targets: the note lines of the statements template (the engine's catalogue). */
export function accountTargets(): string[] {
  return engineTargets().map((t) => t.target);
}

/** The account-mapping targets grouped under the face caption they are presented in. */
export function targetGroups(): TargetGroup[] {
  const groups: TargetGroup[] = [];
  for (const t of engineTargets()) {
    const g = groups.find((x) => x.note === t.note && x.statement === t.statement);
    if (g) g.targets.push(t.target);
    else groups.push({ note: t.note, statement: t.statement, cycle: t.cycle, targets: [t.target] });
  }
  return groups;
}

export function targetOf(m: AccountMapping): string {
  return targetOfMapping(m) ?? m.lineItem;
}

export function mappingOf(target: string): AccountMapping {
  return mappingOfTarget(target) ?? { lineItem: target };
}

/**
 * The account mapping step's rows: every account on the current trial balance and, when the opening
 * balances come from last year's uploaded trial balance, every account on it too. An account cleared
 * during the year (e.g. a loan now wholly due within one year) is on last year's TB only, and the
 * opening balances can't be built until it is mapped. Sorted by account; a row's source is
 * "confirmed" when the client's saved mapping holds it.
 */
export function accountRowsFor(tbs: { currentTb: UploadedFile; priorYearTb?: UploadedFile }, columnMaps: ColumnMaps, accountMap: AccountMap): AccountRow[] {
  const rows = new Map<string, AccountRow>();
  for (const slot of ["currentTb", "priorYearTb"] as const) {
    const tb = tbs[slot];
    if (!tb) continue;
    const s = suggestAccountMapping(tb, { columnMap: columnMaps[slot], carriedForward: accountMap });
    const found: AccountRow[] = [
      ...s.suggestions.map((x) => ({ account: x.account, name: x.name, target: targetOf(x), source: (x.rule === "carried-forward" ? "confirmed" : "rule") as AccountRow["source"] })),
      ...s.unmapped.map((u) => ({ account: u.account, name: u.name, target: null, source: null })),
    ];
    for (const r of found) if (!rows.has(r.account)) rows.set(r.account, r);
  }
  return [...rows.values()].sort((a, b) => a.account.localeCompare(b.account));
}

/**
 * Where an engagement's preparation stands: files, column mapping, account mapping and
 * classification, each worked out from the newest file versions, the confirmed mappings and the
 * auditor's confirmation of each step.
 */
export async function getPreparation(db: SupabaseClient, engagement: { id: string; client_id: string; period_start: string; year_end: string }): Promise<Preparation> {
  const [versions, columnMaps, accountMap, classifications, confirmations, choice, priorRpc] = await Promise.all([
    latestFileVersions(db, engagement.id),
    loadColumnMaps(db, engagement.client_id),
    loadAccountMap(db, engagement.client_id),
    loadClassifications(db, engagement.id),
    loadConfirmations(db, engagement.id),
    loadCycleChoice(db, engagement.id),
    db.rpc("prior_year_position", { p_engagement_id: engagement.id }),
  ]);
  const settings = { periodStart: engagement.period_start, yearEnd: engagement.year_end };

  const opening: OpeningState = priorRpc.data ? "completed-engagement" : versions.priorYearTb && versions.priorYearStatements ? "prior-year-files" : "pending";
  const chosen = choice ? normaliseCycles(choice.cycles) : null;
  const slotIds = slotsInPlay(chosen, opening);
  const basis = sorted(slotIds.map((s) => versions[s]?.id).filter((v): v is string => !!v));

  const downloaded: Partial<Record<SlotId, UploadedFile[]>> = {};
  await Promise.all(
    slotIds.map(async (s) => {
      const v = versions[s];
      if (v) downloaded[s] = await downloadVersion(db, v);
    }),
  );

  // Column matches by rule, overridden by what the auditor confirmed.
  const matches = Object.fromEntries(slotIds.filter((s) => downloaded[s] && SLOT_TEMPLATES[s].format === "xlsx").map((s) => [s, matchColumns(s, downloaded[s]![0])])) as Partial<
    Record<SlotId, ReturnType<typeof matchColumns>>
  >;
  const effectiveMaps: ColumnMaps = Object.fromEntries(slotIds.map((s) => [s, { ...(matches[s]?.columnMap ?? {}), ...(columnMaps[s] ?? {}) }]));

  const slots: SlotState[] = await Promise.all(
    slotIds.map(async (s) => {
      const files = downloaded[s];
      const problems = files ? await checkFile(s, s === "journals" ? files : files[0], { columnMap: effectiveMaps[s], settings }) : [];
      return { template: SLOT_TEMPLATES[s], required: isRequired(SLOT_TEMPLATES[s], opening), version: versions[s] ?? null, problems };
    }),
  );

  const fs = fileSteps({ slots, opening, chosen });
  const files = { status: fs.files };

  // Column mapping: every uploaded spreadsheet's headers.
  const columnSlots: ColumnSlot[] = [];
  for (const s of slotIds) {
    const t = SLOT_TEMPLATES[s];
    const f = downloaded[s];
    const match = matches[s];
    if (!f || !match) continue;
    const confirmed = columnMaps[s] ?? {};
    const byHeader = new Map<string, ColumnRow>();
    const add = (r: Omit<ColumnRow, "sheets">) => {
      const seen = byHeader.get(r.header);
      if (seen) seen.sheets.push(r.sheet);
      else byHeader.set(r.header, { ...r, sheets: [r.sheet] });
    };
    for (const m of match.matched) add({ slot: s, sheet: m.sheet, header: m.header, field: confirmed[m.header] ?? m.field, source: confirmed[m.header] ? "confirmed" : m.rule });
    for (const u of match.unmatched) add({ slot: s, sheet: u.sheet, header: u.header, field: confirmed[u.header] ?? null, source: confirmed[u.header] ? "confirmed" : null });
    const rows = [...byHeader.values()];
    const problems = await checkFile(s, s === "journals" ? f : f[0], { columnMap: effectiveMaps[s] });
    const templateProblems = problems.filter((p) => p.code === "template");
    columnSlots.push({
      slot: s,
      label: t.label,
      fields: [...new Set(t.sheets.flatMap((sh) => [...sh.fields, ...(sh.optionalFields ?? [])]))],
      rows,
      done: !templateProblems.length,
      problems: templateProblems,
    });
  }
  const columnsConfirmation = confirmations.columns ?? null;
  const columnsResolved = files.status === "done" && columnSlots.every((c) => c.done);
  const columnsStatus = stepStatus({ unlocked: files.status === "done", resolved: columnsResolved, confirmation: columnsConfirmation, basis });
  const columns = { status: columnsStatus, resolved: columnsResolved, confirmation: columnsConfirmation, slots: columnSlots };
  const columnsDone = columnsStatus === "done";

  // Account mapping: every account on the current trial balance, and on last year's uploaded one.
  let accountRows: AccountRow[] = [];
  if (downloaded.currentTb && columnsDone) {
    accountRows = accountRowsFor({ currentTb: downloaded.currentTb[0], priorYearTb: downloaded.priorYearTb?.[0] }, columnMaps, accountMap);
  }
  const accountsConfirmation = confirmations.accounts ?? null;
  const accountsResolved = columnsDone && accountRows.length > 0 && accountRows.every((r) => r.target);
  const accountsStatus = stepStatus({
    unlocked: columnsDone,
    resolved: accountsResolved,
    confirmation: accountsConfirmation,
    basis,
    previousConfirmedAt: columnsConfirmation?.confirmed_at,
    // Confirming saves every row; a row still unsaved (e.g. listed since) needs confirming again.
    saved: accountRows.every((r) => r.source === "confirmed"),
  });
  const accounts = { status: accountsStatus, resolved: accountsResolved, confirmation: accountsConfirmation, rows: accountRows, targets: accountTargets() };
  const accountsDone = accountsStatus === "done";

  // Classification: journal lines on the revenue-cycle accounts the rules can't place, only when
  // that cycle is chosen.
  const needed = !!chosen?.includes(CLASSIFYING_CYCLE);
  let lineRows: LineRow[] = [];
  let lineProblems: Problem[] = [];
  if (needed && accountsDone && downloaded.journals && downloaded.currentTb) {
    const listed = listUnclassifiedLines({ journals: downloaded.journals, currentTb: downloaded.currentTb[0], columnMaps, accountMap });
    lineProblems = listed.problems;
    lineRows = listed.lines.map((l) => ({ ...l, category: classifications[l.id]?.category ?? null, source: classifications[l.id] ? (classifications[l.id].aiSuggested ? "ai" : "manual") : null }));
  }
  const classificationConfirmation = confirmations.classification ?? null;
  const classificationResolved = accountsDone && !lineProblems.length && lineRows.every((r) => r.category);
  // Not needed once cycles without the revenue cycle are chosen; locked until any are.
  const classificationStatus: StepStatus = !needed
    ? chosen
      ? "skipped"
      : "locked"
    : stepStatus({
        unlocked: accountsDone,
        resolved: classificationResolved,
        confirmation: classificationConfirmation,
        basis,
        previousConfirmedAt: accountsConfirmation?.confirmed_at,
      });
  const classification = { status: classificationStatus, needed, resolved: classificationResolved, confirmation: classificationConfirmation, rows: lineRows, problems: lineProblems };

  return {
    opening,
    slots,
    basis,
    engagementFiles: { status: fs.engagement },
    cycles: { status: fs.cycles, chosen, choice },
    cycleFiles: { status: fs.cycleFiles },
    files,
    columns,
    accounts,
    classification,
    ready: files.status === "done" && accountsDone && (classificationStatus === "done" || classificationStatus === "skipped"),
  };
}
