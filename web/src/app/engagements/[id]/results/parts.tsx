// Building blocks of the results pages: collapsible sections, headline tiles, and the short title
// each kind of finding is listed under (the engine's full sentence stays inside the toggle).

/** A turning triangle for a <details> toggle; named groups keep nested toggles independent. */
export function Chevron({ group }: { group: "section" | "item" | "sub" }) {
  const turn = { section: "group-open/section:rotate-90", item: "group-open/item:rotate-90", sub: "group-open/sub:rotate-90" }[group];
  return (
    <span aria-hidden="true" className={`inline-block w-3 shrink-0 text-[10px] text-slate-500 transition-transform ${turn}`}>
      ▶
    </span>
  );
}

export const summaryClass = "flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden";

/** One block of a results page, collapsed to a one-line header with its count and status. */
export function Section({
  title,
  count,
  status,
  tone = "plain",
  open = false,
  children,
}: {
  title: string;
  count?: number;
  /** A few words on the right of the header, e.g. "2 without a disposition". */
  status?: React.ReactNode;
  tone?: "plain" | "alert" | "muted";
  open?: boolean;
  children: React.ReactNode;
}) {
  const look = tone === "alert" ? "border-red-300 bg-white" : tone === "muted" ? "border-slate-200 bg-slate-50" : "border-slate-200 bg-white";
  return (
    <details open={open} className={`group/section rounded-lg border shadow-[0_1px_2px_rgba(15,31,53,0.06)] ${look}`}>
      <summary className={`${summaryClass} px-4 py-3`}>
        <Chevron group="section" />
        <h2 className="text-base font-semibold text-navy-950">{title}</h2>
        {count !== undefined && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${tone === "alert" && count > 0 ? "bg-red-100 text-red-900" : "bg-slate-100 text-slate-700"}`}>{count}</span>
        )}
        {status && <span className="ml-auto text-right text-sm text-slate-600">{status}</span>}
      </summary>
      <div className="border-t border-slate-200 px-4 py-4">{children}</div>
    </details>
  );
}

export type Tile = { label: string; value: React.ReactNode; note?: string; tone?: "plain" | "bad" | "good" | "warn" };

/** A row of headline figures (stat tiles): label, value, and an optional few words under it. */
export function Tiles({ tiles }: { tiles: Tile[] }) {
  const ink = { plain: "text-navy-950", bad: "text-red-900", good: "text-emerald-900", warn: "text-amber-900" };
  return (
    <dl className={`grid gap-3 ${tiles.length >= 4 ? "grid-cols-2 md:grid-cols-4" : tiles.length === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2"}`}>
      {tiles.map((t) => (
        <div key={t.label} className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <dt className="text-xs font-medium text-slate-600">{t.label}</dt>
          <dd className={`mt-1 text-2xl font-semibold ${ink[t.tone ?? "plain"]}`}>{t.value}</dd>
          {t.note && <dd className="mt-0.5 text-xs text-slate-600">{t.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** The short title a finding is listed under; its full description is inside the toggle. */
const TITLES: Record<string, string> = {
  "schedule-vs-tb": "Schedule doesn't agree to the trial balance",
  "listing-vs-tb": "Aged listing doesn't agree to the trial balance",
  "shallow-rebuilt-vs-tb": "Trial balance doesn't follow from the journals",
  "rebuilt-vs-tb": "Trial balance doesn't follow from the journals",
  "rebuilt-vs-schedule": "Schedule doesn't agree with the journals",
  "schedule-movement": "Schedule movement doesn't agree with the journals",
  "schedule-arithmetic": "Schedule doesn't add up",
  "schedule-unknown-movement": "Schedule movement not in the template",
  "schedule-missing": "Schedule sheet missing",
  "opening-balance": "Opening balance differs from last year's audited",
  "cross-check-revenue": "Credit sales don't agree with revenue posted",
  "cross-check-cash-receipts": "Receipts don't agree with the cash posted",
  "cross-check-impairment": "Impairment loss doesn't agree with the allowance",
  "trial-balance-out-of-balance": "Trial balance doesn't balance",
  "unbalanced-entry": "Journal entry doesn't balance",
  "duplicate-invoice": "Invoice posted twice",
  "journal-entry-test": "Unusual revenue entry",
  "revenue-unusual-account": "Revenue posted against an unusual account",
  "suspense-balance": "Suspense account not cleared",
  "credit-balances": "Customers in credit",
  "ageing-accuracy": "Invoice in the wrong ageing bucket",
  "listing-after-year-end": "Aged listing holds post-year-end items",
  "matrix-bucket-gross": "Provision matrix bucket differs from the aged listing",
  "matrix-arithmetic": "Provision matrix doesn't add up",
  "matrix-total-vs-ledger": "Provision matrix total differs from the ledger",
  "matrix-unknown-bucket": "Provision matrix bucket not recognised",
  "individually-assessed-gross": "Individually assessed customer differs from the aged listing",
  "allowance-vs-matrix": "Loss allowance differs from the provision matrix",
  "ai-classified-line": "Line classified from an AI suggestion",
  "unclassified-lines": "Lines left unclassified",
  "statement-amount": "Statement figure differs",
  "statement-casting": "Statement doesn't cast",
  "statement-comparative": "Comparative differs from last year's audited",
  "statement-cross-statement": "Statements don't agree with each other",
};

export function findingTitle(f: { kind: string; description: string }): string {
  if (TITLES[f.kind]) return TITLES[f.kind];
  const first = f.description.split(/(?<=[.:;])\s/)[0].replace(/[.:;]$/, "");
  return first.length > 70 ? `${first.slice(0, 67)}…` : first;
}

/**
 * How much a line grew or shrank, whatever its sign: expenses and liabilities are presented in
 * brackets, so a larger cost is a more negative figure but still an increase. Null when the line
 * was nil last year.
 */
export function sizeChange(priorYear: number, currentYear: number): number | null {
  if (priorYear === 0) return currentYear === 0 ? 0 : null;
  return ((Math.abs(currentYear) - Math.abs(priorYear)) / Math.abs(priorYear)) * 100;
}
