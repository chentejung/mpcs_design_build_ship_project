"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { saveAccountMap, saveClassifications, saveColumnMaps, uploadFiles, type ConfirmableStep } from "@/lib/platform/workspace";
import { getPreparation, mappingOf } from "@/lib/platform/preparation";
import { chooseCycles, confirmPreparationStep } from "@/lib/platform/confirm";
import { uploadProblem } from "@/lib/platform/uploads";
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

async function engagementOf(supabase: SupabaseClient, engagementId: string) {
  const { data, error } = await supabase.from("engagements").select("id, client_id, period_start, year_end").eq("id", engagementId).single();
  if (error) throw new Error("Engagement not found.");
  return data as { id: string; client_id: string; period_start: string; year_end: string };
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
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.name !== "");
    const problem = uploadProblem(template, files);
    if (problem) return { error: problem };
    const stored = await uploadFiles(
      supabase,
      engagementId,
      slot,
      await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))),
    );
    done(engagementId);
    if (template.reference) return { ok: `Uploaded ${files.length} file${files.length === 1 ? "" : "s"}.` };
    return {
      ok: stored.replaced
        ? `Replaced version ${stored.version}: no run had used it yet. Confirmed steps based on it need confirming again.`
        : stored.version > 1
          ? `Uploaded as version ${stored.version}. The earlier version stays with the run that used it.`
          : "Uploaded as version 1.",
    };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Records the cycles the auditor ticked. */
export async function chooseCyclesAction(engagementId: string, cycles: string[]): Promise<PrepState> {
  try {
    const supabase = await signedIn();
    const result = await chooseCycles(supabase, await engagementOf(supabase, engagementId), cycles);
    done(engagementId);
    return result;
  } catch (e) {
    return { error: message(e) };
  }
}

async function confirm(supabase: SupabaseClient, engagementId: string, step: ConfirmableStep) {
  return confirmPreparationStep(supabase, await engagementOf(supabase, engagementId), step);
}

/** Confirms a step as it stands, e.g. when the rules resolved everything and nothing needs changing. */
export async function confirmStepAction(engagementId: string, step: ConfirmableStep): Promise<PrepState> {
  try {
    const supabase = await signedIn();
    const result = await confirm(supabase, engagementId, step);
    done(engagementId);
    return result;
  } catch (e) {
    return { error: message(e) };
  }
}

/** Saves the column mapping of every uploaded spreadsheet (row ids are "slot::header") and confirms the step. */
export async function saveColumnsAction(engagementId: string, rows: ConfirmedRow[]): Promise<PrepState> {
  try {
    const supabase = await signedIn();
    const { client_id } = await engagementOf(supabase, engagementId);
    const bySlot = new Map<SlotId, ConfirmedRow[]>();
    for (const r of rows) {
      const [slot, ...header] = r.id.split("::");
      if (!(slot in SLOT_TEMPLATES)) continue;
      bySlot.set(slot as SlotId, [...(bySlot.get(slot as SlotId) ?? []), { ...r, id: header.join("::") }]);
    }
    for (const [slot, slotRows] of bySlot) {
      for (const source of ["rule", "ai", "manual"] as const) {
        const map = Object.fromEntries(slotRows.filter((r) => r.source === source && r.value).map((r) => [r.id, r.value]));
        await saveColumnMaps(supabase, client_id, { [slot]: map }, source);
      }
    }
    const result = await confirm(supabase, engagementId, "columns");
    done(engagementId);
    return result;
  } catch (e) {
    return { error: message(e) };
  }
}

export async function saveAccountsAction(engagementId: string, names: Record<string, string>, rows: ConfirmedRow[]): Promise<PrepState> {
  try {
    const supabase = await signedIn();
    const { client_id } = await engagementOf(supabase, engagementId);
    for (const source of ["rule", "ai", "manual"] as const) {
      const map: AccountMap = Object.fromEntries(rows.filter((r) => r.source === source && r.value).map((r) => [r.id, mappingOf(r.value)]));
      await saveAccountMap(supabase, client_id, map, source, names);
    }
    const result = await confirm(supabase, engagementId, "accounts");
    done(engagementId);
    return "ok" in result ? { ok: `${result.ok} The mapping is offered again next year.` } : result;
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
    const result = await confirm(supabase, engagementId, "classification");
    done(engagementId);
    return result;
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
    const prep = await getPreparation(supabase, await engagementOf(supabase, engagementId));
    if (!prep.ready) return { error: "Every step must be done and confirmed before the run." };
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
