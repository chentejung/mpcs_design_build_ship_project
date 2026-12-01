// The run's presented statements, disclosure notes and initial analytical review (server
// components). Every field rendered here is optional on RunResult: runs recorded before the engine
// produced them have none, and the caller shows NotInThisRun instead.
import { Badge, Card, Empty } from "@/app/components/ui";
import { amount, noteAnchor, percent, ratioValue } from "@/app/components/figures";
import type { ChangeAnalysis, ChangeDriver, DisclosureNote, EngagementSettings, FinancialStatements, KeyRatio, PresentedStatement } from "@/lib/engine";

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
      <p className="text-sm text-slate-700">
        The accounts classified under each note line, as the statements present them{currency ? ` (in ${unitText(currency, unit)})` : ""}.
      </p>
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

function Figures({ a }: { a: ChangeAnalysis }) {
  return (
    <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
      {(
        [
          ["Last year", amount(a.priorYear)],
          ["This year", amount(a.currentYear)],
          ["Change", amount(a.change)],
          ["Change %", percent(a.changePercent)],
        ] as const
      ).map(([k, v]) => (
        <div key={k} className="rounded-md border border-slate-200 bg-white px-2 py-1">
          <dt className="text-xs text-slate-700">{k}</dt>
          <dd className="font-semibold tabular-nums text-slate-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The initial analytical review: the lines whose change needs the auditor's explanation first, with
 * what drove each change and where to look deeper, then every other line, then the key ratios.
 * Pass a cycle name to show only that cycle's lines and ratios.
 */
export function ChangeAnalysisView({
  analyses,
  ratios,
  settings,
  cycleName,
}: {
  analyses: ChangeAnalysis[] | undefined;
  ratios?: KeyRatio[];
  settings?: Pick<EngagementSettings, "fluctuationPercent" | "fluctuationAmount">;
  cycleName?: string;
}) {
  const description = (
    <>
      How each line moved against last year&apos;s audited figure and what drove the change, worked out by code from the trial balance and journals. It informs your work and never stops a run
      {settings ? `; a line needs your explanation above both ${settings.fluctuationPercent}% and ${amount(settings.fluctuationAmount)}` : ""}.
    </>
  );
  if (!analyses) {
    return (
      <Card title={cycleName ? `Initial analytical review: ${cycleName}` : "Initial analytical review"}>
        <NotInThisRun what="initial analytical review" />
      </Card>
    );
  }
  const mine = cycleName ? analyses.filter((a) => a.cycle === cycleName) : analyses;
  const myRatios = ratios ? (cycleName ? ratios.filter((r) => r.cycle === cycleName) : ratios) : undefined;
  const toExplain = mine.filter((a) => a.needsExplanation);
  const others = mine.filter((a) => !a.needsExplanation);

  return (
    <Card title={cycleName ? `Initial analytical review: ${cycleName}` : "Initial analytical review"} description={description}>
      <div className="space-y-5">
        <section aria-label="Lines needing explanation" className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Needs your explanation ({toExplain.length})</h3>
          {toExplain.length === 0 ? (
            <Empty>No line moved above both thresholds.</Empty>
          ) : (
            toExplain.map((a) => (
              <article key={a.key} className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-semibold text-slate-900">{a.lineItem}</h4>
                  <Badge tone="amber">
                    <span aria-hidden="true">⚠</span> Needs explanation
                  </Badge>
                  <span className="text-xs text-slate-700">
                    {a.statement} · {a.cycle}
                  </span>
                </div>
                <Figures a={a} />
                <p className="text-sm text-slate-900">{a.summary}</p>
                <div className="rounded-md border border-amber-200 bg-white p-2">
                  <Drivers drivers={a.drivers} />
                </div>
                <LookDeeper items={a.lookDeeper} />
              </article>
            ))
          )}
        </section>

        {others.length > 0 && (
          <section aria-label="Other lines" className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Other lines ({others.length})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-slate-300">
                  <tr>
                    <th scope="col" className={head}>
                      Line item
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
                    <th scope="col" className={`${headNum} w-20`}>
                      %
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {others.map((a) => (
                    <tr key={a.key}>
                      <th scope="row" className="px-2 py-1.5 text-left align-top font-normal">
                        <details>
                          <summary className="cursor-pointer font-medium text-slate-900">{a.lineItem}</summary>
                          <div className="mt-2 space-y-2">
                            <p className="text-sm text-slate-800">{a.summary}</p>
                            <Drivers drivers={a.drivers} />
                            <LookDeeper items={a.lookDeeper} />
                          </div>
                        </details>
                      </th>
                      <td className={`px-2 py-1.5 align-top ${num}`}>{amount(a.priorYear)}</td>
                      <td className={`px-2 py-1.5 align-top ${num}`}>{amount(a.currentYear)}</td>
                      <td className={`px-2 py-1.5 align-top ${num}`}>{amount(a.change)}</td>
                      <td className={`px-2 py-1.5 align-top ${num}`}>{percent(a.changePercent)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {mine.length === 0 && <Empty>No lines to analyse{cycleName ? " in this cycle" : ""}.</Empty>}

        <section aria-label="Key ratios" className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">Key ratios</h3>
          {myRatios ? <RatiosTable ratios={myRatios} /> : <NotInThisRun what="key ratios" />}
        </section>
      </div>
    </Card>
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
