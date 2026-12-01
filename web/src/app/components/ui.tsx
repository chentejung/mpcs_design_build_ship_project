/** Small shared building blocks for the signed-in pages. */
export { LabeledInput } from "./forms";

/** The product mark: a ruled ledger with a tick, in a rounded square ("inverse" for a light background). */
export function BrandMark({ inverse = false, className = "" }: { inverse?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-7 w-7 shrink-0 ${className}`}>
      <rect x="1" y="1" width="22" height="22" rx="5" className={inverse ? "fill-navy-800" : "fill-white"} />
      <path d="M6 8h12M6 12h12M6 16h7" className={inverse ? "stroke-white" : "stroke-navy-800"} strokeWidth="2" strokeLinecap="round" />
      <path d="M15.5 16.2l1.4 1.4 2.6-2.8" className={inverse ? "stroke-emerald-300" : "stroke-emerald-600"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

/** A page's main heading, with an optional line under it and actions on the right. */
export function PageTitle({ title, description, actions }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-navy-950">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-600">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

export function Card({ title, description, children, actions, tone = "plain" }: { title?: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode; actions?: React.ReactNode; tone?: "plain" | "muted" }) {
  return (
    <section
      className={`rounded-lg border p-5 ${tone === "muted" ? "border-slate-200 bg-slate-100/70" : "border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,31,53,0.06),0_1px_3px_rgba(15,31,53,0.04)]"}`}
    >
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-base font-semibold text-navy-950">{title}</h2>}
          {actions}
        </div>
      )}
      {description && <div className="-mt-1 mb-3 text-sm text-slate-700">{description}</div>}
      {children}
    </section>
  );
}

/** A heading for a group of cards on one page. */
export function SectionHeading({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-300 pb-2">
      <div>
        <h2 className="text-lg font-semibold text-navy-950">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-slate-700">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

export type Tone = "slate" | "green" | "amber" | "red" | "blue";

const badgeTones: Record<Tone, string> = {
  slate: "border-slate-300 bg-slate-100 text-slate-800",
  green: "border-emerald-300 bg-emerald-50 text-emerald-900",
  amber: "border-amber-300 bg-amber-50 text-amber-900",
  red: "border-red-300 bg-red-50 text-red-900",
  blue: "border-navy-200 bg-navy-50 text-navy-900",
};

export function Badge({ tone = "slate", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${badgeTones[tone]}`}>{children}</span>;
}

export function Notice({ kind, children }: { kind: "error" | "info" | "warn"; children: React.ReactNode }) {
  const style = {
    error: "border-red-300 bg-red-50 text-red-900",
    info: "border-emerald-300 bg-emerald-50 text-emerald-900",
    warn: "border-amber-300 bg-amber-50 text-amber-900",
  }[kind];
  return (
    <p role={kind === "error" ? "alert" : "status"} className={`rounded-md border px-3 py-2 text-sm ${style}`}>
      {children}
    </p>
  );
}

/** A friendly placeholder where a list or table has nothing to show. */
export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-sm text-slate-700">{children}</p>;
}

// Tables: a quiet header row, hairline dividers and right-aligned tabular figures.
/** The table element: full width, small text, tabular figures. */
export const tableClass = "w-full border-collapse text-sm tabular-nums";
/** The header row (`<thead>`). */
export const theadClass = "border-b border-slate-300 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-600";
/** A header cell (text column). */
export const thClass = "px-3 py-2 font-semibold";
/** A header cell over figures. */
export const thNumClass = "px-3 py-2 text-right font-semibold";
/** The body (`<tbody>`), with hairline row dividers. */
export const tbodyClass = "divide-y divide-slate-200";
/** A body cell (text). */
export const tdClass = "px-3 py-2 align-top";
/** A body cell holding a figure: right-aligned, tabular, no wrapping. */
export const tdNumClass = "px-3 py-2 text-right align-top tabular-nums whitespace-nowrap";
/** A total row: a rule above and medium weight. */
export const totalRowClass = "border-t border-slate-400 font-semibold";

export const inputClass =
  "rounded-md border border-slate-400 bg-white px-2.5 py-1.5 text-sm text-slate-900 shadow-xs placeholder:text-slate-500 focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-600/30 disabled:border-slate-300 disabled:bg-slate-100 disabled:text-slate-600";

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-600 focus-visible:ring-offset-2";
const buttonShape = `inline-flex items-center justify-center gap-1.5 rounded-md border px-3.5 py-1.5 text-sm font-medium shadow-xs transition-colors ${focusRing}`;
const disabledLook =
  "disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-100 disabled:text-slate-500 disabled:shadow-none aria-disabled:cursor-not-allowed aria-disabled:border-slate-300 aria-disabled:bg-slate-100 aria-disabled:text-slate-500 aria-disabled:shadow-none";

/** Primary action: Run, Confirm, Next, Save. */
export const buttonClass = `${buttonShape} ${disabledLook} border-navy-900 bg-navy-800 text-white hover:border-navy-950 hover:bg-navy-950`;
/** Secondary action: Upload, Previous, Suggest, Record. */
export const secondaryButtonClass = `${buttonShape} ${disabledLook} border-slate-400 bg-white text-navy-900 hover:border-navy-700 hover:bg-navy-50`;
/** A finished action, e.g. "Uploaded" or "Confirmed": green with a check, not clickable again. */
export const doneButtonClass = `${buttonShape} cursor-default border-emerald-700 bg-emerald-600 text-white`;
/** The label that opens a visually hidden file input (the input must come first, with class "peer"). */
export const fileButtonClass = `${buttonShape} cursor-pointer border-slate-400 bg-white text-navy-900 hover:border-navy-700 hover:bg-navy-50 peer-focus-visible:ring-2 peer-focus-visible:ring-navy-600 peer-focus-visible:ring-offset-2 peer-disabled:cursor-not-allowed peer-disabled:opacity-60`;
export const linkClass = "rounded-sm font-medium text-navy-700 underline decoration-navy-300 underline-offset-2 hover:text-navy-950 hover:decoration-navy-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-600";

/** An amount with thousands separators and a negative in brackets, e.g. "(18,000.00)"; to the cent unless in thousands. */
export function money(n: number | null | undefined, unit = 1) {
  if (n === null || n === undefined) return "—";
  const v = unit === 1000 ? n / 1000 : n;
  const text = Math.abs(v).toLocaleString("en-GB", { minimumFractionDigits: unit === 1 ? 2 : 0, maximumFractionDigits: unit === 1 ? 2 : 0 });
  return v < 0 && text.replace(/[0.,]/g, "") !== "" ? `(${text})` : text;
}

/** Dates and times in English whatever the browser's or server's language. */
export function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
}

const LONG_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A calendar date ("2026-12-31") as "31 December 2026". */
export function longDate(isoDate: string) {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? isoDate : LONG_DATE.format(d);
}

export function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
