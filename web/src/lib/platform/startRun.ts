import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPriorFromFiles, examineEngagement, RUN_SLOTS, SLOT_TEMPLATES, type EngagementFiles, type PriorYear, type Problem, type RunRefused, type RunResult, type SlotId } from "@/lib/engine";
import { downloadVersion, engineSettings, latestFileVersions, loadAccountMap, loadColumnMaps, loadCycleChoice, type EngagementRow } from "./workspace";
import { normaliseCycles } from "./cycles";

export type StartRunDeps = {
  /** The signed-in preparer's client: everything is read with their access. */
  db: SupabaseClient;
  /** Service-role client: the only writer of runs, so results come from the server alone. */
  admin: SupabaseClient;
};

/**
 * Runs the engine over the engagement's newest file versions and confirmed preparation, and records
 * the run (refused, stopped or statements examined) permanently.
 */
export async function startRun(engagementId: string, { db, admin }: StartRunDeps): Promise<{ runId: string; outcome: RunResult["outcome"] | "refused" }> {
  const { data: allowed } = await db.rpc("can_prepare", { p_engagement_id: engagementId });
  const { data: auth } = await db.auth.getUser();
  if (allowed !== true || !auth.user) throw new Error("Only the engagement's preparers can start a run on an open engagement.");

  const { data: engagement, error } = await db
    .from("engagements")
    .select("id, client_id, period_start, year_end, presentation_unit, performance_materiality, clearly_trivial, fluctuation_percent, fluctuation_amount, is_group")
    .eq("id", engagementId)
    .single();
  if (error) throw new Error(error.message);
  const e = engagement as EngagementRow;
  const settings = engineSettings(e);

  const [versions, columnMaps, accountMap, choice, priorRpc] = await Promise.all([
    latestFileVersions(db, engagementId),
    loadColumnMaps(db, e.client_id),
    loadAccountMap(db, e.client_id),
    loadCycleChoice(db, engagementId),
    db.rpc("prior_year_position", { p_engagement_id: engagementId }),
  ]);

  // The chosen cycles (every cycle while none is chosen); only their own files are read.
  const cycles = choice ? normaliseCycles(choice.cycles) : undefined;
  const runSlots = RUN_SLOTS.filter((s) => !cycles || !SLOT_TEMPLATES[s].cycle || cycles.includes(SLOT_TEMPLATES[s].cycle!));
  const files: EngagementFiles = {};
  for (const slot of runSlots) {
    const v = versions[slot];
    if (!v) continue;
    const downloaded = await downloadVersion(db, v);
    if (slot === "journals") files.journals = downloaded;
    else (files as Record<string, unknown>)[slot] = downloaded[0];
  }

  let prior = (priorRpc.data as PriorYear | null) ?? null;
  let priorSource = prior ? "completed-engagement" : "pending";
  const priorProblems: Problem[] = [];
  if (!prior && versions.priorYearTb && versions.priorYearStatements) {
    const [[tb], [statements]] = await Promise.all([downloadVersion(db, versions.priorYearTb), downloadVersion(db, versions.priorYearStatements)]);
    const built = await buildPriorFromFiles({
      priorYearTb: tb,
      priorYearStatements: statements,
      yearEnd: priorYearEnd(settings.yearEnd),
      accountMap,
      columnMap: columnMaps.priorYearTb,
      presentationUnit: settings.presentationUnit,
    });
    if (built.prior) {
      prior = built.prior;
      priorSource = "prior-year-files";
    } else priorProblems.push(...built.problems);
  }

  // No journal line is classified by hand: trade receivables come from the schedule's debits and credits.
  const classifications = {};
  let result: RunResult | RunRefused = await examineEngagement({ files, settings, prior, columnMaps, accountMap, classifications, ...(cycles ? { cycles } : {}) });
  if (priorProblems.length) {
    result = { outcome: "refused", problems: [...priorProblems, ...(result.outcome === "refused" ? result.problems : [])] };
  }

  const usedSlots: SlotId[] = [...runSlots, ...(priorSource === "prior-year-files" ? (["priorYearTb", "priorYearStatements"] as SlotId[]) : [])];
  const { data: run, error: runError } = await admin
    .from("runs")
    .insert({
      engagement_id: engagementId,
      started_by: auth.user.id,
      file_version_ids: usedSlots.map((s) => versions[s]?.id).filter(Boolean),
      settings,
      preparation: { columnMaps, accountMap, classifications, priorSource, cycles: cycles ?? null },
      outcome: result.outcome,
      result,
    })
    .select("id")
    .single();
  if (runError) throw new Error(runError.message);
  return { runId: run.id, outcome: result.outcome };
}

function priorYearEnd(yearEnd: string) {
  const [y, m, d] = yearEnd.split("-").map(Number);
  return `${y - 1}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
