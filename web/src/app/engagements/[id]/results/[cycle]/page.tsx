import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card, Empty, Notice, secondaryButtonClass } from "@/app/components/ui";
import { CYCLE_LIST, cycleBySlug, depthLabel, groupByCycle } from "@/lib/platform/cycles";
import { ChangeAnalysisView } from "../analysis";
import { Classifications, FlagList, FluctuationTable, LeadSchedules, loadRunView, ProvisionMatrix, RankedFlags, RefusedRun, Rollforwards, RunHeader, ShallowChecks, StopRuleNotice } from "../view";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

/** One cycle of one run: its checks, flags, fluctuations and dispositions. */
export default async function CycleResults({ params, searchParams }: PageProps<"/engagements/[id]/results/[cycle]">) {
  const { id, cycle: slug } = await params;
  const { run } = await searchParams;
  const cycle = cycleBySlug(slug);
  if (!cycle) notFound();
  const v = await loadRunView(id, typeof run === "string" ? run : undefined);
  const back = `/engagements/${id}/results${v?.query ?? ""}`;
  const backLink = (
    <Link className={secondaryButtonClass} href={back}>
      <span aria-hidden="true">←</span> All cycles
    </Link>
  );
  if (!v)
    return (
      <div className="space-y-4">
        <Empty>No run yet.</Empty>
        {backLink}
      </div>
    );
  const { result } = v;
  if (result.outcome === "refused")
    return (
      <div className="space-y-4">
        <RunHeader v={v} title={cycle.name} />
        <RefusedRun v={v} />
        {backLink}
      </div>
    );

  const c = groupByCycle(result).cycles.find((x) => x.cycle.slug === cycle.slug)!;
  const i = CYCLE_LIST.findIndex((x) => x.slug === cycle.slug);
  const [prev, next] = [CYCLE_LIST[i - 1], CYCLE_LIST[i + 1]];
  const wasChosen = v.chosenCycles.has(cycle.name);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {backLink}
        {wasChosen ? <Badge tone={cycle.deep ? "blue" : "slate"}>{depthLabel(cycle)}</Badge> : <Badge tone="amber">Not chosen for this run</Badge>}
      </div>
      <RunHeader v={v} title={cycle.name} />
      <StopRuleNotice result={result} />
      {!wasChosen && (
        <Notice kind="warn">
          The {cycle.name.toLowerCase()} wasn&apos;t one of the cycles chosen for run #{v.chosen.number}, so it got the trial balance check only. Its accounts are still mapped and its lines still appear on the statements and in the initial analytical review.
        </Notice>
      )}

      <Card title="Line items" description={cycle.deep ? "Rebuilt from the journals by the cycle's checks, cross-checked against each other, the schedules and the trial balance." : "Last year's audited closing plus the year's journal lines must equal the trial balance; changes against last year are compared with the fluctuation thresholds."}>
        <ul className="flex flex-wrap gap-2 text-sm">
          {c.coverage.map((e) => (
            <li key={`${e.statement}|${e.lineItem}`}>
              <Badge tone={e.depth === "deep" ? "green" : e.depth === "shallow" ? "blue" : "slate"}>
                {e.lineItem} · {e.depth === "deep" ? "in depth" : e.depth === "shallow" ? "trial balance check" : "not examined (no accounts mapped)"}
              </Badge>
            </li>
          ))}
        </ul>
      </Card>

      <Card title={`Must be fixed (${c.differences.length})`}>
        <FlagList flags={c.differences} v={v} empty="No differences in this cycle: everything agrees to the cent." />
      </Card>

      <Card title={`Judgement flags (${c.judgementFlags.length})`}>
        <RankedFlags flags={c.judgementFlags} v={v} />
      </Card>

      <Card title={`Fluctuations against last year (${c.fluctuationsToExplain.length} to explain)`}>
        <FluctuationTable fluctuations={c.fluctuations} v={v} settings={result.settings} />
      </Card>

      <ChangeAnalysisView analyses={result.changeAnalysis} ratios={result.ratios} settings={result.settings} cycleName={cycle.name} />

      {cycle.deep && wasChosen ? (
        <>
          <Card title="Rollforwards">
            <Rollforwards rollforwards={c.rollforwards} />
          </Card>
          <Card title="Classifications of receivables journal lines">
            <Classifications lines={c.classifications} />
          </Card>
          <Card title="Provision matrix (reperformed)">
            <ProvisionMatrix matrix={c.provisionMatrix} />
          </Card>
          <Card title="Lead schedules">
            <LeadSchedules schedules={c.leadSchedules} />
          </Card>
        </>
      ) : (
        <>
          <Card title="Lead schedules">
            <LeadSchedules schedules={c.leadSchedules} />
          </Card>
          <Card title="Trial balance checks">
            <ShallowChecks checks={c.shallowChecks} />
          </Card>
        </>
      )}

      <nav aria-label="Other cycles" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
        {prev ? (
          <Link className={secondaryButtonClass} href={`/engagements/${id}/results/${prev.slug}${v.query}`}>
            <span aria-hidden="true">←</span> {prev.name}
          </Link>
        ) : (
          backLink
        )}
        {next ? (
          <Link className={secondaryButtonClass} href={`/engagements/${id}/results/${next.slug}${v.query}`}>
            {next.name} <span aria-hidden="true">→</span>
          </Link>
        ) : (
          backLink
        )}
      </nav>
    </div>
  );
}
