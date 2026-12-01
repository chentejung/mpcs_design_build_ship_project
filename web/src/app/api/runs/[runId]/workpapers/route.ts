import { createClient } from "@/lib/supabase/server";
import { buildWorkpapers } from "@/lib/export/workpapers";
import type { RunResult } from "@/lib/engine";

/** The run's workpapers as Excel; row-level security limits it to the engagement team. */
export async function GET(_: Request, ctx: RouteContext<"/api/runs/[runId]/workpapers">) {
  const { runId } = await ctx.params;
  const supabase = await createClient();
  if (!supabase) return new Response("Sign in first.", { status: 401 });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Response("Sign in first.", { status: 401 });
  const { data: run } = await supabase
    .from("runs")
    .select("number, started_at, started_by, outcome, result, engagement:engagements(reporting_year, client:clients(name))")
    .eq("id", runId)
    .maybeSingle();
  if (!run) return new Response("Not found.", { status: 404 });
  if (run.outcome === "refused") return new Response("A refused run has no workpapers.", { status: 409 });
  const { data: who } = await supabase.from("profiles").select("full_name").eq("id", run.started_by).maybeSingle();
  const engagement = run.engagement as unknown as { reporting_year: number; client: { name: string } };
  const bytes = buildWorkpapers(run.result as RunResult, {
    client: engagement.client.name,
    reportingYear: engagement.reporting_year,
    runNumber: run.number,
    startedAt: run.started_at,
    startedBy: who?.full_name ?? "",
  });
  const name = `${engagement.client.name} FY${engagement.reporting_year} run ${run.number} workpapers.xlsx`.replace(/[^\w .-]/g, "");
  return new Response(bytes as BodyInit, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}"`,
    },
  });
}
