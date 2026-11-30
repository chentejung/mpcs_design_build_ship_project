import type { SupabaseClient } from "@supabase/supabase-js";
import {
  checkFile,
  listUnclassifiedLines,
  matchColumns,
  RUN_SLOTS,
  SLOT_TEMPLATES,
  statementLines,
  suggestAccountMapping,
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
  type FileVersion,
  type StepConfirmation,
} from "./workspace";

/**
 * done: confirmed by the auditor for the current inputs; review: everything is resolved by rules or
 * carried-forward mappings, but nobody has confirmed it yet; todo: something needs a choice; redo:
 * confirmed earlier, but a file or an earlier step changed since; locked: an earlier step isn't done.
 */
export type StepStatus = "done" | "review" | "todo" | "redo" | "locked";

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
  /** Every slot the examination reads (the prior-year files only when needed); never additional resources. */
  slots: SlotState[];
  /** The newest file version of each examined slot: what a confirmation is made against. */
  basis: string[];
  files: { status: "done" | "todo" };
  columns: StepState & { slots: ColumnSlot[] };
  accounts: StepState & { rows: AccountRow[]; targets: string[] };
  classification: StepState & { rows: LineRow[]; problems: Problem[] };
  ready: boolean;
};

const PRIOR_SLOTS: SlotId[] = ["priorYearTb", "priorYearStatements"];

const sorted = (a: string[]) => [...a].sort();
const sameBasis = (a: string[], b: string[]) => {
  const [x, y] = [sorted(a), sorted(b)];
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/**
 * A confirmable step's status. A confirmation is current when it was made against today's newest
 * file versions and no earlier than the previous step's confirmation.
 */
export function stepStatus(o: { unlocked: boolean; resolved: boolean; confirmation: StepConfirmation | null; basis: string[]; previousConfirmedAt?: string | null }): StepStatus {
  const c = o.confirmation;
  const current = !!c && sameBasis(c.basis, o.basis) && (!o.previousConfirmedAt || Date.parse(c.confirmed_at) >= Date.parse(o.previousConfirmedAt));
  if (!o.unlocked) return c ? "redo" : "locked";
  if (o.resolved) return current ? "done" : c ? "redo" : "review";
  return c ? "redo" : "todo";
}

/** Whether a slot must have a file: every examined slot, the prior-year ones only while there is no completed prior engagement. */
export const isRequired = (t: SlotTemplate, opening: OpeningState) => !t.reference && (t.required || (!!t.firstYearOnly && opening !== "completed-engagement"));

/** Account-mapping targets: statement lines, with trade receivables split into its two components. */
export function accountTargets(): string[] {
  return statementLines().flatMap((l) => (l.name === "Trade receivables" ? ["Trade receivables (gross)", "Trade receivables (loss allowance)"] : [l.name]));
}

export function targetOf(m: AccountMapping): string {
  if (m.lineItem === "Trade receivables") return m.component === "loss-allowance" ? "Trade receivables (loss allowance)" : "Trade receivables (gross)";
  return m.lineItem;
}

export function mappingOf(target: string): AccountMapping {
  if (target === "Trade receivables (gross)") return { lineItem: "Trade receivables", component: "gross" };
  if (target === "Trade receivables (loss allowance)") return { lineItem: "Trade receivables", component: "loss-allowance" };
  return { lineItem: target };
}

/**
 * Where an engagement's preparation stands: files, column mapping, account mapping and
 * classification, each worked out from the newest file versions, the confirmed mappings and the
 * auditor's confirmation of each step.
 */
export async function getPreparation(db: SupabaseClient, engagement: { id: string; client_id: string; period_start: string; year_end: string }): Promise<Preparation> {
  const [versions, columnMaps, accountMap, classifications, confirmations, priorRpc] = await Promise.all([
    latestFileVersions(db, engagement.id),
    loadColumnMaps(db, engagement.client_id),
    loadAccountMap(db, engagement.client_id),
    loadClassifications(db, engagement.id),
    loadConfirmations(db, engagement.id),
    db.rpc("prior_year_position", { p_engagement_id: engagement.id }),
  ]);
  const settings = { periodStart: engagement.period_start, yearEnd: engagement.year_end };

  const opening: OpeningState = priorRpc.data ? "completed-engagement" : versions.priorYearTb && versions.priorYearStatements ? "prior-year-files" : "pending";
  const slotIds = [...RUN_SLOTS, ...(opening === "completed-engagement" ? [] : PRIOR_SLOTS)];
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

  const requiredMissing = slots.some((s) => s.required && !s.version) || opening === "pending";
  const files = { status: (requiredMissing ? "todo" : "done") as "done" | "todo" };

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

  // Account mapping: every account on the current trial balance.
  let accountRows: AccountRow[] = [];
  if (downloaded.currentTb && columnsDone) {
    const s = suggestAccountMapping(downloaded.currentTb[0], { columnMap: columnMaps.currentTb, carriedForward: accountMap });
    accountRows = [
      ...s.suggestions.map((x) => ({ account: x.account, name: x.name, target: targetOf(x), source: (x.rule === "carried-forward" ? "confirmed" : "rule") as AccountRow["source"] })),
      ...s.unmapped.map((u) => ({ account: u.account, name: u.name, target: null, source: null })),
    ].sort((a, b) => a.account.localeCompare(b.account));
  }
  const accountsConfirmation = confirmations.accounts ?? null;
  const accountsResolved = columnsDone && accountRows.length > 0 && accountRows.every((r) => r.target);
  const accountsStatus = stepStatus({
    unlocked: columnsDone,
    resolved: accountsResolved,
    confirmation: accountsConfirmation,
    basis,
    previousConfirmedAt: columnsConfirmation?.confirmed_at,
  });
  const accounts = { status: accountsStatus, resolved: accountsResolved, confirmation: accountsConfirmation, rows: accountRows, targets: accountTargets() };
  const accountsDone = accountsStatus === "done";

  // Classification: journal lines on the revenue-cycle accounts the rules can't place.
  let lineRows: LineRow[] = [];
  let lineProblems: Problem[] = [];
  if (accountsDone && downloaded.journals && downloaded.currentTb) {
    const listed = listUnclassifiedLines({ journals: downloaded.journals, currentTb: downloaded.currentTb[0], columnMaps, accountMap });
    lineProblems = listed.problems;
    lineRows = listed.lines.map((l) => ({ ...l, category: classifications[l.id]?.category ?? null, source: classifications[l.id] ? (classifications[l.id].aiSuggested ? "ai" : "manual") : null }));
  }
  const classificationConfirmation = confirmations.classification ?? null;
  const classificationResolved = accountsDone && !lineProblems.length && lineRows.every((r) => r.category);
  const classificationStatus = stepStatus({
    unlocked: accountsDone,
    resolved: classificationResolved,
    confirmation: classificationConfirmation,
    basis,
    previousConfirmedAt: accountsConfirmation?.confirmed_at,
  });
  const classification = { status: classificationStatus, resolved: classificationResolved, confirmation: classificationConfirmation, rows: lineRows, problems: lineProblems };

  return { opening, slots, basis, files, columns, accounts, classification, ready: files.status === "done" && classificationStatus === "done" };
}
