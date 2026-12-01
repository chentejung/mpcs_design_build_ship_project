// Shared pieces of the results summary and the cycle pages (server components).
import Link from "next/link";
import { cache } from "react";
import { Badge, buttonClass, Card, Empty, linkClass, money, Notice, when } from "@/app/components/ui";
import { sourceText } from "@/lib/export/workpapers";
import { examinedCycles } from "@/lib/platform/cycles";
import type {
  ClassifiedLine,
  Difference,
  Fluctuation,
  JudgementFlag,
  LeadSchedule,
  Problem,
  ProvisionMatrixReperformance,
  Reconciliation,
  Rollforward,
  RunRefused,
  RunResult,
  ShallowCheck,
  StatementDifference,
} from "@/lib/engine";
import { loadEngagement, loadRuns, type RunRow } from "../context";
import { DispositionForm } from "../PrepForms";
import { OutcomeBadge } from "../OutcomeBadge";
import { Chevron, findingTitle, summaryClass, Tiles } from "./parts";

type Disposition = { flag_key: string; outcome: string; note: string; source: string | null; created_at: string; run_id: string; author: string };
export type AnyFlag = (Difference | JudgementFlag | StatementDifference) & { key: string };

const outcomeLabel: Record<string, string> = {
  "corrected-by-client": "Corrected by client",
  explained: "Explained, not a misstatement",
  "possible-misstatement": "Possible misstatement",
};

function keysOf(r: RunResult | RunRefused | null): Set<string> {
  if (!r || r.outcome === "refused") return new Set();
  return new Set([...r.differences, ...r.judgementFlags, ...r.statements.differences].map((f) => f.key));
}

/** What a results page needs about the chosen run: its result, the previous run's flags, and every disposition. */
export type RunView = {
  engagementId: string;
  runs: RunRow[];
  chosen: RunRow;
  previous: RunRow | undefined;
  result: RunResult | RunRefused;
  names: Map<string, string>;
  runNumber: Map<string, number>;
  dispositions: Map<string, Disposition>;
  prevKeys: Set<string>;
  /** Dispositions are recorded against the latest run only. */
  canDispose: boolean;
  /** "?run=N" when a run other than the latest is shown, for links between results pages. */
  query: string;
  /** The cycles the run examined as chosen (every cycle for runs recorded before cycles were chosen). */
  chosenCycles: Set<string>;
  /** Whether the auditor chose the cycles for this run (older runs examined every cycle). */
  cyclesChosen: boolean;
  clientName: string;
  currency: string;
};

export const loadRunView = cache(async (id: string, runParam: string | undefined): Promise<RunView | null> => {
  const { supabase, engagement, canPrepare } = await loadEngagement(id);
  const runs = await loadRuns(id);
  if (!runs.length) return null;
  const chosen = runs.find((r) => String(r.number) === String(runParam)) ?? runs[0];
  const previous = runs.find((r) => r.number < chosen.number && r.outcome !== "refused");
  const [{ data: run }, { data: prevRun }, { data: dispositions }] = await Promise.all([
    supabase.from("runs").select("id, number, result, settings, cycles:preparation->cycles").eq("id", chosen.id).single(),
    previous ? supabase.from("runs").select("result").eq("id", previous.id).single() : Promise.resolve({ data: null }),
    supabase.from("dispositions").select("flag_key, outcome, note, source, created_at, run_id, author").eq("engagement_id", id).order("created_at"),
  ]);
  const latest = new Map<string, Disposition>();
  for (const d of (dispositions ?? []) as Disposition[]) latest.set(d.flag_key, d);
  return {
    engagementId: id,
    runs,
    chosen,
    previous,
    result: run!.result as RunResult | RunRefused,
    names: new Map(engagement.members.map((m) => [m.user_id, m.full_name])),
    runNumber: new Map(runs.map((r) => [r.id, r.number])),
    dispositions: latest,
    prevKeys: keysOf((prevRun?.result as RunResult | RunRefused) ?? null),
    canDispose: canPrepare && chosen.id === runs[0].id,
    query: chosen.id === runs[0].id ? "" : `?run=${chosen.number}`,
    chosenCycles: examinedCycles(run!.cycles as string[] | null),
    cyclesChosen: Array.isArray(run!.cycles) && run!.cycles.length > 0,
    clientName: engagement.client.name,
    currency: engagement.currency,
  };
});

