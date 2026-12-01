// The run's presented statements, disclosure notes and initial analytical review (server
// components). Every field rendered here is optional on RunResult: runs recorded before the engine
// produced them have none, and the caller shows NotInThisRun instead.
import { Badge, Empty } from "@/app/components/ui";
import { ChangeChart } from "./ChangeChart";
import { Chevron, Section, sizeChange, summaryClass } from "./parts";
import { amount, noteAnchor, ratioValue } from "@/app/components/figures";
import type { ChangeAnalysis, ChangeDriver, DisclosureNote, FinancialStatements, KeyRatio, PresentedStatement } from "@/lib/engine";

const num = "text-right tabular-nums whitespace-nowrap";
const head = "px-2 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-700";
const headNum = `${head} text-right`;

/** A short note where a run predates a part of the results. */
export function NotInThisRun({ what }: { what: string }) {
  return <p className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-700">This run has no {what}: runs recorded before the examination produced it have none.</p>;
}

const unitText = (currency: string, unit: 1 | 1000) => (unit === 1000 ? `${currency} thousands` : currency);

// ---------------------------------------------------------------------------------------------
// Primary statements
// ---------------------------------------------------------------------------------------------

/**
 * The four primary statements as the run presents them, with this year's and last year's figures,
 * and whether they are audited (the stop rule passed) or a draft resting on unresolved differences.
 */
export function FinancialStatementsView({ fs, clientName, unit, currency }: { fs: FinancialStatements; clientName: string; unit: 1 | 1000; currency: string }) {
  const noteNumbers = new Map(fs.notes.map((n, i) => [n.key, i + 1]));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        {fs.status === "audited" ? (
          <Badge tone="green">
            <span aria-hidden="true">✓</span> Audited
          </Badge>
        ) : (
          <Badge tone="amber">
            <span aria-hidden="true">⚠</span> Draft — rests on unresolved differences
          </Badge>
        )}
        <p className="flex-1 text-sm text-slate-700">{fs.basis}</p>
      </div>
      {fs.statements.length === 0 ? (
        <Empty>No statements in this run.</Empty>
      ) : (
        fs.statements.map((s) => (
          <section key={s.statement} aria-label={s.title} className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-sm font-medium text-slate-700">{clientName}</p>
            <h3 className="text-base font-semibold text-slate-900">{s.title}</h3>
            <p className="mb-2 text-xs text-slate-700">In {unitText(currency, unit)}</p>
            {s.statement === "Statement of changes in equity" ? (
              <EquityMatrix s={s} unit={unit} noteNumbers={noteNumbers} />
            ) : (
              <StatementRows s={s} unit={unit} noteNumbers={noteNumbers} />
            )}
          </section>
        ))
      )}
    </div>
  );
}

function NoteRef({ note, noteNumbers }: { note: string | null; noteNumbers: Map<string, number> }) {
  if (!note) return null;
  const n = noteNumbers.get(note);
  if (!n) return null;
  return (
    <a href={`#${noteAnchor(note)}`} className="rounded-sm text-navy-700 underline underline-offset-2 hover:text-navy-950" title={`Note ${n}: ${note}`}>
      {n}
    </a>
  );
}

function StatementRows({ s, unit, noteNumbers }: { s: PresentedStatement; unit: 1 | 1000; noteNumbers: Map<string, number> }) {
  const body: React.ReactNode[] = [];
  let section: string | null = null;
  s.rows.forEach((r, i) => {
    if (r.section && r.section !== section) {
      body.push(
        <tr key={`section:${i}:${r.section}`}>
          <th colSpan={4} scope="colgroup" className="px-2 pt-3 pb-1 text-left text-sm font-semibold text-slate-900">
            {r.section}
          </th>
        </tr>,
      );
    }
    section = r.section;
    const total = r.kind === "total";
    body.push(
      <tr key={r.key} className={total ? "border-t border-slate-400 font-semibold" : ""}>
        <th scope="row" className={`px-2 py-1 text-left ${total ? "font-semibold" : "font-normal"} ${r.section ? "pl-4" : ""}`}>
          {r.label}
        </th>
        <td className="px-2 py-1 text-center text-xs">
          <NoteRef note={r.note} noteNumbers={noteNumbers} />
        </td>
        <td className={`px-2 py-1 ${num}`}>{amount(r.currentYear, unit)}</td>
        <td className={`px-2 py-1 ${num} text-slate-700`}>{amount(r.priorYear, unit)}</td>
      </tr>,
    );
  });
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-300">
          <tr>
            <th scope="col" className={head}>
              <span className="sr-only">Caption</span>
            </th>
            <th scope="col" className={`${head} w-14 text-center`}>
              Note
            </th>
            <th scope="col" className={`${headNum} w-32`}>
              {s.columns.currentYear}
            </th>
            <th scope="col" className={`${headNum} w-32`}>
              {s.columns.priorYear}
            </th>
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
    </div>
  );
}

