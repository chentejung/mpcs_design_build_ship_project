import Link from "next/link";
import { Badge, Card, Empty, linkClass, secondaryButtonClass, SectionHeading } from "@/app/components/ui";
import { depthLabel, groupByCycle } from "@/lib/platform/cycles";
import { StepNav } from "../StepNav";
import { FlagItem, FlagList, loadRunView, RefusedRun, RunHeader, StatementTable, StopRuleNotice } from "./view";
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
        <Empty>No run yet. Results appear here after the first run.</Empty>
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
  const unexplained = (fs: { key: string }[]) => fs.filter((f) => !v.dispositions.has(f.key)).length;
  const wideCount = engagementWide.differences.length + engagementWide.judgementFlags.length;
  const chosen = cycles.filter((c) => v.chosenCycles.has(c.cycle.name));
  const notChosen = cycles.filter((c) => !v.chosenCycles.has(c.cycle.name));
  const examination = (c: (typeof cycles)[number]) => (v.chosenCycles.has(c.cycle.name) ? depthLabel(c.cycle) : "Not chosen: trial balance check only");
  const unit = result.settings.presentationUnit;

  return (
    <div className="space-y-6">
      <RunHeader v={v} />
      <StopRuleNotice result={result} />

      {resolved.length > 0 && (
        <Card title={`Resolved since run #${v.previous!.number}`}>
          <ul className="list-inside list-disc text-sm text-emerald-900">
            {resolved.map((k) => (
              <li key={k}>{k.split("|").filter(Boolean).join(" · ")}</li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Summary by cycle" description="Differences stop the run; judgement flags and fluctuations need a disposition but never stop it.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-600">
              <tr>
                <th className="py-1">Cycle</th>
                <th>Examination</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Differences</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Judgement flags</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Fluctuations to explain</th>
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
                  <td className={`text-right ${c.differences.length ? "font-semibold text-red-900" : ""}`}>{c.differences.length}</td>
                  <td className="pl-4 text-right whitespace-nowrap tabular-nums">{c.judgementFlags.length}</td>
                  <td className="pl-4 text-right whitespace-nowrap tabular-nums">{c.fluctuationsToExplain.length}</td>
                </tr>
              ))}
              {wideCount > 0 && (
                <tr>
                  <td className="py-1.5">Engagement-wide</td>
                  <td className="text-slate-700">Not tied to one line item</td>
                  <td className={`text-right ${engagementWide.differences.length ? "font-semibold text-red-900" : ""}`}>{engagementWide.differences.length}</td>
                  <td className="pl-4 text-right whitespace-nowrap tabular-nums">{engagementWide.judgementFlags.length}</td>
                  <td className="pl-4 text-right whitespace-nowrap tabular-nums">—</td>
                </tr>
              )}
              <tr>
                <td className="py-1.5">Statements comparison</td>
                <td className="text-slate-700">{result.statements.examined ? "Examined" : "Not examined"}</td>
                <td className={`text-right ${result.statements.differences.length ? "font-semibold text-red-900" : ""}`}>{result.statements.examined ? result.statements.differences.length : "—"}</td>
                <td className="pl-4 text-right whitespace-nowrap tabular-nums">—</td>
                <td className="pl-4 text-right whitespace-nowrap tabular-nums">—</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <section className="space-y-3">
        <SectionHeading
          title="Chosen cycles"
          description={v.cyclesChosen ? "The cycles the auditor chose for this run. Open a cycle for its checks, flags and dispositions." : "This run was recorded before cycles were chosen, so every cycle was examined. Open a cycle for its checks, flags and dispositions."}
        />
        <div className="grid gap-4 md:grid-cols-2">
          {chosen.map((c) => {
            const open = unexplained([...c.differences, ...c.judgementFlags, ...c.fluctuationsToExplain]);
            return (
              <Card
                key={c.cycle.slug}
                title={c.cycle.name}
                actions={c.differences.length ? <Badge tone="red">{c.differences.length} to fix</Badge> : <Badge tone="green">✓ No differences</Badge>}
              >
                <p className="text-sm">
                  <Badge tone={c.cycle.deep ? "blue" : "slate"}>{depthLabel(c.cycle)}</Badge>
                </p>
                <p className="mt-2 text-sm text-slate-700">{c.lineItems.join(", ") || "No line items"}</p>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-2">
                    <dt className="text-xs text-slate-600">Differences</dt>
                    <dd className={`text-lg font-semibold ${c.differences.length ? "text-red-900" : ""}`}>{c.differences.length}</dd>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-2">
                    <dt className="text-xs text-slate-600">Judgement flags</dt>
                    <dd className="text-lg font-semibold">{c.judgementFlags.length}</dd>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-2">
                    <dt className="text-xs text-slate-600">Fluctuations to explain</dt>
                    <dd className="text-lg font-semibold">{c.fluctuationsToExplain.length}</dd>
                  </div>
                </dl>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-slate-700">{open ? `${open} without a disposition` : "Nothing waiting for a disposition"}</span>
                  <Link className={secondaryButtonClass} href={`/engagements/${id}/results/${c.cycle.slug}${v.query}`}>
                    Open {c.cycle.name.toLowerCase()} <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
        {notChosen.length > 0 && (
          <Card tone="muted" title="Not chosen for this run">
            <p className="text-sm text-slate-800">These cycles got the trial balance check only; any difference still stops the run and is listed in its cycle.</p>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {notChosen.map((c) => (
                <li key={c.cycle.slug}>
                  <Link className={linkClass} href={`/engagements/${id}/results/${c.cycle.slug}${v.query}`}>
                    {c.cycle.name}
                  </Link>
                  {c.differences.length > 0 && <span className="ml-1 font-semibold text-red-900">({c.differences.length} to fix)</span>}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <ChangeAnalysisView analyses={result.changeAnalysis} ratios={result.ratios} settings={result.settings} />

      <section className="space-y-3">
        <SectionHeading title="Financial statements" description="The four primary statements built from the examined figures, with the notes showing which accounts are classified under each note line." />
        {result.financialStatements ? (
          <>
            <FinancialStatementsView fs={result.financialStatements} clientName={v.clientName} unit={unit} currency={v.currency} />
            <DisclosureNotes notes={result.financialStatements.notes} unit={unit} currency={v.currency} />
          </>
        ) : (
          <Card>
            <NotInThisRun what="presented statements" />
          </Card>
        )}
      </section>

      {wideCount > 0 && (
        <Card title={`Engagement-wide differences and flags (${wideCount})`}>
          <FlagList flags={[...engagementWide.differences, ...engagementWide.judgementFlags]} v={v} empty="None." />
        </Card>
      )}

      <Card title={`Statements comparison${result.statements.examined ? ` (${result.statements.differences.length} difference(s))` : ""}`}>
        {!result.statements.examined ? (
          <Empty>Not examined: {result.statements.reason ?? "the run stopped on differences"}.</Empty>
        ) : (
          <>
            {result.statements.differences.length > 0 && (
              <ul className="mb-4 divide-y divide-slate-200">
                {result.statements.differences.map((f) => (
                  <FlagItem key={f.key} f={{ ...f, lineItem: `${f.statement}: ${f.lineItem}` }} v={v} />
                ))}
              </ul>
            )}
            <StatementTable result={result} unit={result.settings.presentationUnit} />
          </>
        )}
      </Card>

      {result.notes.length > 0 && (
        <Card title="Notes">
          <ul className="list-inside list-disc text-sm">
            {result.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </Card>
      )}
      <StepNav id={id} slug="results" />
    </div>
  );
}