export function RunHeader({ v, title }: { v: RunView; title?: string }) {
  const { chosen, result, runs } = v;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-semibold">{title ?? `Run #${chosen.number}`}</h2>
        <OutcomeBadge outcome={chosen.outcome} />
        <span className="text-sm text-slate-700">
          {title ? `Run #${chosen.number} · ` : ""}
          {when(chosen.started_at)} · {v.names.get(chosen.started_by) ?? "Former team member"}
        </span>
        {chosen.id !== runs[0].id && (
          <Link className={`${linkClass} text-sm`} href={`/engagements/${v.engagementId}/results`}>
            Go to the latest run
          </Link>
        )}
      </div>
      {result.outcome !== "refused" && (
        <a className={buttonClass} href={`/api/runs/${chosen.id}/workpapers`}>
          Download workpapers (Excel)
        </a>
      )}
    </div>
  );
}

const RANK_SHORT = { "above-pm": "Above PM", between: "Between thresholds", "clearly-trivial": "Clearly trivial" } as const;
const RANK_TONE = { "above-pm": "red", between: "amber", "clearly-trivial": "slate" } as const;

/**
 * One difference or flag as a toggle: a one-line summary (what, where, how much, its state), with
 * the engine's full description, the figures, sources, the transactions behind it and the
 * disposition form inside.
 */
export function FlagItem({ f, v }: { f: AnyFlag; v: RunView }) {
  const d = v.dispositions.get(f.key);
  const rank = "rank" in f ? f.rank : undefined;
  const where = [f.lineItem ?? "Engagement-wide", "movement" in f ? f.movement : null].filter(Boolean).join(" · ");
  const likely = "candidates" in f ? f.candidates.filter((c) => c.matched) : [];
  return (
    <li>
      <details className="group/item">
        <summary className={`${summaryClass} flex-wrap px-3 py-2.5 hover:bg-slate-50`}>
          <Chevron group="item" />
          <span className="font-medium text-slate-900">{findingTitle(f)}</span>
          <span className="text-sm text-slate-600">{where}</span>
          <span className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
            {rank && <Badge tone={RANK_TONE[rank]}>{RANK_SHORT[rank]}</Badge>}
            {v.previous && (v.prevKeys.has(f.key) ? <Badge tone="amber">Still open</Badge> : <Badge tone="blue">New</Badge>)}
            {d && (
              <Badge tone="green">
                <span aria-hidden="true">✓</span> {outcomeLabel[d.outcome]}
              </Badge>
            )}
            <span className="w-28 text-right font-semibold whitespace-nowrap tabular-nums text-slate-900">{money(f.difference)}</span>
          </span>
        </summary>
        <div className="space-y-2 border-t border-slate-100 bg-slate-50/60 px-3 py-3 pl-8 text-sm">
          <p className="text-slate-900">{f.description}</p>
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-slate-700">
            <div>
              <dt className="inline">Expected </dt>
              <dd className="inline font-medium tabular-nums text-slate-900">{money(f.expected)}</dd>
            </div>
            <div>
              <dt className="inline">Actual </dt>
              <dd className="inline font-medium tabular-nums text-slate-900">{money(f.actual)}</dd>
            </div>
            <div>
              <dt className="inline">Difference </dt>
              <dd className="inline font-semibold tabular-nums text-slate-900">{money(f.difference)}</dd>
            </div>
          </dl>
          {likely.length > 0 && <p className="text-slate-800">Likely cause: {likely.map((c) => c.note).join(" ")}</p>}
          {"reconciliation" in f && f.reconciliation && <ReconciliationView r={f.reconciliation} />}
          {f.sources.length > 0 && <p className="text-xs text-slate-600">Sources: {f.sources.map(sourceText).join("; ")}</p>}
          {d && (
            <p className="rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-emerald-900">
              {outcomeLabel[d.outcome]}: {d.note}
              {d.source ? ` (source: ${d.source})` : ""} — {v.names.get(d.author) ?? "team member"}, run #{v.runNumber.get(d.run_id)}
            </p>
          )}
          {v.canDispose && <DispositionForm engagementId={v.engagementId} runId={v.chosen.id} flagKey={f.key} />}
        </div>
      </details>
    </li>
  );
}

export function FlagList({ flags, v, empty }: { flags: AnyFlag[]; v: RunView; empty: string }) {
  if (!flags.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
      {flags.map((f) => (
        <FlagItem key={f.key} f={f} v={v} />
      ))}
    </ul>
  );
}

