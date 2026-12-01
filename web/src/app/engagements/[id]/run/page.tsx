import { Card, Notice } from "@/app/components/ui";
import { PREPARATION_SLUGS, STEP_STATE_TEXT } from "@/lib/platform/progress";
import { CYCLE_LIST } from "@/lib/platform/cycles";
import { loadEngagement, loadPreparation, loadRuns, loadSteps } from "../context";
import { RunButton } from "../PrepForms";
import { StepNav } from "../StepNav";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Run({ params }: PageProps<"/engagements/[id]/run">) {
  const { id } = await params;
  const { engagement, canPrepare } = await loadEngagement(id);
  const [prep, runs, steps] = await Promise.all([loadPreparation(id), loadRuns(id), loadSteps(id)]);
  const preparation = steps.filter((s) => PREPARATION_SLUGS.includes(s.slug));
  const chosen = new Set(prep.cycles.chosen ?? []);
  const notChosen = CYCLE_LIST.filter((c) => !chosen.has(c.name)).map((c) => c.name);
  const run = steps.find((s) => s.slug === "run")!;

  return (
    <div className="space-y-4">
      <Card title="Run the examination">
        <ul className="mb-4 space-y-1.5 text-sm">
          <li className={prep.opening !== "pending" ? "text-emerald-900" : "text-amber-900"}>
            <span aria-hidden="true">{prep.opening !== "pending" ? "✓" : "⚠"} </span>
            Opening balances {prep.opening !== "pending" ? "in place" : "pending"}
          </li>
          {preparation.map((s) => (
            <li key={s.slug} className={s.state === "done" ? "text-emerald-900" : s.state === "skipped" ? "text-slate-700" : "text-amber-900"}>
              <span aria-hidden="true">{s.state === "done" ? "✓" : s.state === "skipped" ? "–" : s.state === "redo" ? "↻" : "⚠"} </span>
              {s.label}: {STEP_STATE_TEXT[s.state].toLowerCase()}
            </li>
          ))}
        </ul>
        <p className="mb-4 text-sm text-slate-700">
          {prep.cycles.chosen ? (
            <>
              The run examines the chosen cycles ({prep.cycles.chosen.join(", ")}){CYCLE_LIST.some((c) => c.deep && chosen.has(c.name)) ? `, ${CYCLE_LIST.filter((c) => c.deep && chosen.has(c.name)).map((c) => c.name.toLowerCase()).join(", ")} in depth` : ""}
              {notChosen.length ? `; the others (${notChosen.join(", ")}) get the trial balance check only` : ""}. Every line also gets the initial analytical review against last year.
            </>
          ) : (
            "Choose the cycles to examine first."
          )}{" "} Any difference, however small, stops it before the statements; if nothing differs, the same run compares all four of the client&apos;s statements. Each run is kept unchanged, with the files, mappings and thresholds it used
          {` (performance materiality ${engagement.performance_materiality}, clearly trivial ${engagement.clearly_trivial})`}.
        </p>
        {run.state === "redo" && <Notice kind="warn">A file or a step changed since the latest run: run again to examine what you have now.</Notice>}
        <div className="mt-3">
          {!canPrepare ? (
            <Notice kind="warn">Only the engagement&apos;s preparers can start a run while the engagement is open.</Notice>
          ) : prep.ready ? (
            <RunButton engagementId={id} />
          ) : (
            <Notice kind="warn">The run is locked until every step above is done and confirmed. Use Previous to go back.</Notice>
          )}
        </div>
        {runs.length > 0 && (
          <p className="mt-4 text-sm text-slate-700">
            {runs.length} earlier run{runs.length === 1 ? "" : "s"}; the latest is run #{runs[0].number}.
          </p>
        )}
      </Card>
      <StepNav id={id} slug="run" blocked={runs.length ? undefined : "Start a run to see its results."} />
    </div>
  );
}
