import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccountMap, Classifications, ColumnMaps, EngagementSettings, LineCategory, SlotId, UploadedFile } from "@/lib/engine";

export const BUCKET = "engagement-files";

export type FileVersion = {
  id: string;
  slot: string;
  version: number;
  files: { name: string; path: string; size: number }[];
  uploaded_by: string;
  uploaded_at: string;
};

type Source = "rule" | "ai" | "manual";

function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

/** Stores one upload (one or more files) as the slot's next file version; earlier versions stay. */
export async function uploadFiles(db: SupabaseClient, engagementId: string, slot: string, files: UploadedFile[]): Promise<number> {
  const folder = `${engagementId}/${slot}/${crypto.randomUUID()}`;
  const stored: FileVersion["files"] = [];
  for (const f of files) {
    const path = `${folder}/${f.name.replace(/[^\w.\- ]+/g, "_")}`;
    const bytes = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
    const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "application/octet-stream" });
    fail(error);
    stored.push({ name: f.name, path, size: bytes.byteLength });
  }
  const { data, error } = await db.from("file_versions").insert({ engagement_id: engagementId, slot, files: stored }).select("version").single();
  fail(error);
  return data!.version;
}

/** The newest version of every slot that has one. */
export async function latestFileVersions(db: SupabaseClient, engagementId: string): Promise<Partial<Record<SlotId, FileVersion>>> {
  const { data, error } = await db
    .from("file_versions")
    .select("id, slot, version, files, uploaded_by, uploaded_at")
    .eq("engagement_id", engagementId)
    .order("version", { ascending: true });
  fail(error);
  const latest: Partial<Record<SlotId, FileVersion>> = {};
  for (const v of (data ?? []) as FileVersion[]) latest[v.slot as SlotId] = v;
  return latest;
}

/** Every version of one slot, oldest first (for additional resources, which accumulate). */
export async function slotVersions(db: SupabaseClient, engagementId: string, slot: SlotId): Promise<FileVersion[]> {
  const { data, error } = await db
    .from("file_versions")
    .select("id, slot, version, files, uploaded_by, uploaded_at")
    .eq("engagement_id", engagementId)
    .eq("slot", slot)
    .order("version", { ascending: true });
  fail(error);
  return (data ?? []) as FileVersion[];
}

/** Preparation steps the auditor confirms. */
export type ConfirmableStep = "columns" | "accounts" | "classification";
export const CONFIRMABLE_STEPS: ConfirmableStep[] = ["columns", "accounts", "classification"];

export type StepConfirmation = { step: ConfirmableStep; basis: string[]; confirmed_by: string; confirmed_at: string };

export async function loadConfirmations(db: SupabaseClient, engagementId: string): Promise<Partial<Record<ConfirmableStep, StepConfirmation>>> {
  const { data, error } = await db.from("step_confirmations").select("step, basis, confirmed_by, confirmed_at").eq("engagement_id", engagementId);
  fail(error);
  const out: Partial<Record<ConfirmableStep, StepConfirmation>> = {};
  for (const r of (data ?? []) as StepConfirmation[]) out[r.step] = r;
  return out;
}

/** Records the auditor's confirmation of a step against the given file versions; who and when are stamped by the database. */
export async function confirmStep(db: SupabaseClient, engagementId: string, step: ConfirmableStep, basis: string[]) {
  const { error } = await db.from("step_confirmations").upsert({ engagement_id: engagementId, step, basis: [...basis].sort() });
  fail(error);
}

export async function downloadVersion(db: SupabaseClient, v: FileVersion): Promise<UploadedFile[]> {
  return Promise.all(
    v.files.map(async (f) => {
      const { data, error } = await db.storage.from(BUCKET).download(f.path);
      fail(error);
      return { name: f.name, data: new Uint8Array(await data!.arrayBuffer()) };
    }),
  );
}

export async function saveColumnMaps(db: SupabaseClient, clientId: string, maps: ColumnMaps, source: Source) {
  const rows = Object.entries(maps).flatMap(([slot, map]) =>
    Object.entries(map ?? {}).map(([header, field]) => ({ client_id: clientId, slot, header, field, source })),
  );
  if (!rows.length) return;
  const { error } = await db.from("column_maps").upsert(rows);
  fail(error);
}

export async function loadColumnMaps(db: SupabaseClient, clientId: string): Promise<ColumnMaps> {
  const { data, error } = await db.from("column_maps").select("slot, header, field").eq("client_id", clientId);
  fail(error);
  const maps: ColumnMaps = {};
  for (const r of data ?? []) (maps[r.slot as SlotId] ??= {})[r.header] = r.field;
  return maps;
}

export async function saveAccountMap(db: SupabaseClient, clientId: string, map: AccountMap, source: Source, names: Record<string, string> = {}) {
  const rows = Object.entries(map).map(([account, m]) => ({
    client_id: clientId,
    account,
    account_name: names[account] ?? "",
    statement_line: m.lineItem,
    component: m.component ?? null,
    source,
  }));
  if (!rows.length) return;
  const { error } = await db.from("account_maps").upsert(rows);
  fail(error);
}

export async function loadAccountMap(db: SupabaseClient, clientId: string): Promise<AccountMap> {
  const { data, error } = await db.from("account_maps").select("account, statement_line, component").eq("client_id", clientId);
  fail(error);
  const map: AccountMap = {};
  for (const r of data ?? []) map[r.account] = r.component ? { lineItem: r.statement_line, component: r.component } : { lineItem: r.statement_line };
  return map;
}

export async function saveClassifications(db: SupabaseClient, engagementId: string, classifications: Classifications, reasoning: Record<string, string> = {}) {
  const rows = Object.entries(classifications).map(([lineId, c]) => ({
    engagement_id: engagementId,
    line_id: lineId,
    category: c.category,
    source: (c.aiSuggested ? "ai" : "manual") as Source,
    reasoning: reasoning[lineId] ?? null,
  }));
  if (!rows.length) return;
  const { error } = await db.from("classifications").upsert(rows);
  fail(error);
}

export async function loadClassifications(db: SupabaseClient, engagementId: string): Promise<Classifications> {
  const { data, error } = await db.from("classifications").select("line_id, category, source").eq("engagement_id", engagementId);
  fail(error);
  const out: Classifications = {};
  for (const r of data ?? []) out[r.line_id] = { category: r.category as LineCategory | "deferred", ...(r.source === "ai" ? { aiSuggested: true } : {}) };
  return out;
}

export type EngagementRow = {
  id: string;
  client_id: string;
  period_start: string;
  year_end: string;
  presentation_unit: number;
  performance_materiality: number;
  clearly_trivial: number;
  fluctuation_percent: number;
  fluctuation_amount: number;
};

export function engineSettings(e: EngagementRow): EngagementSettings {
  return {
    periodStart: e.period_start,
    yearEnd: e.year_end,
    presentationUnit: e.presentation_unit === 1000 ? 1000 : 1,
    performanceMateriality: Number(e.performance_materiality),
    clearlyTrivial: Number(e.clearly_trivial),
    fluctuationPercent: Number(e.fluctuation_percent),
    fluctuationAmount: Number(e.fluctuation_amount),
  };
}