const RANKS = ["above-pm", "between", "clearly-trivial"] as const;

/** Judgement flags, most significant first: by rank (performance materiality, clearly trivial), then by size. */
export function RankedFlags({ flags, v }: { flags: JudgementFlag[]; v: RunView }) {
  const sorted = [...flags].sort((a, b) => RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank) || Math.abs(b.difference) - Math.abs(a.difference));
  return <FlagList flags={sorted} v={v} empty="No judgement flags." />;
}

/** How many of these findings have no disposition yet, for a section header. */
export function openCount(flags: { key: string }[], v: RunView) {
  return flags.filter((f) => !v.dispositions.has(f.key)).length;
}

export function FluctuationTable({ fluctuations, v, settings }: { fluctuations: Fluctuation[]; v: RunView; settings: RunResult["settings"] }) {
  return (
    <>
      <p className="mb-2 text-xs text-slate-600">
        Explanation needed above both {settings.fluctuationPercent}% and {money(settings.fluctuationAmount)}.
      </p>
      {fluctuations.length === 0 ? (
        <Empty>No line items to compare.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-600">
              <tr>
                <th className="py-1">Line item</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Last year</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">This year</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Change</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {fluctuations.map((f) => {
                const d = v.dispositions.get(f.key);
                return (
                  <tr key={f.key} className={f.needsExplanation && !d ? "bg-amber-50" : ""}>
                    <td className="py-2 align-top">
                      {f.lineItem}
                      {f.needsExplanation && (
                        <div>
                          {d ? (
                            <p className="mt-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs text-emerald-900">
                              <span aria-hidden="true">✓ </span>
                              {d.note}
                              {d.source ? ` (source: ${d.source})` : ""}
                            </p>
                          ) : (
                            <Badge tone="amber">
                              <span aria-hidden="true">⚠</span> Needs explanation
                            </Badge>
                          )}
                          {v.canDispose && <DispositionForm engagementId={v.engagementId} runId={v.chosen.id} flagKey={f.key} fluctuation />}
                        </div>
                      )}
                    </td>
                    <td className="pl-4 text-right align-top whitespace-nowrap tabular-nums">{money(f.priorYear)}</td>
                    <td className="pl-4 text-right align-top whitespace-nowrap tabular-nums">{money(f.currentYear)}</td>
                    <td className="pl-4 text-right align-top whitespace-nowrap tabular-nums">{money(f.change)}</td>
                    <td className="pl-4 text-right align-top whitespace-nowrap tabular-nums">{f.changePercent === null ? "n/a" : `${f.changePercent.toFixed(1)}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const drCr = (n: number) => (n >= 0 ? `Dr ${money(n)}` : `Cr ${money(-n)}`);

/** The journal lines behind a difference between a client schedule and the trial balance. */
export function ReconciliationView({ r }: { r: Reconciliation }) {
  const lines = [
    ...r.journalOnly.map((l) => ({ ...l, where: "In the journal export, missing from the schedule", journal: drCr(l.amount), schedule: "—" })),
    ...r.scheduleOnly.map((l) => ({ ...l, where: "On the schedule, not in the journal export", journal: "—", schedule: drCr(l.amount) })),
    ...r.amountDiffers.map((l) => ({ ...l, where: "Amount differs", journal: drCr(l.journal), schedule: drCr(l.schedule) })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.entry.localeCompare(b.entry));
  return (
    <div className="mt-2 rounded-md border border-amber-300 bg-amber-50/50 p-3">
      <p className="text-sm font-semibold text-slate-900">Transactions that make the difference</p>
      {lines.length > 0 ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-amber-300 text-left text-xs font-semibold uppercase tracking-wide text-slate-700">
              <tr>
                <th className="py-1 pr-3">Entry</th>
                <th className="py-1 pr-3">Date</th>
                <th className="py-1 pr-3">Account</th>
                <th className="py-1 pr-3">Description</th>
                <th className="py-1 pr-3 text-right">Journal export</th>
                <th className="py-1 pr-3 text-right">Schedule</th>
                <th className="py-1">Finding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-amber-200">
              {lines.map((l, i) => (
                <tr key={`${l.entry}|${l.account}|${i}`}>
                  <td className="py-1 pr-3 align-top font-mono text-xs leading-5 whitespace-nowrap">{l.entry}</td>
                  <td className="py-1 pr-3 align-top whitespace-nowrap">{l.date}</td>
                  <td className="py-1 pr-3 align-top whitespace-nowrap">
                    {l.account} {l.accountName}
                  </td>
                  <td className="py-1 pr-3 align-top">{l.description}</td>
                  <td className="py-1 pr-3 text-right align-top whitespace-nowrap tabular-nums">{l.journal}</td>
                  <td className="py-1 pr-3 text-right align-top whitespace-nowrap tabular-nums">{l.schedule}</td>
                  <td className="py-1 align-top text-slate-800">{l.where}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-1 text-sm text-slate-800">The schedule and the journal export agree line for line on these accounts: the trial balance holds an amount neither carries, such as a top-side adjustment or a posting made after the export was run.</p>
      )}
      <p className="mt-2 text-xs text-slate-700">
        Explained by these lines: {money(r.explained)} · not explained: <strong>{money(r.unexplained)}</strong>
      </p>
    </div>
  );
}

export function Rollforwards({ rollforwards }: { rollforwards: Rollforward[] }) {
  if (!rollforwards.length) return <Empty>No rollforwards in this run.</Empty>;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {rollforwards.map((rf) => (rf.basis === "schedule" ? <ScheduleRollforward key={rf.title} rf={rf} /> : (
        <div key={rf.title}>
          <h3 className="text-sm font-semibold">{rf.title}</h3>
          <table className="mt-1 w-full text-sm">
            <thead className="text-left text-slate-600">
              <tr>
                <th />
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Rebuilt</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Client schedule</th>
              </tr>
            </thead>
            <tbody>
              {rf.rows.map((row) => (
                <tr key={row.label}>
                  <td className="py-0.5">{row.label}</td>
                  <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(row.rebuilt)}</td>
                  <td className="pl-4 text-right whitespace-nowrap tabular-nums">{row.schedule === null ? "—" : money(row.schedule)}</td>
                </tr>
              ))}
              <tr className="border-t border-slate-300">
                <td className="py-0.5">Closing per trial balance</td>
                <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(rf.closingTb)}</td>
                <td />
              </tr>
              {rf.closingListing !== null && (
                <tr>
                  <td className="py-0.5">Closing per aged listing</td>
                  <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(rf.closingListing)}</td>
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )))}
    </div>
  );
}

/** A trade receivables component per the client's schedule (last year's audited closing plus its debits less its credits) against the TB. */
function ScheduleRollforward({ rf }: { rf: Rollforward }) {
  const difference = Math.round((rf.closingRebuilt - rf.closingTb) * 100) / 100;
  return (
    <div>
      <h3 className="text-sm font-semibold">{rf.title}</h3>
      <table className="mt-1 w-full text-sm">
        <thead className="text-left text-slate-600">
          <tr>
            <th />
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Trade receivables schedule</th>
          </tr>
        </thead>
        <tbody>
          {rf.rows.map((row) => (
            <tr key={row.label} className={row.label.startsWith("Closing") ? "border-t border-slate-300 font-medium" : ""}>
              <td className="py-0.5">{row.label}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(row.rebuilt)}</td>
            </tr>
          ))}
          <tr>
            <td className="py-0.5">Closing per trial balance</td>
            <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(rf.closingTb)}</td>
          </tr>
          <tr className={difference === 0 ? "text-emerald-900" : "font-semibold text-red-900"}>
            <td className="py-0.5">{difference === 0 ? "✓ Agrees with the trial balance" : "Difference (schedule − trial balance)"}</td>
            <td className="pl-4 text-right whitespace-nowrap tabular-nums">{difference === 0 ? "" : money(difference)}</td>
          </tr>
          {rf.closingListing !== null && (
            <tr>
              <td className="py-0.5">Closing per aged listing</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(rf.closingListing)}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function LeadSchedules({ schedules }: { schedules: LeadSchedule[] }) {
  if (!schedules.length) return <Empty>This run has no lead schedule for these line items; their balances are in the trial balance checks below.</Empty>;
  return (
    <>
      {schedules.map((ls) => (
        <div key={ls.lineItem} className="mb-4">
          <h3 className="text-sm font-semibold">{ls.lineItem}</h3>
          <table className="mt-1 w-full text-sm">
            <thead className="text-left text-slate-600">
              <tr>
                <th>Account</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Last year</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">This year</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Change</th>
              </tr>
            </thead>
            <tbody>
              {ls.accounts.map((a) => (
                <tr key={a.account}>
                  <td className="py-0.5">
                    {a.account} {a.name}
                    {a.component ? ` (${a.component})` : ""}
                  </td>
                  <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(a.priorYear)}</td>
                  <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(a.currentYear)}</td>
                  <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(a.change)}</td>
                </tr>
              ))}
              <tr className="border-t border-slate-300 font-medium">
                <td className="py-0.5">Total</td>
                <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(ls.totalPriorYear)}</td>
                <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(ls.totalCurrentYear)}</td>
                <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(ls.totalCurrentYear - ls.totalPriorYear)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}

export function ShallowChecks({ checks }: { checks: ShallowCheck[] }) {
  if (!checks.length) return <Empty>No accounts are mapped to these line items, so there was nothing to check.</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-slate-600">
          <tr>
            <th className="py-1">Line item</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Opening (audited)</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Journal movements</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Rebuilt closing</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Trial balance</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Difference</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {checks.map((c) => (
            <tr key={c.lineItem} className={c.difference ? "bg-red-50 text-red-900" : ""}>
              <td className="py-1.5">
                {c.lineItem}
                <div className="text-xs text-slate-600">Accounts {c.accounts.join(", ")}</div>
              </td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(c.opening)}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(c.movements)}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(c.rebuiltClosing)}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(c.tbClosing)}</td>
              <td className="pl-4 text-right font-medium whitespace-nowrap">{c.difference ? money(c.difference) : <span className="text-emerald-900">✓ agrees</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const byLabel: Record<ClassifiedLine["by"], string> = { rule: "Rules", auditor: "Auditor", "ai-confirmed": "AI, confirmed by the auditor", deferred: "Deferred (unclassified)" };

export function Classifications({ lines }: { lines: ClassifiedLine[] }) {
  if (!lines.length) return <Empty>No receivables journal lines were classified in this run.</Empty>;
  const counts = new Map<string, { component: string; category: string; by: string; n: number; amount: number }>();
  for (const l of lines) {
    const k = `${l.component}|${l.category}|${l.by}`;
    const c = counts.get(k) ?? { component: l.component === "gross" ? "Gross" : "Loss allowance", category: l.category.replace(/-/g, " "), by: byLabel[l.by], n: 0, amount: 0 };
    c.n += 1;
    c.amount += l.amount;
    counts.set(k, c);
  }
  const byHand = lines.filter((l) => l.by !== "rule");
  return (
    <>
      <table className="w-full text-sm">
        <thead className="text-left text-slate-600">
          <tr>
            <th className="py-1">Component</th>
            <th>Category</th>
            <th>Placed by</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Lines</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {[...counts.values()].map((c) => (
            <tr key={`${c.component}|${c.category}|${c.by}`}>
              <td className="py-1">{c.component}</td>
              <td className="capitalize">{c.category}</td>
              <td>{c.by}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{c.n}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(c.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {byHand.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium text-navy-700">The {byHand.length} line(s) not placed by the rules</summary>
          <ul className="mt-2 divide-y divide-slate-200">
            {byHand.map((l) => (
              <li key={l.id} className="py-1">
                {l.entry} · {l.date} · {l.account} · {money(l.amount)} · <span className="capitalize">{l.category.replace(/-/g, " ")}</span> ({byLabel[l.by]}) — {l.description}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

export function ProvisionMatrix({ matrix }: { matrix: ProvisionMatrixReperformance | null }) {
  if (!matrix) return <Empty>No provision matrix was reperformed in this run.</Empty>;
  return (
    <>
      <table className="w-full text-sm">
        <thead className="text-left text-slate-600">
          <tr>
            <th className="py-1">Bucket</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Gross per listing</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Gross per matrix</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Rate</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Reperformed allowance</th>
            <th className="pl-4 text-right whitespace-nowrap tabular-nums">Client allowance</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {matrix.buckets.map((b) => (
            <tr key={b.bucket}>
              <td className="py-1">{b.bucket}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(b.listingGross)}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(b.matrixGross)}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{b.rate === null ? "—" : `${(b.rate * 100).toFixed(1)}%`}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(b.reperformedAllowance)}</td>
              <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(b.clientAllowance)}</td>
            </tr>
          ))}
          <tr className="border-t border-slate-300 font-medium">
            <td className="py-1" colSpan={4}>
              Total (including individually assessed)
            </td>
            <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(matrix.reperformedTotal)}</td>
            <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(matrix.clientTotal)}</td>
          </tr>
          <tr>
            <td className="py-1" colSpan={5}>
              Loss allowance per the ledger
            </td>
            <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(matrix.ledgerAllowance)}</td>
          </tr>
        </tbody>
      </table>
      {matrix.individuallyAssessed.length > 0 && (
        <p className="mt-2 text-xs text-slate-700">
          Individually assessed: {matrix.individuallyAssessed.map((i) => `${i.customer} (gross ${money(i.gross)}, allowance ${money(i.allowance)})`).join("; ")}.
        </p>
      )}
    </>
  );
}

export function StatementTable({ result, unit }: { result: RunResult; unit: 1 | 1000 }) {
  const flagged = new Set(result.statements.differences.map((d) => `${d.statement}|${d.lineItem}`));
  const statements = [...new Set(result.statements.rows.map((r) => r.statement))];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {statements.map((s) => (
        <div key={s}>
          <h3 className="text-sm font-semibold">{s}</h3>
          <table className="mt-1 w-full text-sm">
            <thead className="text-left text-slate-600">
              <tr>
                <th />
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Client</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Rebuilt</th>
                <th className="pl-4 text-right whitespace-nowrap tabular-nums">Comparative</th>
              </tr>
            </thead>
            <tbody>
              {result.statements.rows
                .filter((r) => r.statement === s)
                .map((r) => (
                  <tr key={r.caption} className={`${flagged.has(`${s}|${r.caption}`) ? "bg-red-50 text-red-900" : ""} ${r.kind === "total" ? "font-medium" : ""}`}>
                    <td className="py-0.5">{r.caption}</td>
                    <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(r.presented, unit)}</td>
                    <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(r.rebuilt, unit)}</td>
                    <td className="pl-4 text-right whitespace-nowrap tabular-nums">{money(r.comparative, unit)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

export function ProblemList({ problems }: { problems: Problem[] }) {
  return (
    <ul className="list-inside list-disc text-sm text-amber-900">
      {problems.map((p, i) => (
        <li key={i}>{p.message}</li>
      ))}
    </ul>
  );
}

export function RefusedRun({ v }: { v: RunView }) {
  if (v.result.outcome !== "refused") return null;
  return (
    <Card title="The run was refused">
      <p className="mb-2 text-sm text-slate-700">Nothing was examined. Fix these and run again:</p>
      <ProblemList problems={v.result.problems} />
    </Card>
  );
}

/** Trade receivables per the client's schedule against the trial balance: the figures, then the transactions behind any difference. */
export function TradeReceivablesCheck({ result }: { result: RunResult }) {
  const rollforwards = result.rollforwards.filter((r) => r.basis === "schedule");
  if (!rollforwards.length) return <Empty>Trade receivables weren&apos;t examined in this run.</Empty>;
  return (
    <div className="space-y-5">
      {rollforwards.map((rf) => {
        const d = result.differences.find((x) => x.kind === "schedule-vs-tb" && x.movement === rf.title);
        const difference = Math.round((rf.closingRebuilt - rf.closingTb) * 100) / 100;
        return (
          <div key={rf.title} className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">{rf.title}</h3>
            <Tiles
              tiles={[
                { label: "Per the schedule", value: money(rf.closingRebuilt), note: "Last year's audited + debits − credits" },
                { label: "Per the trial balance", value: money(rf.closingTb) },
                difference === 0
                  ? { label: "Difference", value: "✓ Agrees", tone: "good" }
                  : { label: "Difference", value: money(difference), note: difference > 0 ? "Schedule above the TB" : "Schedule below the TB", tone: "bad" },
              ]}
            />
            {d?.reconciliation && <ReconciliationView r={d.reconciliation} />}
            <details className="group/sub text-sm">
              <summary className={`${summaryClass} py-1 text-slate-700`}>
                <Chevron group="sub" />
                How the schedule figure is worked out
              </summary>
              <div className="mt-1 max-w-md pl-5">
                <ScheduleRollforward rf={rf} />
              </div>
            </details>
          </div>
        );
      })}
    </div>
  );
}

export function StopRuleNotice({ result }: { result: RunResult }) {
  return result.outcome === "stopped" ? (
    <Notice kind="error">Stopped: {result.differences.length === 1 ? "1 difference" : `${result.differences.length} differences`} to fix before the client&apos;s statements are examined.</Notice>
  ) : (
    <Notice kind="info">Every check agreed, so the client&apos;s four statements were examined.</Notice>
  );
}
