import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Empty, Notice, secondaryButtonClass } from "@/app/components/ui";
import { CYCLE_LIST, cycleBySlug, depthLabel, groupByCycle } from "@/lib/platform/cycles";
import { ChangeAnalysisView } from "../analysis";
import { Classifications, FlagList, FluctuationTable, LeadSchedules, loadRunView, openCount, ProvisionMatrix, RankedFlags, RefusedRun, Rollforwards, RunHeader, ShallowChecks, TradeReceivablesCheck } from "../view";
import { Section, Tiles } from "../parts";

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
  const receivables = c.rollforwards.filter((r) => r.basis === "schedule");
  const others = c.rollforwards.filter((r) => r.basis !== "schedule");
  const receivablesOff = c.differences.some((d) => d.kind === "schedule-vs-tb");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {backLink}
        {wasChosen ? <Badge tone={cycle.deep ? "blue" : "slate"}>{depthLabel(cycle)}</Badge> : <Badge tone="amber">Not chosen for this run</Badge>}
      </div>
      <RunHeader v={v} title={cycle.name} />
      {!wasChosen && <Notice kind="warn">Not chosen for run #{v.chosen.number}: trial balance check only.</Notice>}
      <Tiles
        tiles={[
          { label: "To fix", value: c.differences.length, note: c.differences.length ? `${openCount(c.differences, v)} without a disposition` : "Everything agrees", tone: c.differences.length ? "bad" : "good" },
          { label: "Judgement flags", value: c.judgementFlags.length, note: `${c.judgementFlags.filter((f) => f.rank === "above-pm").length} above performance materiality` },
          { label: "Lines to explain", value: c.fluctuationsToExplain.length, note: `Of ${c.fluctuations.length} lines` },
          { label: "Line items", value: c.coverage.length, note: `${c.coverage.filter((e) => e.depth === "deep").length} examined in depth` },
        ]}
      />

      <Section title="To fix" count={c.differences.length} tone={c.differences.length ? "alert" : "muted"} open={c.differences.length > 0} status={c.differences.length ? "Stops the run until fixed" : "Nothing to fix"}>
        <FlagList flags={[...c.differences].sort((x, y) => Math.abs(y.difference) - Math.abs(x.difference))} v={v} empty="Everything in this cycle agrees to the cent." />
      </Section>

      {receivables.length > 0 && (
        <Section title="Trade receivables: schedule against the trial balance" tone={receivablesOff ? "alert" : "plain"} open={receivablesOff} status={receivablesOff ? "Doesn't agree" : "✓ Agrees"}>
          <TradeReceivablesCheck result={result} />
        </Section>
      )}

      <Section title="Judgement flags" count={c.judgementFlags.length} status={c.judgementFlags.length ? `${openCount(c.judgementFlags, v)} without a disposition` : "None raised"}>
        <RankedFlags flags={c.judgementFlags} v={v} />
      </Section>

      <ChangeAnalysisView analyses={result.changeAnalysis} ratios={result.ratios} cycleName={cycle.name} />

      <Section title="Fluctuations: record your explanations" count={c.fluctuationsToExplain.length} status={`${openCount(c.fluctuationsToExplain, v)} without an explanation`}>
        <FluctuationTable fluctuations={c.fluctuations} v={v} settings={result.settings} />
      </Section>

      {cycle.deep && wasChosen ? (
        <>
          {others.length > 0 && (
            <Section title="Rollforwards" count={others.length}>
              <Rollforwards rollforwards={others} />
            </Section>
          )}
          <Section title="Receivables journal lines, by category" count={c.classifications.length} status="Placed by the rules">
            <Classifications lines={c.classifications} />
          </Section>
          <Section title="Provision matrix (reperformed)">
            <ProvisionMatrix matrix={c.provisionMatrix} />
          </Section>
          <Section title="Lead schedules" count={c.leadSchedules.length}>
            <LeadSchedules schedules={c.leadSchedules} />
          </Section>
        </>
      ) : (
        <>
          <Section title="Trial balance checks" count={c.shallowChecks.length} status={c.shallowChecks.some((x) => x.difference !== 0) ? "Some don't agree" : "✓ All agree"}>
            <ShallowChecks checks={c.shallowChecks} />
          </Section>
          <Section title="Lead schedules" count={c.leadSchedules.length}>
            <LeadSchedules schedules={c.leadSchedules} />
          </Section>
        </>
      )}

      <Section title="Line items in this cycle" count={c.coverage.length}>
        <ul className="flex flex-wrap gap-2 text-sm">
          {c.coverage.map((e) => (
            <li key={`${e.statement}|${e.lineItem}`}>
              <Badge tone={e.depth === "deep" ? "green" : e.depth === "shallow" ? "blue" : "slate"}>
                {e.lineItem} · {e.depth === "deep" ? "in depth" : e.depth === "shallow" ? "trial balance check" : "not examined (no accounts mapped)"}
              </Badge>
            </li>
          ))}
        </ul>
      </Section>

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
