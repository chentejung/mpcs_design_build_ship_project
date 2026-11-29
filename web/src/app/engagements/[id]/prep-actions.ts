"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { saveAccountMap, saveClassifications, saveColumnMaps, uploadFiles } from "@/lib/platform/workspace";
import { mappingOf } from "@/lib/platform/preparation";
import { startRun } from "@/lib/platform/startRun";
import { SLOT_TEMPLATES, type AccountMap, type Classifications, type LineCategory, type SlotId } from "@/lib/engine";

export type PrepState = { error?: string; ok?: string } | null;

/** One confirmed row from a mapping table: the item, its target and where the target came from. */
export type ConfirmedRow = { id: string; value: string; source: "rule" | "ai" | "manual"; reasoning?: string };

async function signedIn() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Sign in first.");
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Sign in first.");
  return supabase;
}

async function clientOf(supabase: Awaited<ReturnType<typeof signedIn>>, engagementId: string) {
  const { data, error } = await supabase.from("engagements").select("client_id").eq("id", engagementId).single();
  if (error) throw new Error("Engagement not found.");
  return data.client_id as string;
}

const message = (e: unknown) => {
  const m = (e as Error).message ?? String(e);
  return /row-level security|permission denied|42501/i.test(m) ? "Only the engagement's preparers can do this, and only while the engagement is open." : m;
};

const done = (id: string) => revalidatePath(`/engagements/${id}`, "layout");

export async function uploadAction(engagementId: string, slot: SlotId, _: PrepState, form: FormData): Promise<PrepState> {
  try {
    const supabase = await signedIn();
    const template = SLOT_TEMPLATES[slot];
    if (!template) return { error: "Unknown file slot." };
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return { error: "Choose a file to upload." };
    if (!template.multiple && files.length > 1) return { error: `${template.label} takes one file.` };
    const ext = template.format === "xlsx" ? /\.xlsx$/i : /\.docx$/i;
    const wrong = files.find((f) => !ext.test(f.name));
    if (wrong) return { error: `${wrong.name} isn't a .${template.format} file.` };
    const version = await uploadFiles(
      supabase,
      engagementId,
      slot,
      await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))),
    );
    done(engagementId);
    return { ok: `Uploaded as version ${version}.` };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Confirms the column mapping for one slot: header → field, with where each came from. */
export async function saveColumnsAction(engagementId: string, slot: SlotId, rows: ConfirmedRow[]): Promise<PrepState> {
  try {
    const supabase = await signedIn();
    const clientId = await clientOf(supabase, engagementId);
    for (const source of ["rule", "ai", "manual"] as const) {
      const map = Object.fromEntries(rows.filter((r) => r.source === source && r.value).map((r) => [r.id, r.value]));
      await saveColumnMaps(supabase, clientId, { [slot]: map }, source);
    }
    done(engagementId);
    return { ok: "Column mapping confirmed." };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function saveAccountsAction(engagementId: string, names: Record<string, string>, rows: ConfirmedRow[]): Promise<PrepState> {
  try {
    const supabase = await signedIn();
    const clientId = await clientOf(supabase, engagementId);
    for (const source of ["rule", "ai", "manual"] as const) {
      const map: AccountMap = Object.fromEntries(rows.filter((r) => r.source === source && r.value).map((r) => [r.id, mappingOf(r.value)]));
      await saveAccountMap(supabase, clientId, map, source, names);
    }
    done(engagementId);
    return { ok: "Account mapping confirmed. It is offered again next year." };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function saveClassificationsAction(engagementId: string, rows: ConfirmedRow[]): Promise<PrepState> {
  try {
    const supabase = await signedIn();
    const classifications: Classifications = Object.fromEntries(
      rows.filter((r) => r.value).map((r) => [r.id, { category: r.value as LineCategory | "deferred", ...(r.source === "ai" ? { aiSuggested: true } : {}) }]),
    );
    await saveClassifications(supabase, engagementId, classifications, Object.fromEntries(rows.filter((r) => r.reasoning).map((r) => [r.id, r.reasoning!])));
    done(engagementId);
    return { ok: "Classifications confirmed." };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function runAction(engagementId: string): Promise<PrepState> {
  let runNumber: number | null = null;
  try {
    const supabase = await signedIn();
    const admin = createAdminClient();
    if (!admin) return { error: "Runs aren't configured on this server (missing SUPABASE_SECRET_KEY)." };
    const { runId } = await startRun(engagementId, { db: supabase, admin });
    const { data } = await supabase.from("runs").select("number").eq("id", runId).single();
    runNumber = data?.number ?? null;
  } catch (e) {
    return { error: message(e) };
  }
  done(engagementId);
  redirect(`/engagements/${engagementId}/results${runNumber ? `?run=${runNumber}` : ""}`);
}

export async function dispositionAction(engagementId: string, runId: string, flagKey: string, _: PrepState, form: FormData): Promise<PrepState> {
  try {
    const supabase = await signedIn();
    const outcome = String(form.get("outcome") ?? "");
    const note = String(form.get("note") ?? "").trim();
    if (!note) return { error: "Write a note explaining the conclusion." };
    const { error } = await supabase.from("dispositions").insert({
      engagement_id: engagementId,
      run_id: runId,
      flag_key: flagKey,
      outcome,
      note,
      source: String(form.get("source") ?? "").trim() || null,
    });
    if (error) throw new Error(error.message);
    done(engagementId);
    return { ok: "Recorded." };
  } catch (e) {
    return { error: message(e) };
  }
}
