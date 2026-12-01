import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getEngagement } from "@/lib/platform/engagements";
import { getPreparation } from "@/lib/platform/preparation";
import { preparationSteps } from "@/lib/platform/progress";
import { versionUse } from "@/lib/platform/workspace";

/** The signed-in auditor's view of one engagement; 404 when row-level security hides it. */
export const loadEngagement = cache(async (id: string) => {
  const supabase = await createClient();
  if (!supabase) redirect("/login");
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");
  const engagement = await getEngagement(supabase, id, auth.user.id);
  if (!engagement) notFound();
  const canPrepare = engagement.status === "open" && (engagement.myRole === "manager" || engagement.myRole === "preparer");
  const isManager = engagement.myRole === "manager";
  return { supabase, me: auth.user.id, engagement, canPrepare, isManager };
});

/** Preparation state, worked out once per request. */
export const loadPreparation = cache(async (id: string) => {
  const { supabase, engagement } = await loadEngagement(id);
  return getPreparation(supabase, engagement);
});

export type RunRow = { id: string; number: number; started_at: string; started_by: string; outcome: string; file_version_ids: string[] };

/** The engagement's runs, newest first (without their results). */
export const loadRuns = cache(async (id: string) => {
  const { supabase } = await loadEngagement(id);
  const { data } = await supabase
    .from("runs")
    .select("id, number, started_at, started_by, outcome, file_version_ids")
    .eq("engagement_id", id)
    .order("number", { ascending: false });
  return (data ?? []) as RunRow[];
});

/** Which runs used each file version (version id → run numbers). */
export const loadVersionUse = cache(async (id: string) => {
  const { supabase } = await loadEngagement(id);
  return versionUse(supabase, id);
});

/** The step bar's states, worked out once per request for the layout and the Previous / Next buttons. */
export const loadSteps = cache(async (id: string) => {
  const [prep, runs] = await Promise.all([loadPreparation(id), loadRuns(id)]);
  return preparationSteps(prep, runs.length, runs[0] ?? null);
});
