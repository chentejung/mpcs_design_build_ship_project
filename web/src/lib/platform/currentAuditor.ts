import type { SupabaseClient } from "@supabase/supabase-js";

export type CurrentAuditor = { id: string; firmId: string | null; isFirmAdmin: boolean };

/** The signed-in auditor behind a Supabase client, with their firm, or null when nobody is signed in. */
export async function currentAuditor(client: SupabaseClient): Promise<CurrentAuditor | null> {
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return null;
  const { data } = await client.from("profiles").select("firm_id, is_firm_admin").eq("id", auth.user.id).maybeSingle();
  if (!data) return null;
  return { id: auth.user.id, firmId: data.firm_id, isFirmAdmin: data.is_firm_admin };
}
