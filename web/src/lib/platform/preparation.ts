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
  type Problem,
  type SlotId,
  type SlotTemplate,
  type UnclassifiedLine,
  type UploadedFile,
} from "@/lib/engine";
import { downloadVersion, latestFileVersions, loadAccountMap, loadClassifications, loadColumnMaps, type FileVersion } from "./workspace";

export type StepStatus = "done" | "todo" | "locked";

export type SlotState = { template: SlotTemplate; version: FileVersion | null; problems: Problem[] };

export type ColumnRow = { slot: SlotId; sheet: string; header: string; field: string | null; source: "confirmed" | "exact" | "synonym" | null };
export type ColumnSlot = { slot: SlotId; label: string; fields: string[]; rows: ColumnRow[]; done: boolean; problems: Problem[] };

export type AccountRow = { account: string; name: string; target: string | null; source: "confirmed" | "rule" | null };
export type LineRow = UnclassifiedLine & { category: string | null; source: string | null };

export type OpeningState = "completed-engagement" | "prior-year-files" | "pending";

export type Preparation = {
  opening: OpeningState;
  slots: SlotState[];
  columns: { status: StepStatus; slots: ColumnSlot[] };
  accounts: { status: StepStatus; rows: AccountRow[]; targets: string[] };
  classification: { status: StepStatus; rows: LineRow[]; problems: Problem[] };
  files: { status: StepStatus };
  ready: boolean;
};

const PRIOR_SLOTS: SlotId[] = ["priorYearTb", "priorYearStatements"];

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
 * classification, each worked out from the newest file versions and the confirmed mappings.
 */
export async function getPreparation(db: SupabaseClient, engagement: { id: string; client_id: string; period_start: string; year_end: string }): Promise<Preparation> {
  const [versions, columnMaps, accountMap, classifications, priorRpc] = await Promise.all([
    latestFileVersions(db, engagement.id),
    loadColumnMaps(db, engagement.client_id),
    loadAccountMap(db, engagement.client_id),
    loadClassifications(db, engagement.id),
    db.rpc("prior_year_position", { p_engagement_id: engagement.id }),
  ]);
  const settings = { periodStart: engagement.period_start, yearEnd: engagement.year_end };

  const opening: OpeningState = priorRpc.data ? "completed-engagement" : versions.priorYearTb && versions.priorYearStatements ? "prior-year-files" : "pending";
  const slotIds = [...RUN_SLOTS, ...(opening === "completed-engagement" ? [] : PRIOR_SLOTS)];

  const downloaded: Partial<Record<SlotId, UploadedFile[]>> = {};
  await Promise.all(
    slotIds.map(async (s) => {
      const v = versions[s];
      if (v) downloaded[s] = await downloadVersion(db, v);
    }),
  );

  const slots: SlotState[] = await Promise.all(
    slotIds.map(async (s) => {
      const files = downloaded[s];
      const problems = files ? await checkFile(s, s === "journals" ? files : files[0], { columnMap: columnMaps[s], settings }) : [];
      return { template: SLOT_TEMPLATES[s], version: versions[s] ?? null, problems };
    }),
  );

  const requiredMissing = slots.some((s) => s.template.required && !s.version) || (opening === "pending");
  const files = { status: (requiredMissing ? "todo" : "done") as StepStatus };

  // Column mapping: every uploaded spreadsheet's headers.
  const columnSlots: ColumnSlot[] = [];
  for (const s of slotIds) {
    const t = SLOT_TEMPLATES[s];
    const f = downloaded[s];
    if (!f || t.format !== "xlsx") continue;
    const confirmed = columnMaps[s] ?? {};
    const match = matchColumns(s, f[0]);
    const rows: ColumnRow[] = [
      ...match.matched.map((m) => ({
        slot: s,
        sheet: m.sheet,
        header: m.header,
        field: confirmed[m.header] ?? m.field,
        source: (confirmed[m.header] ? "confirmed" : m.rule) as ColumnRow["source"],
      })),
      ...match.unmatched.map((u) => ({ slot: s, sheet: u.sheet, header: u.header, field: confirmed[u.header] ?? null, source: (confirmed[u.header] ? "confirmed" : null) as ColumnRow["source"] })),
    ];
    const problems = await checkFile(s, s === "journals" ? f : f[0], { columnMap: confirmed });
    const templateProblems = problems.filter((p) => p.code === "template");
    const synonymsUnconfirmed = rows.some((r) => r.source === "synonym");
    columnSlots.push({
      slot: s,
      label: t.label,
      fields: [...new Set(t.sheets.flatMap((sh) => [...sh.fields, ...(sh.optionalFields ?? [])]))],
      rows,
      done: !templateProblems.length && !synonymsUnconfirmed,
      problems: templateProblems,
    });
  }
  const columnsDone = files.status === "done" && columnSlots.every((c) => c.done);
  const columns = { status: (files.status !== "done" ? "locked" : columnsDone ? "done" : "todo") as StepStatus, slots: columnSlots };

  // Account mapping: every account on the current trial balance.
  let accountRows: AccountRow[] = [];
  if (downloaded.currentTb && columnsDone) {
    const s = suggestAccountMapping(downloaded.currentTb[0], { columnMap: columnMaps.currentTb, carriedForward: accountMap });
    accountRows = [
      ...s.suggestions.map((x) => ({ account: x.account, name: x.name, target: targetOf(x), source: (x.rule === "carried-forward" ? "confirmed" : "rule") as AccountRow["source"] })),
      ...s.unmapped.map((u) => ({ account: u.account, name: u.name, target: null, source: null })),
    ].sort((a, b) => a.account.localeCompare(b.account));
  }
  const accountsDone = columnsDone && accountRows.length > 0 && accountRows.every((r) => r.source === "confirmed");
  const accounts = { status: (!columnsDone ? "locked" : accountsDone ? "done" : "todo") as StepStatus, rows: accountRows, targets: accountTargets() };

  // Classification: journal lines on the revenue-cycle accounts the rules can't place.
  let lineRows: LineRow[] = [];
  let lineProblems: Problem[] = [];
  if (accountsDone && downloaded.journals && downloaded.currentTb) {
    const listed = listUnclassifiedLines({ journals: downloaded.journals, currentTb: downloaded.currentTb[0], columnMaps, accountMap });
    lineProblems = listed.problems;
    lineRows = listed.lines.map((l) => ({ ...l, category: classifications[l.id]?.category ?? null, source: classifications[l.id] ? (classifications[l.id].aiSuggested ? "ai" : "manual") : null }));
  }
  const classificationDone = accountsDone && !lineProblems.length && lineRows.every((r) => r.category);
  const classification = { status: (!accountsDone ? "locked" : classificationDone ? "done" : "todo") as StepStatus, rows: lineRows, problems: lineProblems };

  return { opening, slots, columns, accounts, classification, files, ready: classificationDone };
}
