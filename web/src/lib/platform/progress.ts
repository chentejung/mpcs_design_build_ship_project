import type { SupabaseClient } from "@supabase/supabase-js";
import type { Engagement } from "./engagements";

export type StepState = "done" | "todo" | "locked" | "redo";
export type Step = { slug: string; label: string; state: StepState };

/** The step bar's states. Preparation steps are refined once the engine's slots are wired in. */
export async function preparationSteps(db: SupabaseClient, engagement: Engagement): Promise<Step[]> {
  const { count } = await db.from("runs").select("id", { count: "exact", head: true }).eq("engagement_id", engagement.id);
  const hasRun = (count ?? 0) > 0;
  return [
    { slug: "", label: "Setup", state: "done" },
    { slug: "files", label: "Files", state: "todo" },
    { slug: "columns", label: "Column mapping", state: "todo" },
    { slug: "accounts", label: "Account mapping", state: "todo" },
    { slug: "classification", label: "Classification", state: "todo" },
    { slug: "run", label: "Run", state: "todo" },
    { slug: "results", label: "Results", state: hasRun ? "done" : "locked" },
    { slug: "history", label: "Run history", state: hasRun ? "done" : "locked" },
  ];
}
