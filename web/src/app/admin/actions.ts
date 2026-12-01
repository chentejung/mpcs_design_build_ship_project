"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { currentAuditor } from "@/lib/platform/currentAuditor";

export type ActionState = { error?: string; ok?: string } | null;

async function asFirmAdmin() {
  const supabase = await createClient();
  const me = supabase ? await currentAuditor(supabase) : null;
  if (!supabase || !me?.isFirmAdmin || !me.firmId) throw new Error("Only the firm admin can do this.");
  return { supabase, me };
}

export async function createClientAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { supabase, me } = await asFirmAdmin();
    const name = String(form.get("name") ?? "").trim();
    if (!name) return { error: "Enter the client's name." };
    const { error } = await supabase.from("clients").insert({ firm_id: me.firmId, name });
    if (error) return { error: error.message };
    revalidatePath("/admin");
    return { ok: `Created ${name}.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function openEngagementAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { supabase } = await asFirmAdmin();
    const year = Number(form.get("reporting_year"));
    const settings = {
      period_start: String(form.get("period_start")),
      year_end: String(form.get("year_end")),
      framework: "IFRS",
      currency: String(form.get("currency") ?? "").toUpperCase(),
      presentation_unit: Number(form.get("presentation_unit")),
      performance_materiality: Number(form.get("performance_materiality")),
      clearly_trivial: Number(form.get("clearly_trivial")),
      fluctuation_percent: Number(form.get("fluctuation_percent")),
      fluctuation_amount: Number(form.get("fluctuation_amount")),
      is_group: form.get("is_group") === "on",
    };
    const { error } = await supabase.rpc("open_engagement", {
      p_client_id: String(form.get("client_id")),
      p_reporting_year: year,
      p_manager_id: String(form.get("manager_id")),
      p_settings: settings,
    });
    if (error) return { error: error.code === "23505" ? "That client already has an engagement for this year." : error.message };
    revalidatePath("/admin");
    revalidatePath("/");
    return { ok: `Opened FY${year}.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
