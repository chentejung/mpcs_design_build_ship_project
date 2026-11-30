/** Small shared building blocks for the signed-in pages. */
export { LabeledInput } from "./forms";

export function Card({ title, description, children, actions, tone = "plain" }: { title?: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode; actions?: React.ReactNode; tone?: "plain" | "muted" }) {
  return (
    <section className={`rounded-xl border p-5 shadow-sm ${tone === "muted" ? "border-slate-200 bg-slate-50" : "border-slate-300 bg-white"}`}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-lg font-semibold text-slate-900">{title}</h2>}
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
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-2">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">{title}</h2>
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
  blue: "border-blue-300 bg-blue-50 text-blue-900",
};

export function Badge({ tone = "slate", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${badgeTones[tone]}`}>{children}</span>;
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

export const inputClass =
  "rounded-md border border-slate-400 bg-white px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-600/40 disabled:border-slate-300 disabled:bg-slate-100 disabled:text-slate-600";

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2";
const buttonShape = `inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium shadow-sm transition-colors ${focusRing}`;
const disabledLook =
  "disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-100 disabled:text-slate-500 disabled:shadow-none aria-disabled:cursor-not-allowed aria-disabled:border-slate-300 aria-disabled:bg-slate-100 aria-disabled:text-slate-500 aria-disabled:shadow-none";

/** Primary action: Run, Confirm, Next, Save. */
export const buttonClass = `${buttonShape} ${disabledLook} border-blue-800 bg-blue-700 text-white hover:border-blue-950 hover:bg-blue-900`;
/** Secondary action: Upload, Previous, Suggest, Record. */
export const secondaryButtonClass = `${buttonShape} ${disabledLook} border-slate-500 bg-white text-slate-900 hover:border-slate-800 hover:bg-slate-200`;
/** A finished action, e.g. "Uploaded" or "Confirmed": green with a check, not clickable again. */
export const doneButtonClass = `${buttonShape} cursor-default border-emerald-700 bg-emerald-600 text-white`;
/** The label that opens a visually hidden file input (the input must come first, with class "peer"). */
export const fileButtonClass = `${buttonShape} cursor-pointer border-slate-500 bg-white text-slate-900 hover:border-slate-800 hover:bg-slate-200 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-600 peer-focus-visible:ring-offset-2 peer-disabled:cursor-not-allowed peer-disabled:opacity-60`;
export const linkClass = "rounded-sm text-blue-800 underline underline-offset-2 hover:text-blue-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600";

export function money(n: number | null | undefined, unit = 1) {
  if (n === null || n === undefined) return "—";
  const v = unit === 1000 ? n / 1000 : n;
  return v.toLocaleString("en-GB", { minimumFractionDigits: unit === 1 ? 2 : 0, maximumFractionDigits: unit === 1 ? 2 : 0 });
}

/** Dates and times in English whatever the browser's or server's language. */
export function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
}

export function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
