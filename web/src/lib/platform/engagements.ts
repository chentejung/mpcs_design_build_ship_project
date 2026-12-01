import type { SupabaseClient } from "@supabase/supabase-js";

export type Role = "manager" | "preparer" | "reviewer";

export type EngagementSettings = {
  period_start: string;
  year_end: string;
  framework: string;
  currency: string;
  presentation_unit: 1 | 1000;
  performance_materiality: number;
  clearly_trivial: number;
  fluctuation_percent: number;
  fluctuation_amount: number;
  /** A group: consolidated financial statements from a consolidated trial balance. */
  is_group: boolean;
};

export type Engagement = EngagementSettings & {
  id: string;
  client_id: string;
  reporting_year: number;
  status: "open" | "completed";
  completed_at: string | null;
  client: { name: string };
  members: { user_id: string; role: Role; full_name: string; employee_id: string }[];
  myRole: Role | null;
};

const ENGAGEMENT_COLUMNS =
  "id, client_id, reporting_year, status, completed_at, period_start, year_end, framework, currency, presentation_unit, performance_materiality, clearly_trivial, fluctuation_percent, fluctuation_amount, is_group, client:clients(name), engagement_members(user_id, role, profile:profiles(full_name, employee_id))";

type Row = Omit<Engagement, "members" | "myRole"> & {
  engagement_members: { user_id: string; role: Role; profile: { full_name: string; employee_id: string } | null }[];
};

function shape(row: Row, me: string): Engagement {
  const { engagement_members, ...rest } = row;
  const members = engagement_members.map((m) => ({
    user_id: m.user_id,
    role: m.role,
    full_name: m.profile?.full_name ?? "",
    employee_id: m.profile?.employee_id ?? "",
  }));
  return { ...rest, members, myRole: members.find((m) => m.user_id === me)?.role ?? null };
}

/** The engagements the signed-in auditor can see (row-level security decides), newest year first. */
export async function listEngagements(db: SupabaseClient, me: string): Promise<Engagement[]> {
  const { data, error } = await db.from("engagements").select(ENGAGEMENT_COLUMNS).order("reporting_year", { ascending: false });
  if (error) throw error;
  return (data as unknown as Row[]).map((r) => shape(r, me));
}

export async function getEngagement(db: SupabaseClient, id: string, me: string): Promise<Engagement | null> {
  const { data, error } = await db.from("engagements").select(ENGAGEMENT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? shape(data as unknown as Row, me) : null;
}

/** Groups engagements by client name, keeping each client's newest year first. */
export function byClient(engagements: Engagement[]): { client: string; engagements: Engagement[] }[] {
  const groups = new Map<string, Engagement[]>();
  for (const e of engagements) groups.set(e.client.name, [...(groups.get(e.client.name) ?? []), e]);
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([client, engagements]) => ({ client, engagements }));
}
