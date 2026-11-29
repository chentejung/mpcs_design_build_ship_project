import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { inject } from "vitest";

const PASSWORD = "Correct-horse-42";

/** Service-role client: only for arranging what the platform's invitation flow would have set up. */
export function serviceClient(): SupabaseClient {
  const { url, secretKey } = inject("supabase");
  return createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function anonClient(): SupabaseClient {
  const { url, publishableKey } = inject("supabase");
  return createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type Auditor = { id: string; email: string; client: SupabaseClient };

/** An invited, verified auditor of the firm, signed in through the ordinary client. */
export async function auditor(firmId: string, name: string, opts: { firmAdmin?: boolean } = {}): Promise<Auditor> {
  const service = serviceClient();
  const email = `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@example.test`;
  const { data, error } = await service.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: name, employee_id: `E-${name}` },
  });
  if (error) throw error;
  const id = data.user.id;
  const { error: profileError } = await service
    .from("profiles")
    .update({ firm_id: firmId, is_firm_admin: !!opts.firmAdmin })
    .eq("id", id);
  if (profileError) throw profileError;

  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signInError) throw signInError;
  return { id, email, client };
}

export async function firm(name = "Test firm"): Promise<string> {
  const { data, error } = await serviceClient().from("firms").insert({ name }).select("id").single();
  if (error) throw error;
  return data.id;
}

export const defaultSettings = {
  period_start: "2026-01-01",
  year_end: "2026-12-31",
  framework: "IFRS",
  currency: "GBP",
  presentation_unit: 1,
  performance_materiality: 15000,
  clearly_trivial: 750,
  fluctuation_percent: 10,
  fluctuation_amount: 10000,
};

/** Opens an engagement as the firm admin and adds the team. */
export async function openEngagement(
  admin: Auditor,
  clientId: string,
  year: number,
  manager: Auditor,
  team: { who: Auditor; role: "preparer" | "reviewer" }[] = [],
): Promise<string> {
  const { data, error } = await admin.client.rpc("open_engagement", {
    p_client_id: clientId,
    p_reporting_year: year,
    p_manager_id: manager.id,
    p_settings: { ...defaultSettings, period_start: `${year}-01-01`, year_end: `${year}-12-31` },
  });
  if (error) throw error;
  for (const m of team) {
    const { error: e } = await manager.client.from("engagement_members").insert({ engagement_id: data, user_id: m.who.id, role: m.role });
    if (e) throw e;
  }
  return data;
}

/**
 * One firm with two clients. Harbour: FY2025 (Alice manages, Bob prepares) and FY2026 (Alice manages,
 * Erin prepares; Erin wasn't on FY2025). Bayside FY2026: Dan manages. Carol is the firm admin.
 */
export async function world() {
  const firmId = await firm();
  const [carol, alice, bob, dan, erin] = await Promise.all([
    auditor(firmId, "Carol", { firmAdmin: true }),
    auditor(firmId, "Alice"),
    auditor(firmId, "Bob"),
    auditor(firmId, "Dan"),
    auditor(firmId, "Erin"),
  ]);
  const client = async (name: string) => {
    const { data, error } = await carol.client.from("clients").insert({ firm_id: firmId, name }).select("id").single();
    if (error) throw error;
    return data.id as string;
  };
  const harbour = await client("Harbour Trading Ltd");
  const bayside = await client("Bayside Co");
  const harbour2025 = await openEngagement(carol, harbour, 2025, alice, [{ who: bob, role: "preparer" }]);
  const harbour2026 = await openEngagement(carol, harbour, 2026, alice, [{ who: erin, role: "preparer" }]);
  const bayside2026 = await openEngagement(carol, bayside, 2026, dan);
  return { firmId, carol, alice, bob, dan, erin, harbour, bayside, harbour2025, harbour2026, bayside2026 };
}
