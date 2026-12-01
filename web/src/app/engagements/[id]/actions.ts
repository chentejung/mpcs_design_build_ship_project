"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type ActionState = { error?: string; ok?: string } | null;

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Sign in first.");
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Sign in first.");
  return supabase;
}

/** Row-level security decides who may do each of these; a refusal comes back as an error message. */
function refused(error: { code?: string; message: string } | null, what: string): ActionState | null {
  if (!error) return null;
  return { error: error.code === "42501" ? `Only the engagement manager can ${what}.` : error.message };
}

export async function updateSettings(id: string, _: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await db();
  const patch = {
    currency: String(form.get("currency") ?? "").toUpperCase(),
    presentation_unit: Number(form.get("presentation_unit")),
    performance_materiality: Number(form.get("performance_materiality")),
    clearly_trivial: Number(form.get("clearly_trivial")),
    fluctuation_percent: Number(form.get("fluctuation_percent")),
    fluctuation_amount: Number(form.get("fluctuation_amount")),
    is_group: form.get("is_group") === "on",
  };
  const { data, error } = await supabase.from("engagements").update(patch).eq("id", id).select("id");
  const r = refused(error, "change the settings");
  if (r) return r;
  if (!data?.length) return { error: "Only the engagement manager can change the settings of an open engagement." };
  revalidatePath(`/engagements/${id}`, "layout");
  return { ok: "Saved. The new values apply from the next run; earlier runs keep theirs." };
}

export async function addMember(id: string, _: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await db();
  const { error } = await supabase
    .from("engagement_members")
    .insert({ engagement_id: id, user_id: String(form.get("user_id")), role: String(form.get("role")) });
  const r = refused(error, "change the team");
  if (r) return r;
  revalidatePath(`/engagements/${id}`, "layout");
  return { ok: "Added to the team." };
}

export async function removeMember(id: string, userId: string): Promise<void> {
  const supabase = await db();
  await supabase.from("engagement_members").delete().eq("engagement_id", id).eq("user_id", userId);
  revalidatePath(`/engagements/${id}`, "layout");
}

export async function completeEngagement(id: string): Promise<ActionState> {
  const supabase = await db();
  const { error } = await supabase.rpc("complete_engagement", { p_engagement_id: id });
  const r = refused(error, "complete the engagement");
  if (r) return r;
  revalidatePath(`/engagements/${id}`, "layout");
  revalidatePath("/");
  return { ok: "Completed. The engagement is read-only and its closing balances are next year's opening balances." };
}
