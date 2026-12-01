import Link from "next/link";
import { Empty, linkClass, money } from "@/app/components/ui";
import { depthLabel, groupByCycle } from "@/lib/platform/cycles";
import { StepNav } from "../StepNav";
import { FlagList, loadRunView, openCount, RankedFlags, RefusedRun, RunHeader, StatementTable, StopRuleNotice, TradeReceivablesCheck } from "./view";
import { Chevron, Section, summaryClass, Tiles } from "./parts";
import { ChangeAnalysisView, DisclosureNotes, FinancialStatementsView, NotInThisRun } from "./analysis";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

/** The engagement-level summary of one run, with a card per cycle leading to its detail. */
export default async function Results({ params, searchParams }: PageProps<"/engagements/[id]/results">) {
  const { id } = await params;
  const { run } = await searchParams;
  const v = await loadRunView(id, typeof run === "string" ? run : undefined);
  if (!v)
    return (
      <>
        <Empty>No run yet.</Empty>
        <StepNav id={id} slug="results" />
      </>
    );
  const { result } = v;

  if (result.outcome === "refused") {
    return (
      <div className="space-y-4">
        <RunHeader v={v} />
        <RefusedRun v={v} />
        <StepNav id={id} slug="results" />
      </div>
    );
  }

  const { cycles, engagementWide } = groupByCycle(result);
  const currentKeys = new Set([...result.differences, ...result.judgementFlags, ...result.statements.differences].map((f) => f.key));
  const resolved = [...v.prevKeys].filter((k) => !currentKeys.has(k));
  const wideCount = engagementWide.differences.length + engagementWide.judgementFlags.length;
  const examination = (c: (typeof cycles)[number]) => (v.chosenCycles.has(c.cycle.name) ? depthLabel(c.cycle) : "Trial balance check only");
  const unit = result.settings.presentationUnit;
  const differences = [...result.differences].sort((x, y) => Math.abs(y.difference) - Math.abs(x.difference));
  const flags = result.judgementFlags;
  const abovePm = flags.filter((f) => f.rank === "above-pm").length;
  const toExplain = result.changeAnalysis ? result.changeAnalysis.filter((a) => a.needsExplanation).length : result.fluctuations.filter((f) => f.needsExplanation).length;
  const receivables = result.rollforwards.filter((r) => r.basis === "schedule");
  const receivablesOff = result.differences.filter((d) => d.kind === "schedule-vs-tb");
  const fs = result.financialStatements;

  return (
    <div className="space-y-4">
      <RunHeader v={v} />
      <StopRuleNotice result={result} />
      <Tiles
        tiles={[
          { label: "To fix", value: differences.length, note: differences.length ? `${openCount(differences, v)} without a disposition` : "Everything agrees", tone: differences.length ? "bad" : "good" },
          { label: "Judgement flags", value: flags.length, note: flags.length ? `${abovePm} above performance materiality` : "None raised", tone: abovePm ? "warn" : "plain" },
          { label: "Lines to explain", value: toExplain, note: "Moved above both thresholds" },
          {
            label: "Statement differences",
            value: result.statements.examined ? result.statements.differences.length : "—",
            note: result.statements.examined ? "Client's statements examined" : "Not examined: the run stopped",
            tone: result.statements.examined && result.statements.differences.length ? "bad" : "plain",
          },
        ]}
      />

      {resolved.length > 0 && (
        <Section title={`Resolved since run #${v.previous!.number}`} count={resolved.length} tone="muted">
          <ul className="list-inside list-disc text-sm text-emerald-900">
            {resolved.map((k) => (
              <li key={k}>{k.split("|").filter(Boolean).join(" · ")}</li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="To fix" count={differences.length} tone={differences.length ? "alert" : "muted"} open={differences.length > 0} status={differences.length ? "Stops the run until fixed" : "Nothing to fix"}>
        <FlagList flags={differences} v={v} empty="Every check agreed to the cent." />
      </Section>

      {receivables.length > 0 && (
        <Section
          title="Trade receivables: schedule against the trial balance"
          tone={receivablesOff.length ? "alert" : "plain"}
          open={receivablesOff.length > 0}
          status={receivablesOff.length ? receivablesOff.map((d) => `${d.movement}: ${money(d.difference)}`).join(" · ") : "✓ Agrees"}
        >
          <TradeReceivablesCheck result={result} />
        </Section>
      )}

      <Section title="Judgement flags" count={flags.length} status={flags.length ? `${openCount(flags, v)} without a disposition` : "None raised"}>
        <RankedFlags flags={flags} v={v} />
      </Section>

      <ChangeAnalysisView analyses={result.changeAnalysis} ratios={result.ratios} />

      <Section title="Cycles" count={cycles.filter((c) => v.chosenCycles.has(c.cycle.name)).length} status="Open a cycle for its checks and schedules">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-300 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="py-1.5">Cycle</th>
                <th className="py-1.5">Examination</th>
                <th className="py-1.5 pl-4 text-right">To fix</th>
                <th className="py-1.5 pl-4 text-right">Flags</th>
                <th className="py-1.5 pl-4 text-right">To explain</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {cycles.map((c) => (
                <tr key={c.cycle.slug}>
                  <td className="py-1.5">
                    <Link className={linkClass} href={`/engagements/${id}/results/${c.cycle.slug}${v.query}`}>
                      {c.cycle.name}
                    </Link>
                  </td>
                  <td className="text-slate-700">{examination(c)}</td>
                  <td className={`pl-4 text-right tabular-nums ${c.differences.length ? "font-semibold text-red-900" : "text-slate-500"}`}>{c.differences.length}</td>
                  <td className={`pl-4 text-right tabular-nums ${c.judgementFlags.length ? "" : "text-slate-500"}`}>{c.judgementFlags.length}</td>
                  <td className={`pl-4 text-right tabular-nums ${c.fluctuationsToExplain.length ? "" : "text-slate-500"}`}>{c.fluctuationsToExplain.length}</td>
                </tr>
              ))}
              {wideCount > 0 && (
                <tr>
                  <td className="py-1.5">Engagement-wide</td>
                  <td className="text-slate-700">Not tied to one line item</td>
                  <td className={`pl-4 text-right tabular-nums ${engagementWide.differences.length ? "font-semibold text-red-900" : "text-slate-500"}`}>{engagementWide.differences.length}</td>
                  <td className="pl-4 text-right tabular-nums">{engagementWide.judgementFlags.length}</td>
                  <td className="pl-4 text-right text-slate-500">—</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Financial statements" status={fs ? (fs.status === "draft" ? "Draft: rests on unresolved differences" : "Built from the examined figures") : undefined}>
        {fs ? (
          <div className="space-y-4">
            <FinancialStatementsView fs={fs} clientName={v.clientName} unit={unit} currency={v.currency} />
            <details className="group/sub">
              <summary className={`${summaryClass} py-1 text-sm font-semibold text-slate-900`}>
                <Chevron group="sub" />
                Notes ({fs.notes.length})
              </summary>
              <div className="mt-2">
                <DisclosureNotes notes={fs.notes} unit={unit} currency={v.currency} />
              </div>
            </details>
          </div>
        ) : (
          <NotInThisRun what="presented statements" />
        )}
      </Section>

      <Section
        title="Client's statements comparison"
        count={result.statements.examined ? result.statements.differences.length : undefined}
        tone={result.statements.examined && result.statements.differences.length ? "alert" : "plain"}
        open={result.statements.examined && result.statements.differences.length > 0}
        status={result.statements.examined ? (result.statements.differences.length ? undefined : "✓ Agrees") : "Not examined: the run stopped"}
      >
        {!result.statements.examined ? (
          <Empty>Not examined: {result.statements.reason ?? "the run stopped on differences"}.</Empty>
        ) : (
          <div className="space-y-4">
            <FlagList flags={result.statements.differences.map((f) => ({ ...f, lineItem: `${f.statement}: ${f.lineItem}` }))} v={v} empty="The client's statements agree with the examined figures." />
            <details className="group/sub">
              <summary className={`${summaryClass} py-1 text-sm font-semibold text-slate-900`}>
                <Chevron group="sub" />
                Line-by-line comparison
              </summary>
              <div className="mt-2">
                <StatementTable result={result} unit={result.settings.presentationUnit} />
              </div>
            </details>
          </div>
        )}
      </Section>

      <StepNav id={id} slug="results" />
    </div>
  );
}