/** The statement of changes in equity as a matrix: one row per caption, one column per equity column and the total. */
function EquityMatrix({ s, unit, noteNumbers }: { s: PresentedStatement; unit: 1 | 1000; noteNumbers: Map<string, number> }) {
  const columns = [...new Set(s.rows.map((r) => r.column).filter((c): c is string => !!c))];
  const labels = [...new Set(s.rows.map((r) => r.label))];
  const cell = new Map(s.rows.map((r) => [`${r.label}|${r.column ?? ""}`, r]));
  const hasPrior = s.rows.some((r) => r.priorYear !== null);
  const matrix = (year: "currentYear" | "priorYear", heading: string) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="pb-1 text-left text-xs font-semibold text-slate-700">{heading}</caption>
        <thead className="border-b border-slate-300">
          <tr>
            <th scope="col" className={head}>
              <span className="sr-only">Caption</span>
            </th>
            <th scope="col" className={`${head} w-14 text-center`}>
              Note
            </th>
            {columns.map((c) => (
              <th key={c} scope="col" className={`${headNum} w-32`}>
                {c}
              </th>
            ))}
            <th scope="col" className={`${headNum} w-32`}>
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {labels.map((label) => {
            const rows = s.rows.filter((r) => r.label === label);
            const total = rows.every((r) => r.kind === "total");
            const note = rows.find((r) => r.note)?.note ?? null;
            const value = (column: string | null) => cell.get(`${label}|${column ?? ""}`)?.[year] ?? null;
            return (
              <tr key={label} className={total ? "border-t border-slate-400 font-semibold" : ""}>
                <th scope="row" className={`px-2 py-1 text-left ${total ? "font-semibold" : "font-normal"}`}>
                  {label}
                </th>
                <td className="px-2 py-1 text-center text-xs">
                  <NoteRef note={note} noteNumbers={noteNumbers} />
                </td>
                {columns.map((c) => (
                  <td key={c} className={`px-2 py-1 ${num}`}>
                    {amount(value(c), unit)}
                  </td>
                ))}
                <td className={`px-2 py-1 ${num}`}>{amount(value(null), unit)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="space-y-4">
      {matrix("currentYear", s.columns.currentYear)}
      {hasPrior && matrix("priorYear", `Comparative: ${s.columns.priorYear}`)}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Disclosure notes
// ---------------------------------------------------------------------------------------------

/** Each disclosure note's lines, and the client accounts classified under each line. */
export function DisclosureNotes({ notes, unit, currency }: { notes: DisclosureNote[]; unit: 1 | 1000; currency?: string }) {
  if (!notes.length) return <Empty>No disclosure notes in this run.</Empty>;
  return (
    <div className="space-y-5">
      {currency && <p className="text-sm text-slate-700">In {unitText(currency, unit)}</p>}
      {notes.map((n, i) => (
        <section key={n.key} id={noteAnchor(n.key)} aria-label={`Note ${i + 1}: ${n.title}`} className="scroll-mt-6 rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="text-base font-semibold text-slate-900">
            {i + 1}. {n.title}
          </h3>
          <p className="mb-2 text-xs text-slate-700">{n.statement}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-300">
                <tr>
                  <th scope="col" className={head}>
                    Note line
                  </th>
                  <th scope="col" className={`${headNum} w-32`}>
                    This year
                  </th>
                  <th scope="col" className={`${headNum} w-32`}>
                    Last year
                  </th>
                </tr>
              </thead>
              {n.lines.map((l) => (
                <tbody key={l.label} className="border-b border-slate-100">
                  <tr>
                    <th scope="row" className="px-2 pt-2 pb-1 text-left font-medium text-slate-900">
                      {l.label}
                    </th>
                    <td className={`px-2 pt-2 pb-1 ${num}`}>{amount(l.currentYear, unit)}</td>
                    <td className={`px-2 pt-2 pb-1 ${num} text-slate-700`}>{amount(l.priorYear, unit)}</td>
                  </tr>
                  {l.accounts.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-2 pb-2 pl-6 text-xs text-slate-700">
                        No account is classified under this line.
                      </td>
                    </tr>
                  ) : (
                    l.accounts.map((a) => (
                      <tr key={a.account} className="text-xs text-slate-700">
                        <td className="px-2 py-0.5 pl-6">
                          <span className="tabular-nums">{a.account}</span> {a.name}
                        </td>
                        <td className={`px-2 py-0.5 ${num}`}>{amount(a.currentYear, unit)}</td>
                        <td className={`px-2 py-0.5 ${num}`}>{amount(a.priorYear, unit)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              ))}
              <tfoot>
                <tr className="border-t border-slate-400 font-semibold">
                  <th scope="row" className="px-2 py-1 text-left">
                    Total
                  </th>
                  <td className={`px-2 py-1 ${num}`}>{amount(n.total.currentYear, unit)}</td>
                  <td className={`px-2 py-1 ${num}`}>{amount(n.total.priorYear, unit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Initial analytical review
// ---------------------------------------------------------------------------------------------

const DRIVER_KIND: Record<ChangeDriver["kind"], string> = {
  account: "Account",
  movement: "Movement",
  entries: "Entries",
  month: "Month",
  ratio: "Ratio",
};

function Drivers({ drivers }: { drivers: ChangeDriver[] }) {
  if (!drivers.length) return <p className="text-xs text-slate-700">No driver was worked out for this line.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-300">
          <tr>
            <th scope="col" className={head}>
              Driver
            </th>
            <th scope="col" className={`${headNum} w-28`}>
              Last year
            </th>
            <th scope="col" className={`${headNum} w-28`}>
              This year
            </th>
            <th scope="col" className={`${headNum} w-28`}>
              Change
            </th>
            <th scope="col" className={head}>
              What it shows
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {drivers.map((d, i) => (
            <tr key={`${d.kind}:${d.label}:${i}`}>
              <th scope="row" className="px-2 py-1 text-left font-normal">
                <span className="font-medium text-slate-900">{d.label}</span> <span className="text-xs text-slate-700">({DRIVER_KIND[d.kind]})</span>
              </th>
              <td className={`px-2 py-1 ${num}`}>{amount(d.priorYear)}</td>
              <td className={`px-2 py-1 ${num}`}>{amount(d.currentYear)}</td>
              <td className={`px-2 py-1 ${num}`}>{amount(d.change)}</td>
              <td className="px-2 py-1 text-slate-800">{d.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LookDeeper({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h5 className="text-sm font-semibold text-slate-900">Look deeper</h5>
      <ul className="mt-1 list-inside list-disc space-y-0.5 text-sm text-slate-800">
        {items.map((q, i) => (
          <li key={i}>{q}</li>
        ))}
      </ul>
    </div>
  );
}

/** ▲ grew / ▼ shrank by how much, whatever the sign the line is presented with. */
function SizeChange({ a }: { a: ChangeAnalysis }) {
  const p = sizeChange(a.priorYear, a.currentYear);
  const text = p === null ? "new" : p === 0 ? "—" : `${p > 0 ? "▲" : "▼"} ${Math.abs(p).toFixed(1)}%`;
  return <span className={`w-20 text-right font-semibold ${a.needsExplanation ? "text-slate-900" : "text-slate-600"}`}>{text}</span>;
}

/** One analysed line as a toggle: line, last year → this year and the change on one row; the sentence, drivers and procedures inside. */
function AnalysisItem({ a }: { a: ChangeAnalysis }) {
  const top = a.drivers.slice(0, 3);
  const rest = a.drivers.slice(3);
  return (
    <li>
      <details className="group/item">
        <summary className={`${summaryClass} flex-wrap px-3 py-2.5 hover:bg-slate-50`}>
          <Chevron group="item" />
          <span className="font-medium text-slate-900">{a.lineItem}</span>
          <span className="text-xs text-slate-600">{a.statement}</span>
          <span className="ml-auto flex items-center gap-4 text-sm tabular-nums">
            <span className="text-slate-600">
              {amount(a.priorYear)} → <span className="font-semibold text-slate-900">{amount(a.currentYear)}</span>
            </span>
            <SizeChange a={a} />
          </span>
        </summary>
        <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 px-3 py-3 pl-8">
          <p className="text-sm text-slate-900">
            <span className="mr-2 font-semibold tabular-nums">Change {amount(a.change)}</span>
            {a.summary}
          </p>
          <Drivers drivers={top} />
          {rest.length > 0 && (
            <details className="group/sub text-sm">
              <summary className={`${summaryClass} py-1 text-slate-700`}>
                <Chevron group="sub" />
                {rest.length} more driver{rest.length === 1 ? "" : "s"}
              </summary>
              <div className="mt-1">
                <Drivers drivers={rest} />
              </div>
            </details>
          )}
          <LookDeeper items={a.lookDeeper} />
        </div>
      </details>
    </li>
  );
}

const listClass = "divide-y divide-slate-200 rounded-md border border-slate-200 bg-white";

/**
 * The initial analytical review, as one collapsible section: a chart of each line's change against
 * last year, the lines needing the auditor's explanation as toggles, then the other lines and the
 * key ratios folded away. Pass a cycle name to show only that cycle's lines and ratios.
 */
export function ChangeAnalysisView({
  analyses,
  ratios,
  cycleName,
  open = false,
}: {
  analyses: ChangeAnalysis[] | undefined;
  ratios?: KeyRatio[];
  cycleName?: string;
  open?: boolean;
}) {
  const title = cycleName ? `Initial analytical review: ${cycleName}` : "Initial analytical review";
  if (!analyses) {
    return (
      <Section title={title}>
        <NotInThisRun what="initial analytical review" />
      </Section>
    );
  }
  const mine = cycleName ? analyses.filter((a) => a.cycle === cycleName) : analyses;
  const myRatios = ratios ? (cycleName ? ratios.filter((r) => r.cycle === cycleName) : ratios) : undefined;
  // Largest movement first, as the chart orders them (a line new this year leads).
  const bySize = (x: ChangeAnalysis, y: ChangeAnalysis) => Math.abs(sizeChange(y.priorYear, y.currentYear) ?? Infinity) - Math.abs(sizeChange(x.priorYear, x.currentYear) ?? Infinity);
  const toExplain = mine.filter((a) => a.needsExplanation).sort(bySize);
  const others = mine.filter((a) => !a.needsExplanation).sort((x, y) => Math.abs(y.change) - Math.abs(x.change));
  const notable = myRatios?.filter((r) => r.priorYear !== null && r.currentYear !== null && r.priorYear !== r.currentYear) ?? [];

  return (
    <Section title={title} count={toExplain.length} status={toExplain.length ? `${toExplain.length} to explain · ${mine.length} lines` : `${mine.length} lines, none to explain`} open={open}>
      {mine.length === 0 ? (
        <Empty>No lines to analyse{cycleName ? " in this cycle" : ""}.</Empty>
      ) : (
        <div className="space-y-5">
          <ChangeChart rows={mine.map(({ key, lineItem, priorYear, currentYear, change, changePercent, needsExplanation }) => ({ key, lineItem, priorYear, currentYear, change, changePercent, needsExplanation }))} />

          <section aria-label="Lines needing explanation" className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Needs your explanation ({toExplain.length})</h3>
            {toExplain.length === 0 ? (
              <Empty>No line moved above both thresholds.</Empty>
            ) : (
              <ul className={listClass}>
                {toExplain.map((a) => (
                  <AnalysisItem key={a.key} a={a} />
                ))}
              </ul>
            )}
          </section>

          {others.length > 0 && (
            <details className="group/sub">
              <summary className={`${summaryClass} py-1 text-sm font-semibold text-slate-900`}>
                <Chevron group="sub" />
                Other lines ({others.length})
              </summary>
              <ul className={`${listClass} mt-2`}>
                {others.map((a) => (
                  <AnalysisItem key={a.key} a={a} />
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <details className="group/sub mt-5">
        <summary className={`${summaryClass} py-1 text-sm font-semibold text-slate-900`}>
          <Chevron group="sub" />
          Key ratios
          {myRatios && <span className="font-normal text-slate-600">({notable.length} moved)</span>}
        </summary>
        <div className="mt-2">{myRatios ? <RatiosTable ratios={myRatios} /> : <NotInThisRun what="key ratios" />}</div>
      </details>
    </Section>
  );
}

/** Key ratios against last year, with how each is worked out and what the movement may mean. */
export function RatiosTable({ ratios }: { ratios: KeyRatio[] }) {
  if (!ratios.length) return <Empty>No ratios for these line items.</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-300">
          <tr>
            <th scope="col" className={head}>
              Ratio
            </th>
            <th scope="col" className={`${headNum} w-24`}>
              Last year
            </th>
            <th scope="col" className={`${headNum} w-24`}>
              This year
            </th>
            <th scope="col" className={head}>
              Comment
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {ratios.map((r) => (
            <tr key={r.key}>
              <th scope="row" className="px-2 py-1.5 text-left align-top font-normal">
                <span className="font-medium text-slate-900">{r.name}</span>
                <span className="block text-xs text-slate-700">{r.formula}</span>
              </th>
              <td className={`px-2 py-1.5 align-top ${num}`}>{ratioValue({ unit: r.unit, value: r.priorYear })}</td>
              <td className={`px-2 py-1.5 align-top ${num}`}>{ratioValue({ unit: r.unit, value: r.currentYear })}</td>
              <td className="px-2 py-1.5 align-top text-slate-800">{r.comment}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
