import Link from "next/link";
import { Badge, Card, money, Notice } from "@/app/components/ui";
import { loadEngagement, loadRuns } from "../context";
import { DispositionForm } from "../PrepForms";
import { OutcomeBadge } from "../OutcomeBadge";
import { RANK_LABELS, sourceText } from "@/lib/export/workpapers";
import type { Difference, JudgementFlag, Problem, RunRefused, RunResult, StatementDifference } from "@/lib/engine";

type Disposition = { flag_key: string; outcome: string; note: string; source: string | null; created_at: string; run_id: string; author: string };
type AnyFlag = (Difference | JudgementFlag | StatementDifference) & { key: string };

const outcomeLabel: Record<string, string> = {
  "corrected-by-client": "Corrected by client",
  explained: "Explained, not a misstatement",
  "possible-misstatement": "Possible misstatement",
};

function keysOf(r: RunResult | RunRefused | null): Set<string> {
  if (!r || r.outcome === "refused") return new Set();
  return new Set([...r.differences, ...r.judgementFlags, ...r.statements.differences].map((f) => f.key));
}

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Results({ params, searchParams }: PageProps<"/engagements/[id]/results">) {
  const { id } = await params;
  const { run: runParam } = await searchParams;
  const { supabase, engagement, canPrepare } = await loadEngagement(id);
  const runs = await loadRuns(id);
  if (!runs.length) return <Notice kind="info">No run yet.</Notice>;
  const chosen = runs.find((r) => String(r.number) === String(runParam)) ?? runs[0];
  const previous = runs.find((r) => r.number < chosen.number && r.outcome !== "refused");

  const [{ data: run }, { data: prevRun }, { data: dispositions }] = await Promise.all([
    supabase.from("runs").select("id, number, result, settings").eq("id", chosen.id).single(),
    previous ? supabase.from("runs").select("result").eq("id", previous.id).single() : Promise.resolve({ data: null }),
    supabase.from("dispositions").select("flag_key, outcome, note, source, created_at, run_id, author").eq("engagement_id", id).order("created_at"),
  ]);
  const result = run!.result as RunResult | RunRefused;
  const names = new Map(engagement.members.map((m) => [m.user_id, m.full_name]));
  const runNumber = new Map(runs.map((r) => [r.id, r.number]));
  const latestDisposition = new Map<string, Disposition>();
  for (const d of (dispositions ?? []) as Disposition[]) latestDisposition.set(d.flag_key, d);
  const prevKeys = keysOf((prevRun?.result as RunResult | RunRefused) ?? null);
  const canDispose = canPrepare && chosen.id === runs[0].id;

  const header = (
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="text-xl font-semibold">Run #{chosen.number}</h2>
      <OutcomeBadge outcome={chosen.outcome} />
      <span className="text-sm text-slate-600">
        {new Date(chosen.started_at).toLocaleString("en-GB")} · {names.get(chosen.started_by) ?? "Former team member"}
      </span>
      {result.outcome !== "refused" && (
        <a className="text-sm text-blue-700 underline" href={`/api/runs/${chosen.id}/workpapers`}>
          Download workpapers (Excel)
        </a>
      )}
      {chosen.id !== runs[0].id && (
        <Link className="text-sm text-blue-700 underline" href={`/engagements/${id}/results`}>
          Go to the latest run
        </Link>
      )}
    </div>
  );

  if (result.outcome === "refused") {
    return (
      <div className="space-y-4">
        {header}
        <Card title="The run was refused">
          <p className="mb-2 text-sm text-slate-600">Nothing was examined. Fix these and run again:</p>
          <ProblemList problems={result.problems} />
        </Card>
      </div>
    );
  }

  const unit = result.settings.presentationUnit;
  const status = (key: string) => (!previous ? null : prevKeys.has(key) ? <Badge tone="amber">Still open</Badge> : <Badge tone="blue">New</Badge>);
  const currentKeys = keysOf(result);
  const resolved = [...prevKeys].filter((k) => !currentKeys.has(k));

  const FlagItem = ({ f, rank }: { f: AnyFlag; rank?: string }) => {
    const d = latestDisposition.get(f.key);
    return (
      <li className="py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{f.lineItem ?? "Engagement-wide"}</span>
          {rank && <Badge tone={rank === "above-pm" ? "red" : rank === "between" ? "amber" : "slate"}>{RANK_LABELS[rank as keyof typeof RANK_LABELS]}</Badge>}
          {status(f.key)}
          {"restsOnUnclassified" in f && f.restsOnUnclassified && <Badge tone="amber">Rests on unclassified lines</Badge>}
        </div>
        <p className="mt-1 text-sm">{f.description}</p>
        <p className="text-sm text-slate-600">
          Expected {money(f.expected)} · actual {money(f.actual)} · <strong>difference {money(f.difference)}</strong>
        </p>
        {f.sources.length > 0 && <p className="text-xs text-slate-500">Sources: {f.sources.map(sourceText).join("; ")}</p>}
        {"candidates" in f && f.candidates.filter((c) => c.matched).length > 0 && (
          <p className="text-xs text-slate-600">Likely cause: {f.candidates.filter((c) => c.matched).map((c) => c.note).join(" ")}</p>
        )}
        {d && (
          <p className="mt-1 text-sm text-emerald-900">
            {outcomeLabel[d.outcome]}: {d.note}
            {d.source ? ` (source: ${d.source})` : ""} — {names.get(d.author) ?? "team member"}, run #{runNumber.get(d.run_id)}
          </p>
        )}
        {canDispose && <DispositionForm engagementId={id} runId={chosen.id} flagKey={f.key} />}
      </li>
    );
  };

  const ranks = ["above-pm", "between", "clearly-trivial"] as const;

  return (
    <div className="space-y-4">
      {header}
      {result.outcome === "stopped" ? (
        <Notice kind="error">
          Stopped: {result.differences.length} difference(s) must be fixed before the client&apos;s statements are examined. Every difference across all line items is listed below.
        </Notice>
      ) : (
        <Notice kind="info">Every check before the statements agreed exactly, so the client&apos;s four statements were examined.</Notice>
      )}

      {resolved.length > 0 && (
        <Card title={`Resolved since run #${previous!.number}`}>
          <ul className="list-inside list-disc text-sm text-emerald-900">
            {resolved.map((k) => (
              <li key={k}>{k.split("|").filter(Boolean).join(" · ")}</li>
            ))}
          </ul>
        </Card>
      )}

      <Card title={`Must be fixed (${result.differences.length})`}>
        {result.differences.length === 0 ? (
          <p className="text-sm text-slate-600">No differences: opening balances, schedules, rollforwards, the aged listing and the cross-checks all agree to the cent.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {result.differences.map((f) => (
              <FlagItem key={f.key} f={f} />
            ))}
          </ul>
        )}
      </Card>

      <Card title={`Statements comparison${result.statements.examined ? ` (${result.statements.differences.length} difference(s))` : ""}`}>
        {!result.statements.examined ? (
          <p className="text-sm text-slate-600">Not examined: {result.statements.reason ?? "the run stopped on the differences above"}.</p>
        ) : (
          <>
            {result.statements.differences.length > 0 && (
              <ul className="mb-4 divide-y divide-slate-100">
                {result.statements.differences.map((f) => (
                  <FlagItem key={f.key} f={{ ...f, lineItem: `${f.statement}: ${f.lineItem}` }} />
                ))}
              </ul>
            )}
            <StatementTable result={result} unit={unit} />
          </>
        )}
      </Card>

      <Card title={`Judgement flags (${result.judgementFlags.length})`}>
        {result.judgementFlags.length === 0 ? (
          <p className="text-sm text-slate-600">None.</p>
        ) : (
          ranks.map((rank) => {
            const flags = result.judgementFlags.filter((f) => f.rank === rank);
            return flags.length ? (
              <div key={rank} className="mb-3">
                <h3 className="text-sm font-semibold">{RANK_LABELS[rank]}</h3>
                <ul className="divide-y divide-slate-100">
                  {flags.map((f) => (
                    <FlagItem key={f.key} f={f} rank={rank} />
                  ))}
                </ul>
              </div>
            ) : null;
          })
        )}
      </Card>

      <Card title="Fluctuations against last year">
        <p className="mb-2 text-xs text-slate-500">
          Explanation needed above both {result.settings.fluctuationPercent}% and {money(result.settings.fluctuationAmount)}. Fluctuations never stop a run.
        </p>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="py-1">Line item</th>
              <th className="text-right">Last year</th>
              <th className="text-right">This year</th>
              <th className="text-right">Change</th>
              <th className="text-right">%</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {result.fluctuations.map((f) => {
              const d = latestDisposition.get(f.key);
              return (
                <tr key={f.key} className={f.needsExplanation ? "bg-amber-50/60" : ""}>
                  <td className="py-2 align-top">
                    {f.lineItem}
                    {f.needsExplanation && (
                      <div>
                        {d ? (
                          <p className="text-xs text-emerald-900">
                            {d.note}
                            {d.source ? ` (source: ${d.source})` : ""}
                          </p>
                        ) : (
                          <Badge tone="amber">Needs explanation</Badge>
                        )}
                        {canDispose && <DispositionForm engagementId={id} runId={chosen.id} flagKey={f.key} fluctuation />}
                      </div>
                    )}
                  </td>
                  <td className="text-right align-top">{money(f.priorYear)}</td>
                  <td className="text-right align-top">{money(f.currentYear)}</td>
                  <td className="text-right align-top">{money(f.change)}</td>
                  <td className="text-right align-top">{f.changePercent === null ? "n/a" : `${f.changePercent.toFixed(1)}%`}</td>
                  <td />
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <Card title="Rollforwards">
        <div className="grid gap-4 md:grid-cols-2">
          {result.rollforwards.map((rf) => (
            <div key={rf.title}>
              <h3 className="text-sm font-semibold">{rf.title}</h3>
              <table className="mt-1 w-full text-sm">
                <thead className="text-left text-slate-500">
                  <tr>
                    <th />
                    <th className="text-right">Rebuilt</th>
                    <th className="text-right">Client schedule</th>
                  </tr>
                </thead>
                <tbody>
                  {rf.rows.map((row) => (
                    <tr key={row.label}>
                      <td className="py-0.5">{row.label}</td>
                      <td className="text-right">{money(row.rebuilt)}</td>
                      <td className="text-right">{row.schedule === null ? "—" : money(row.schedule)}</td>
                    </tr>
                  ))}
                  <tr className="border-t">
                    <td className="py-0.5">Closing per trial balance</td>
                    <td className="text-right">{money(rf.closingTb)}</td>
                    <td />
                  </tr>
                  {rf.closingListing !== null && (
                    <tr>
                      <td className="py-0.5">Closing per aged listing</td>
                      <td className="text-right">{money(rf.closingListing)}</td>
                      <td />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Lead schedules">
        {result.leadSchedules.map((ls) => (
          <div key={ls.lineItem} className="mb-3">
            <h3 className="text-sm font-semibold">{ls.lineItem}</h3>
            <table className="mt-1 w-full text-sm">
              <thead className="text-left text-slate-500">
                <tr>
                  <th>Account</th>
                  <th className="text-right">Last year</th>
                  <th className="text-right">This year</th>
                  <th className="text-right">Change</th>
                </tr>
              </thead>
              <tbody>
                {ls.accounts.map((a) => (
                  <tr key={a.account}>
                    <td className="py-0.5">
                      {a.account} {a.name}
                      {a.component ? ` (${a.component})` : ""}
                    </td>
                    <td className="text-right">{money(a.priorYear)}</td>
                    <td className="text-right">{money(a.currentYear)}</td>
                    <td className="text-right">{money(a.change)}</td>
                  </tr>
                ))}
                <tr className="border-t font-medium">
                  <td className="py-0.5">Total</td>
                  <td className="text-right">{money(ls.totalPriorYear)}</td>
                  <td className="text-right">{money(ls.totalCurrentYear)}</td>
                  <td className="text-right">{money(ls.totalCurrentYear - ls.totalPriorYear)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ))}
      </Card>

      <Card title="Coverage">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-slate-100">
            {result.coverage.map((c) => (
              <tr key={`${c.statement}|${c.lineItem}`}>
                <td className="py-1">{c.lineItem}</td>
                <td className="text-slate-600">{c.statement}</td>
                <td className="text-slate-600">{c.cycle}</td>
                <td>
                  <Badge tone={c.depth === "deep" ? "green" : c.depth === "shallow" ? "blue" : "slate"}>{c.depth}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
    </div>
  );
}

function ProblemList({ problems }: { problems: Problem[] }) {
  return (
    <ul className="list-inside list-disc text-sm text-amber-900">
      {problems.map((p, i) => (
        <li key={i}>{p.message}</li>
      ))}
    </ul>
  );
}

function StatementTable({ result, unit }: { result: RunResult; unit: 1 | 1000 }) {
  const flagged = new Set(result.statements.differences.map((d) => `${d.statement}|${d.lineItem}`));
  const statements = [...new Set(result.statements.rows.map((r) => r.statement))];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {statements.map((s) => (
        <div key={s}>
          <h3 className="text-sm font-semibold">{s}</h3>
          <table className="mt-1 w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr>
                <th />
                <th className="text-right">Client</th>
                <th className="text-right">Rebuilt</th>
                <th className="text-right">Comparative</th>
              </tr>
            </thead>
            <tbody>
              {result.statements.rows
                .filter((r) => r.statement === s)
                .map((r) => (
                  <tr key={r.caption} className={`${flagged.has(`${s}|${r.caption}`) ? "bg-red-50 text-red-900" : ""} ${r.kind === "total" ? "font-medium" : ""}`}>
                    <td className="py-0.5">{r.caption}</td>
                    <td className="text-right">{money(r.presented, unit)}</td>
                    <td className="text-right">{money(r.rebuilt, unit)}</td>
                    <td className="text-right">{money(r.comparative, unit)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
